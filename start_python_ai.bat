@echo off
setlocal
cd /d "%~dp0python_ai_engine"

if not exist ".venv" (
  echo [HE Vision] Creating Python virtual environment (.venv)...
  python -m venv .venv
)

call .venv\Scripts\activate.bat
echo [HE Vision] Installing/verifying official opencv-python-headless + FastAPI...
python -m pip install --upgrade pip >nul
pip install -r requirements.txt

echo [HE Vision] Starting Python OpenCV FastAPI on http://127.0.0.1:8000 ...
uvicorn main:app --host 127.0.0.1 --port 8000
