# System Architecture — HE AI VISION INSPECTION PRO

## 1. High-Level Architecture

The system uses a clean three-tier separation so the browser UI never stores secrets, never runs unverified AI heuristics as `OK`, and communicates through a hardened Node.js/Express backend:

```text
+-------------------------------------------------------------------+
| Browser Client (React 19 + TypeScript + Tailwind CSS)             |
| - 11 Dedicated Pages (5 Independent Inspection Modules)           |
| - Browser MediaDevices API (USB Webcam) & Image Upload            |
| - Deterministic Pixel Metrics (Sobel Edge / Brightness / Contrast)|
| - Canvas Overlays (ROI, Calibration Line, Tube Vectors, Grid)     |
+---------------------------------+---------------------------------+
                                  | HTTPS / REST JSON (/api/*)
                                  v
+-------------------------------------------------------------------+
| Node.js + Express Backend (server.ts, server/routes/api.ts)       |
| - Mode separation: Vite middleware (dev) vs dist/ static (prod)   |
| - Structured HTTP access logging (no base64/secret body logging)  |
| - Input validation, SQLite transactions, Pre-Trial safety gates   |
| - Fail-Safe Vision Orchestrator (server/services/visionEngine.ts) |
| - SSRF URL validator + INTERNAL_AI_ALLOWLIST + redirect: manual   |
+-------------------+-----------------------------+-----------------+
                    |                             |
                    | SQL (parameterized)         | HTTP POST (allowlisted)
                    v                             v
+-----------------------------------+   +---------------------------+
| Persistence Layer                 |   | Python Vision AI Engine   |
| - Dev/Single-Node: SQLite WAL     |   | (python_ai_engine/main.py)|
| - Internal Prod: PostgreSQL DDL   |   | - FastAPI + OpenCV        |
|   (db/postgres_schema.sql)        |   | - Custom YOLO / ONNX      |
+-----------------------------------+   +---------------------------+
```

---

## 2. Fail-Safe Decision Architecture (Zero Fabricated `OK`)

Across `server/services/visionEngine.ts` and `src/utils/inspectionLogic.ts`, automated decisions enforce strict fail-safe rules:

1. **Missing / Offline AI Model**: Returns `status: "REVIEW"`, `errorCode: "AI_MODEL_NOT_CONFIGURED"` (or `"AI_SERVICE_UNREACHABLE"`), `confidence: null`, and `modelConfigured: false`. Never fabricates `OK`.
2. **Insufficient Image Quality**: Pitch-dark, overexposed, or zero-contrast frames fail `validateCommonImageInput()` and return `REVIEW` / `IMAGE_QUALITY_INSUFFICIENT`.
3. **Uncalibrated Tube Position**: `validateCalibration()` suppresses millimeter calculations (`deviationMm: null`) until positive pixel-to-mm calibration parameters exist.
4. **Missing Master Reference (Return Bend)**: Blocks automated pass until a reference image or model master is registered.
5. **Pallet Counting Integrity**: Evaluates Target vs Actual (`MATCH`, `SHORTAGE`, `EXCESS`, `REVIEW`), flags overlapping detections (`IoU >= threshold`) and duplicate IDs, and requires active trained detection counts before approving.
6. **PLC Auto-Reject Safety Lock**: `plc_integration_enabled` is locked to `'false'` (`plc_mode = 'RESERVED_DISABLED_NO_AUTO_REJECT'`) and `PUT /api/settings` rejects any attempt to enable PLC auto-reject with HTTP `403`.

---

## 3. Environment & Mode Separation

| Mode | Command | Frontend Serving | Intended Use |
|---|---|---|---|
| **Development** | `npm run dev` (`NODE_ENV=development`) | Express mounts `vite.middlewares` in SPA mode (`server.ts`) | Local engineering & UI/API development |
| **Production** | `npm run build && npm start` (`NODE_ENV=production`) | Express serves prebuilt static bundle from `dist/` with security headers | Internal plant server behind HTTPS reverse proxy |

---

## 4. Security & Trust Boundaries

- **API Key Protection**: No third-party or Gemini API keys are exposed in `src/`. All environment variables live server-side in `.env` (never committed).
- **SSRF Defense**: Outbound calls from Node.js to Python FastAPI validate hostnames against `INTERNAL_AI_ALLOWLIST`, block cloud metadata/link-local/wildcard hosts (`169.254.169.254`, `0.0.0.0`, `::`, `fe80:*`), forbid URL credentials, and disable automatic HTTP redirects (`redirect: 'manual'`).
- **CSV Export Hardening**: `escapeCsvCell()` neutralizes formula injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) in both `PreTrialChecklistPage` and `InspectionHistoryPage`.
- **Current Preview Boundary (Requires Action Before Multi-User Deployment)**: The `Users` table is seeded for future role management, while REST endpoints in this preview run without session authentication/RBAC middleware. Adding SSO/session auth + role guards is mandatory before exposing on a multi-user corporate LAN (see `IT_DEPLOYMENT_GUIDE.md`).

---

## 5. Logging & Error Handling

- **HTTP Access & Error Logging (`server.ts`)**: Every `/api/*` request logs `[ISO-timestamp] [INFO|WARN|ERROR] METHOD PATH -> STATUS (durationMs)` filtered by `LOG_LEVEL`, deliberately omitting request/response bodies so base64 factory images and operator notes are not dumped to stdout logs.
- **Structured Express Error Middleware**: Invalid JSON returns HTTP `400`; unhandled exceptions log server-side and return sanitized HTTP `500` JSON without stack traces.
- **Persistent Audit Trail (`SystemAuditLogs`)**: Critical configuration changes, inspection saves/deletes, part number edits, and checklist saves write timestamped records to `SystemAuditLogs` inside SQLite transactions.
- **Frontend Resilience**: All 5 inspection pages, camera hooks, checklist, history, and settings pages wrap async requests in `try/catch` blocks displaying user-readable banners or fail-safe `ERROR` status panels.
