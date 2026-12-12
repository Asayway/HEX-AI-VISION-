# HE AI VISION INSPECTION PRO

Industrial AI-assisted visual quality inspection and workpiece counting web application for **Heat Exchanger production lines `HE1`–`HE5`**.

> **Deployment Readiness Notice**: This repository is **not production-ready** until physical camera hardware, trained AI model weights validated on Golden Samples, multi-user authentication/RBAC for internal networks, and formal QC **Pre-Trial Checklist** sign-off (`READY FOR TRIAL`) are completed. Do **not** enable automated PLC rejection or treat unconfigured AI endpoints as production pass/fail decisions.

---

## Core Capabilities

- **5 Independent Inspection Modules** (dedicated UI pages, independent ROI, parameters, camera assignment, AI model config, and saved history):
  1. **Fin Damage Inspection** (`/fin-damage`): Bent, crushed, torn, deformed, missing, and misaligned fins with product-specific standards.
  2. **Tube Position Inspection** (`/tube-position`): Tube center detection, missing tube detection, spacing/deviation check, Part Number reference templates, and explicit pixel-to-mm calibration gating (no millimeter outputs without valid calibration).
  3. **Return Bend Position Inspection** (`/return-bend`): Reference master comparison per Heat Exchanger model against live/uploaded coil frames.
  4. **Tube End Dent Inspection** (`/tube-end-dent`): Client-side Sobel edge detection preview and deterministic Brightness / Contrast SD / Edge Density metrics paired with external circularity/dent AI model hooks.
  5. **Pallet Workpiece Counting** (`/pallet-counting`): Grid overlay (`rows × cols`), Target vs Actual vs Difference tracking, missing position labels, duplicate ID / overlap IoU checks.
- **Operational & Governance Pages**:
  6. **Main Dashboard**: Real-time KPIs (`Total`, `OK`, `NG`, `REVIEW`, `Yield %`, `Defect %`, average cycle time) aggregated strictly from saved database records (zero simulated data).
  7. **Pre-Trial Checklist**: Dual-gate trial readiness workflow (`Gate 1: Offline / Shadow Trial` and `Gate 2: Production AI`), server-side safety gate enforcement, and CSV export.
  8. **Inspection History**: Searchable/filterable database records, image preview modal, deletion with audit logging, and formula-safe CSV export.
  9. **AI Model Management**: Per-module endpoint configuration, live OpenCV Runtime diagnostics, one-click Auto-Connect across all 5 modules, `/health` probe, and validation sample tracking (`OpenCV-4.x-Auto` active out of the box).
  10. **Camera Configuration**: USB Webcam (`MediaDevices` API) + IP/RTSP Media Bridge registration and validation.
  11. **System Settings**: Part Number master catalog (`HE-4020-A`, `HE-5100-B`, `HE-6300-C`), `HE1`–`HE5` line overview, PLC Auto-Reject safety lock (`DISABLED`), deployment runbook, and `SystemAuditLogs`.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS v4, `lucide-react` |
| Backend API | Node.js, Express 4 (`server.ts`, `server/routes/api.ts`) |
| Built-in Vision (Zero-Setup) | OpenCV 4.x WASM (`@techstark/opencv-js`) + `pngjs` / `jpeg-js` |
| External Python Vision Engine | Python FastAPI + `opencv-python-headless` (`python_ai_engine/main.py`, `opencv_pipelines.py`) + YOLO/ONNX hook |
| Database (Dev / Single-Node) | SQLite (`node:sqlite`, WAL + foreign keys) |
| Database Schema (Internal Prod) | PostgreSQL-compatible DDL (`db/postgres_schema.sql`) |
| Automated Tests | `tsx --test` (`src/utils/*.test.ts`, `server/routes/*.test.ts`) |

---

## Repository Layout

```text
├── server.ts                      # Express server, security headers, API logging, dev/prod serving
├── server/
│   ├── db.ts                      # SQLite schema initialization, WAL config, master seeding, queries
│   ├── routes/
│   │   ├── api.ts                 # REST API endpoints & server-side safety gates
│   │   └── api.test.ts            # API security & integration tests (isolated temp SQLite DB)
│   └── services/
│       └── visionEngine.ts        # Fail-safe inspection routing & SSRF-protected FastAPI client
├── src/
│   ├── App.tsx                    # Navigation shell (11 pages), light/dark theme, bootstrap state
│   ├── components/                # CameraWorkspace, InspectionResultPanel, Sidebar, StatusBadge
│   ├── hooks/useCamera.ts         # Browser MediaDevices webcam + image upload + quality analyzer
│   ├── pages/                     # 11 dedicated application pages
│   ├── services/apiClient.ts      # Typed frontend HTTP client
│   ├── types/vision.ts            # Shared TypeScript interfaces
│   └── utils/                     # Pure inspection/calibration/pallet/checklist logic + unit tests
├── python_ai_engine/
│   ├── main.py                    # FastAPI OpenCV/YOLO inference server (auto-spawned when deps exist)
│   ├── opencv_pipelines.py        # Official OpenCV 4.x pipelines for all 5 inspection modules
│   └── requirements.txt           # Python dependencies (opencv-python-headless, fastapi, uvicorn)
├── start_python_ai.sh             # One-click Linux/macOS venv setup & Python OpenCV launcher
├── start_python_ai.bat            # One-click Windows venv setup & Python OpenCV launcher
├── db/postgres_schema.sql         # PostgreSQL production DDL
├── .env.example                   # Environment variable template (no real secrets)
├── .gitignore                     # Excludes .env*, data/*.db*, images, weights, node_modules, dist
└── docs (*.md)                    # Architecture, installation, camera, AI, DB, testing, IT guides
```

---

## Quick Start (Development)

```bash
npm install
cp .env.example .env
npm test
npm run dev
```

To run with native Python `opencv-python-headless` FastAPI on an internal machine (optional — Built-in OpenCV WASM runs automatically even without Python):

```bash
./start_python_ai.sh   # or start_python_ai.bat on Windows
```

Open `http://localhost:3000` (use `https://` or `http://localhost` for browser webcam access).

---

## Data Confidentiality & GitHub Policy

- **Never commit confidential factory assets** to public repositories:
  - Production Heat Exchanger photos, master reference images, or defect samples
  - SQLite database files (`data/*.db*`) containing inspection history or operator records
  - Trained `.pt` / `.onnx` / `.engine` weights or `.env` files with internal hostnames/keys
- `.gitignore` excludes `data/`, `*.db*`, `uploads/`, `captures/`, `.env*` (except `.env.example`), `.venv/`, and `python_ai_engine/weights/`. Always run `git status` before pushing.

---

## Documentation Index

1. `README.md` — Project overview and quick start
2. `SYSTEM_ARCHITECTURE.md` — Component, fail-safe logic, security boundary, and runtime flow architecture
3. `INSTALLATION_GUIDE.md` — Local development & production build setup
4. `CAMERA_SETUP_GUIDE.md` — USB Webcam permissions, lighting, calibration, and RTSP Media Bridge setup
5. `AI_MODEL_INTEGRATION.md` — FastAPI vision service contract, SSRF allowlist, and Golden Sample validation
6. `DATABASE_SCHEMA.md` — SQLite & PostgreSQL table definitions and migration path
7. `TEST_REPORT.md` — Executed automated unit, security, build, and browser verification report
8. `IT_DEPLOYMENT_GUIDE.md` — Internal company server deployment, reverse proxy HTTPS, PostgreSQL, and security checklist
