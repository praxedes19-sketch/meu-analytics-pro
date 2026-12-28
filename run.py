"""Inicializador silencioso do MeuAnalytics Pro (sem janela de terminal)."""

from __future__ import annotations

import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
HOST = "127.0.0.1"
PORT = 8000
URL = f"http://{HOST}:{PORT}"


def _setup_silent_stdio() -> None:
    """Evita erro do uvicorn quando executado via pythonw.exe (stdout/stderr None)."""
    if sys.stdout is None or sys.stderr is None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        log_file = open(DATA_DIR / "server.log", "a", encoding="utf-8")
        if sys.stdout is None:
            sys.stdout = log_file
        if sys.stderr is None:
            sys.stderr = log_file


def _is_port_open(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.4)
        return sock.connect_ex((host, port)) == 0


def _open_app_window() -> None:
    """Abre como janela de aplicativo (Edge/Chrome --app) ou navegador padrão."""
    candidates = [
        shutil.which("msedge"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("chrome"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for exe in candidates:
        if exe and Path(exe).exists():
            try:
                subprocess.Popen([exe, f"--app={URL}"])
                return
            except Exception:
                pass
    webbrowser.open(URL)


def _open_when_ready() -> None:
    for _ in range(30):
        if _is_port_open(HOST, PORT):
            _open_app_window()
            return
        time.sleep(0.2)
    _open_app_window()


if __name__ == "__main__":
    _setup_silent_stdio()

    # Se o servidor já estiver rodando em segundo plano, apenas abre a janela do app
    if _is_port_open(HOST, PORT):
        _open_app_window()
        sys.exit(0)

    import uvicorn

    threading.Thread(target=_open_when_ready, daemon=True).start()
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=PORT,
        reload=False,
        log_config=None,
    )
