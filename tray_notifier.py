"""
Monitor Silencioso na Bandeja do Windows (System Tray) — Meu Analytics Pro
- Fica perto do relógio do Windows mesmo com o app fechado
- Dispara notificação nativa do Windows quando chega nova visita/alerta
- Inicia automaticamente com o Windows (instância única via Mutex)
- Clicar no ícone abre o Meu Analytics Pro
"""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import json
import subprocess
import sys
import threading
import time
import urllib.request
import winreg
from pathlib import Path

from PIL import Image
import pystray

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
ICON_PNG = BASE_DIR / "static" / "icon-192.png"
DESKTOP_APP = BASE_DIR / "desktop_app.py"
API_URL = "https://meu-analytics-pro.praxedes19.workers.dev/api/notifications"
APP_USER_MODEL_ID = "Praxedes.MeuAnalyticsPro"
POLL_INTERVAL_SEC = 15

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32
shell32 = ctypes.windll.shell32


def _register_windows_app_identity() -> None:
    """Registra nome e ícone 'Meu Analytics Pro' nas notificações nativas do Windows 10/11."""
    try:
        key_path = rf"Software\Classes\AppUserModelId\{APP_USER_MODEL_ID}"
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path) as k:
            winreg.SetValueEx(k, "DisplayName", 0, winreg.REG_SZ, "Meu Analytics Pro")
            if ICON_PNG.exists():
                winreg.SetValueEx(k, "IconUri", 0, winreg.REG_SZ, str(ICON_PNG))
        shell32.SetCurrentProcessExplicitAppUserModelID(APP_USER_MODEL_ID)
    except Exception:
        pass
kernel32.CreateMutexW.restype = wt.HANDLE
kernel32.CreateMutexW.argtypes = [wt.LPVOID, wt.BOOL, wt.LPCWSTR]
_MUTEX_HANDLE = None


def _acquire_single_instance() -> bool:
    """Garante apenas 1 monitor rodando por vez."""
    global _MUTEX_HANDLE
    _MUTEX_HANDLE = kernel32.CreateMutexW(None, False, "Local\\MeuAnalyticsProTrayMonitorV1")
    last_err = kernel32.GetLastError()
    # ERROR_ALREADY_EXISTS = 183
    if not _MUTEX_HANDLE or last_err == 183:
        return False
    return True


def _is_desktop_app_open() -> bool:
    """Verifica se a janela do Meu Analytics Pro já está aberta no PC."""
    found = False
    EnumWindowsProc = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)

    def callback(hwnd: int, _lparam: int) -> bool:
        nonlocal found
        if not user32.IsWindowVisible(hwnd):
            return True
        cls_buf = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(hwnd, cls_buf, 128)
        if cls_buf.value != "Chrome_WidgetWin_1":
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        if "MeuAnalytics Pro" in buf.value or "Meu Analytics Pro" in buf.value:
            found = True
            return False
        return True

    user32.EnumWindows(EnumWindowsProc(callback), 0)
    return found


def _open_desktop_app(_icon=None, _item=None) -> None:
    pyw = BASE_DIR / ".venv" / "Scripts" / "pythonw.exe"
    exe = str(pyw) if pyw.exists() else sys.executable
    try:
        subprocess.Popen([exe, str(DESKTOP_APP)], cwd=str(BASE_DIR))
    except Exception:
        pass


def _fetch_notifications() -> dict | None:
    req = urllib.request.Request(
        API_URL,
        headers={"User-Agent": "MeuAnalyticsPro-Tray/1.0", "Cache-Control": "no-cache"},
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _poll_loop(icon: pystray.Icon, stop_event: threading.Event) -> None:
    last_id = 0
    initialized = False

    while not stop_event.is_set():
        try:
            data = _fetch_notifications()
            if data:
                settings = data.get("settings") or {}
                items = data.get("items") or []
                if items:
                    newest_id = int(items[0].get("id") or 0)
                    if not initialized:
                        last_id = newest_id
                        initialized = True
                    elif newest_id > last_id:
                        new_items = [
                            i for i in reversed(items) if int(i.get("id") or 0) > last_id
                        ]
                        last_id = newest_id
                        if settings.get("enabled", True) and not _is_desktop_app_open():
                            # Mostra a mais recente (ou agrupa se vieram várias juntas)
                            latest = new_items[-1]
                            title = str(latest.get("title") or "Meu Analytics Pro")
                            body = str(latest.get("body") or "Nova atividade no seu site.")
                            if len(new_items) > 1:
                                body = f"{body} (+{len(new_items) - 1} novos alertas)"
                            try:
                                icon.notify(body, title)
                            except Exception:
                                pass
                else:
                    initialized = True
        except Exception:
            pass

        stop_event.wait(POLL_INTERVAL_SEC)


def main() -> None:
    _register_windows_app_identity()
    if not _acquire_single_instance():
        return

    if ICON_PNG.exists():
        img = Image.open(ICON_PNG).convert("RGBA").resize((64, 64), Image.Resampling.LANCZOS)
    else:
        img = Image.new("RGBA", (64, 64), (99, 102, 241, 255))

    stop_event = threading.Event()

    def on_test(icon, _item):
        try:
            icon.notify("Monitor 24/7 ativo! Você receberá alertas mesmo com o app fechado.", "🔔 Meu Analytics Pro")
        except Exception:
            pass

    def on_quit(icon, _item):
        stop_event.set()
        icon.stop()

    menu = pystray.Menu(
        pystray.MenuItem("📊 Abrir Meu Analytics Pro", _open_desktop_app, default=True),
        pystray.MenuItem("🔔 Testar Notificação", on_test),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("✕ Encerrar Monitor", on_quit),
    )

    icon = pystray.Icon("MeuAnalyticsPro", img, "Meu Analytics Pro — Monitor Ativo", menu)
    worker = threading.Thread(target=_poll_loop, args=(icon, stop_event), daemon=True)
    worker.start()
    icon.run()


if __name__ == "__main__":
    main()
