#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/python_ai_engine"

if [ ! -d ".venv" ]; then
  echo "[HE Vision] Creating Python virtual environment (.venv)..."
  python3 -m venv .venv
fi

source .venv/bin/activate
echo "[HE Vision] Installing/verifying official opencv-python-headless + FastAPI..."
pip install --upgrade pip >/dev/null
pip install -r requirements.txt

echo "[HE Vision] Starting Python OpenCV FastAPI on http://127.0.0.1:8000 ..."
exec uvicorn main:app --host 127.0.0.1 --port 8000
