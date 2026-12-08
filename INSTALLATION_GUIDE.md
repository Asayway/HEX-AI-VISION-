# Installation Guide — HE AI VISION INSPECTION PRO

## 1. Prerequisites

| Software | Required Version | Purpose |
|---|---|---|
| **Node.js** | `>= 22.14.0` (uses built-in `node:sqlite`) | Backend Express server, Vite build, and test runner |
| **npm** (or Bun) | `npm >= 10` | Package installation and script execution |
| **Python** *(optional for AI engine)* | `3.10 – 3.12` | External FastAPI / OpenCV / YOLO inference service |
| **Modern Browser** | Chrome / Edge 120+ | `MediaDevices` webcam API and HTML5 Canvas overlays |

> **Note**: Do **not** downgrade Node.js below `22.x`; `server/db.ts` uses Node's built-in `node:sqlite` (`DatabaseSync`), eliminating native `better-sqlite3` C++ build toolchain issues.

---

## 2. Environment Variables

Copy `.env.example` to `.env` before starting:

```bash
cp .env.example .env
```

| Variable | Default | Required | Description |
|---|---|---|---|
| `NODE_ENV` | `development` | Yes | `"development"` mounts Vite middleware; `"production"` serves compiled `dist/` assets |
| `PORT` | `3000` | Yes | HTTP port Express listens on (`0.0.0.0:$PORT`) |
| `APP_URL` | `http://localhost:3000` | No | Hosted URL for internal reference |
| `LOG_LEVEL` | `info` | No | API log verbosity: `info`, `warn`, `error`, or `silent` |
| `SQLITE_DB_PATH` | `./data/he_vision.db` | Yes (SQLite) | File path for SQLite database (auto-created with WAL mode) |
| `PYTHON_AI_ENGINE_URL` | `http://127.0.0.1:8000` | Yes (AI) | Default Python FastAPI vision service base URL |
| `INTERNAL_AI_ALLOWLIST` | `127.0.0.1,localhost` | Yes (Security) | Comma-separated hostnames/IPs Node.js is permitted to call for AI inference |
| `GEMINI_API_KEY` | *(unused locally)* | No | Reserved server-side key only; never placed in `VITE_*` variables |

**Security rule**: Never prefix private secrets with `VITE_`, and never commit `.env` to Git.

---

## 3. Local Development Setup

```bash
# 1. Install Node.js dependencies
npm install

# 2. Verify TypeScript types and automated test suite
npm run lint
npm test

# 3. Start full-stack development server (Express + Vite SPA middleware on port 3000)
npm run dev
```

Access the application at `http://localhost:3000`.

---

## 4. Production Build & Verification Setup

```bash
# 1. Build optimized static React assets into ./dist
npm run build

# 2. Start production Express server (serves ./dist + /api/*)
NODE_ENV=production npm start
```

Verify health endpoint:

```bash
curl -s http://127.0.0.1:3000/api/health
```

Expected response includes `"ok": true` and `"plcIntegration": "DISABLED_RESERVED"`.

---

## 5. Optional Python FastAPI Vision Service Setup

To run the external Python vision service skeleton locally:

```bash
cd python_ai_engine
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```

Confirm `http://127.0.0.1:8000/health` returns `"status": "ok"` and `"models_loaded": false` until trained `.pt` / `.onnx` weights are integrated.
