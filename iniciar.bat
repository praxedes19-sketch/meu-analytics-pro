@echo off
cd /d "%~dp0"

if not exist ".venv\Scripts\pythonw.exe" (
    echo Preparando ambiente Python na primeira execucao...
    python -m venv .venv
    .venv\Scripts\pip install -q -r requirements.txt
)

start "" ".venv\Scripts\pythonw.exe" "run.py"
exit
