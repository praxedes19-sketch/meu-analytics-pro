"""
Inicializador Desktop do Meu Analytics Pro (Nuvem Cloudflare 24/7)
- Abre em tela cheia (maximizado) na 1ª execução
- Salva e restaura automaticamente: Monitor 1 / Monitor 2, posição, tamanho, maximizado e minimizado
- Perfil isolado do Chrome/Edge para ícone próprio na barra de tarefas e zero conflito com abas normais
- Roda 100% silencioso (via pythonw.exe, sem janela preta)
"""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import json
import subprocess
import sys
import time
from pathlib import Path
from typing import Optional

APP_URL = "https://meu-analytics-pro.praxedes19.workers.dev"
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
PROFILE_DIR = DATA_DIR / "app-profile"
STATE_FILE = DATA_DIR / "window_state.json"

SW_SHOWNORMAL = 1
SW_SHOWMINIMIZED = 2
SW_SHOWMAXIMIZED = 3
SW_RESTORE = 9
MONITOR_DEFAULTTONEAREST = 2

user32 = ctypes.windll.user32


class POINT(ctypes.Structure):
    _fields_ = [("x", wt.LONG), ("y", wt.LONG)]


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", wt.LONG),
        ("top", wt.LONG),
        ("right", wt.LONG),
        ("bottom", wt.LONG),
    ]


class WINDOWPLACEMENT(ctypes.Structure):
    _fields_ = [
        ("length", wt.UINT),
        ("flags", wt.UINT),
        ("showCmd", wt.UINT),
        ("ptMinPosition", POINT),
        ("ptMaxPosition", POINT),
        ("rcNormalPosition", RECT),
    ]


def _find_browser() -> Optional[str]:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for path in candidates:
        if Path(path).exists():
            return path
    return None


def _find_app_window() -> Optional[int]:
    """Encontra o HWND da janela do navegador (Chrome/Edge) do Meu Analytics Pro."""
    found: list[int] = []
    EnumWindowsProc = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)

    def callback(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd):
            return True
        cls_buf = ctypes.create_unicode_buffer(128)
        user32.GetClassNameW(hwnd, cls_buf, 128)
        # Garante que só captura a janela do app (Chrome/Edge) e nunca uma pasta do Windows Explorer
        if cls_buf.value != "Chrome_WidgetWin_1":
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value
        if "MeuAnalytics Pro" in title or "Meu Analytics Pro" in title:
            found.append(hwnd)
            return False
        return True

    user32.EnumWindows(EnumWindowsProc(callback), 0)
    return found[0] if found else None


def _get_placement(hwnd: int) -> Optional[dict]:
    wp = WINDOWPLACEMENT()
    wp.length = ctypes.sizeof(WINDOWPLACEMENT)
    if not user32.GetWindowPlacement(hwnd, ctypes.byref(wp)):
        return None
    return {
        "flags": int(wp.flags),
        "showCmd": int(wp.showCmd),
        "rect": {
            "left": int(wp.rcNormalPosition.left),
            "top": int(wp.rcNormalPosition.top),
            "right": int(wp.rcNormalPosition.right),
            "bottom": int(wp.rcNormalPosition.bottom),
        },
    }


def _apply_placement(hwnd: int, state: dict) -> None:
    rect = state.get("rect")
    if not rect:
        user32.ShowWindow(hwnd, SW_SHOWMAXIMIZED)
        return

    wp = WINDOWPLACEMENT()
    wp.length = ctypes.sizeof(WINDOWPLACEMENT)
    if not user32.GetWindowPlacement(hwnd, ctypes.byref(wp)):
        return

    rc = RECT(
        int(rect["left"]),
        int(rect["top"]),
        int(rect["right"]),
        int(rect["bottom"]),
    )

    # Garante que o monitor salvo ainda existe (caso o 2º monitor tenha sido desconectado)
    hmon = user32.MonitorFromRect(ctypes.byref(rc), MONITOR_DEFAULTTONEAREST)
    if not hmon:
        user32.ShowWindow(hwnd, SW_SHOWMAXIMIZED)
        return

    wp.rcNormalPosition = rc
    saved_cmd = int(state.get("showCmd", SW_SHOWMAXIMIZED))
    # Se foi fechado minimizado, restaura no estado que estava antes (maximizado ou normal)
    if saved_cmd == SW_SHOWMINIMIZED:
        saved_cmd = int(state.get("lastActiveCmd", SW_SHOWMAXIMIZED))
    if saved_cmd not in (SW_SHOWNORMAL, SW_SHOWMAXIMIZED):
        saved_cmd = SW_SHOWMAXIMIZED

    wp.showCmd = saved_cmd
    user32.SetWindowPlacement(hwnd, ctypes.byref(wp))


def _load_state() -> Optional[dict]:
    if not STATE_FILE.exists():
        return None
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return None


def _save_state(state: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        STATE_FILE.write_text(json.dumps(state, indent=2), encoding="utf-8")
    except Exception:
        pass


def _ensure_tray_notifier() -> None:
    """Garante que o monitor da bandeja do Windows (perto do relógio) esteja rodando."""
    tray_script = BASE_DIR / "tray_notifier.py"
    pyw = BASE_DIR / ".venv" / "Scripts" / "pythonw.exe"
    if not tray_script.exists() or not pyw.exists():
        return
    try:
        DETACHED = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        subprocess.Popen(
            [str(pyw), str(tray_script)],
            cwd=str(BASE_DIR),
            creationflags=DETACHED,
            close_fds=True,
        )
    except Exception:
        pass


def main() -> None:
    _ensure_tray_notifier()

    # Se já estiver aberto, apenas traz para frente / restaura
    existing = _find_app_window()
    if existing:
        if user32.IsIconic(existing):
            user32.ShowWindow(existing, SW_RESTORE)
        user32.SetForegroundWindow(existing)
        return

    browser = _find_browser()
    if not browser:
        import webbrowser
        webbrowser.open(APP_URL)
        return

    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    saved_state = _load_state()

    args = [
        browser,
        f"--user-data-dir={PROFILE_DIR}",
        f"--app={APP_URL}",
    ]
    # Primeira vez (ou salvo maximizado): já inicia maximizado sem piscar
    if not saved_state or saved_state.get("showCmd") == SW_SHOWMAXIMIZED:
        args.append("--start-maximized")

    subprocess.Popen(args)

    # Aguarda a janela aparecer (até 15s)
    hwnd = None
    for _ in range(75):
        hwnd = _find_app_window()
        if hwnd:
            break
        time.sleep(0.2)

    if not hwnd:
        return

    # Aplica posição exata (Monitor 1 ou Monitor 2, tamanho, maximizado/normal)
    time.sleep(0.25)
    if saved_state:
        _apply_placement(hwnd, saved_state)
    else:
        user32.ShowWindow(hwnd, SW_SHOWMAXIMIZED)

    # Monitora suavemente enquanto a janela estiver aberta para gravar qualquer mudança
    last_saved = saved_state or {}
    last_active_cmd = last_saved.get("lastActiveCmd", SW_SHOWMAXIMIZED)

    while user32.IsWindow(hwnd):
        current = _get_placement(hwnd)
        if current:
            if current["showCmd"] in (SW_SHOWNORMAL, SW_SHOWMAXIMIZED):
                last_active_cmd = current["showCmd"]
            current["lastActiveCmd"] = last_active_cmd
            if current != last_saved:
                _save_state(current)
                last_saved = current
        time.sleep(0.8)


if __name__ == "__main__":
    main()
