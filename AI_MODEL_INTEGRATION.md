# AI Model Integration Guide — HE AI VISION INSPECTION PRO

## 1. Hybrid OpenCV Auto-Connect & Strict Truthfulness

All 5 inspection modules (`fin-damage`, `tube-position`, `return-bend`, `tube-end-dent`, `pallet-counting`) now auto-register on startup with **OpenCV (`opencv_custom`, `OpenCV-4.x-Auto`)** under the open-source Apache 2.0 license (zero paid API fees):

1. **Primary Engine (`python_ai_engine/`)**: Runs official `opencv-python-headless` inside FastAPI (`http://127.0.0.1:8000`) with dedicated algorithms in `python_ai_engine/opencv_pipelines.py`. On startup, `server/services/pythonProcessManager.ts` automatically spawns `uvicorn` whenever `cv2`, `fastapi`, and `uvicorn` are available (or you can run `./start_python_ai.sh` / `start_python_ai.bat`).
2. **Automatic Fallback (`server/services/opencvWasmEngine.ts`)**: When Python `cv2` is not installed or the Python FastAPI server is stopped, Node.js automatically runs the matching OpenCV 4.x Computer Vision pipeline via `@techstark/opencv-js` (OpenCV WASM) or when `endpointUrl` is set to `builtin://opencv-wasm`.
3. **Zero Fake AI**: Every `OK`/`NG`/`REVIEW` decision comes strictly from deterministic pixel geometry (Sobel/Canny edges, Hough circles, contour circularity/eccentricity/convex hull dent ratio, structural reference diff, and Otsu workpiece segmentation) or explicit external model outputs. Non-OpenCV models (`yolo_v8`, `yolo_v11`, `onnx_runtime`, `pytorch_fastapi`) still enter Fail-Safe (`ERROR` / `AI_SERVICE_UNREACHABLE`) if their endpoint is unreachable, and unconfigured models (`not_configured`) always return `REVIEW` (`AI_MODEL_NOT_CONFIGURED`).

---

## 2. FastAPI Service Contract & Runtime Endpoints

Node.js (`server/services/visionEngine.ts`) communicates with each module's configured `endpointUrl` (`http(s)://...` or `builtin://opencv-wasm`), and exposes:

- `GET /api/vision-runtime`: Live connectivity status for Python OpenCV FastAPI and Built-in OpenCV WASM.
- `POST /api/ai-models/auto-connect-opencv`: One-click registration/activation of OpenCV across all 5 modules.

### Health Check (`GET /health`)
Triggered automatically at startup and from **AI Model Management** (`POST /api/ai-models/:id/test`):

```json
{
  "status": "ok",
  "engine": "python-opencv-fastapi",
  "opencv_version": "4.10.0",
  "models_loaded": true,
  "modules": ["fin-damage", "tube-position", "return-bend", "tube-end-dent", "pallet-counting"]
}
```
Sent by Node.js with an 8-second timeout and `redirect: 'manual'`:

```json
{
  "module_slug": "fin-damage",
  "part_number": "HE-4020-A",
  "line_id": "HE1",
  "image_data_url": "data:image/jpeg;base64,...",
  "image_width": 1280,
  "image_height": 720,
  "config": {
    "roi": { "x": 0.1, "y": 0.1, "width": 0.8, "height": 0.8 },
    "finStandards": { "minConfidence": 0.75 }
  }
}
```

### Inference Response Schema

```json
{
  "status": "OK",
  "defect_classification": ["None"],
  "detections": [
    {
      "id": "D-01",
      "label": "BentFin",
      "confidence": 0.91,
      "bbox": [0.22, 0.35, 0.14, 0.18],
      "severity": "high"
    }
  ],
  "confidence": 0.91,
  "detected_tube_centers": [{ "id": "R1-C1", "x": 0.18, "y": 0.25 }],
  "error_details": null
}
```

- `status` must be one of `OK`, `NG`, `REVIEW`, `ERROR`, `HOLD` (unknown strings fall back to `REVIEW`).
- `confidence` is clamped server-side to `[0, 1]`.
- `bbox` coordinates are normalized `[x, y, width, height]` in `[0, 1]`.
- `detected_tube_centers` (used by `tube-position`) are evaluated by Node.js `evaluateTubePositions()` against registered reference coordinates and calibration scale.

---

## 3. SSRF & Endpoint Allowlist Controls

1. Configure `INTERNAL_AI_ALLOWLIST` in `.env` with only trusted internal hosts/IPs (e.g., `127.0.0.1,localhost,10.20.5.30`).
2. `validateVisionEndpointUrl()` blocks:
   - Non-`http`/`https` schemes
   - Embedded credentials (`user:pass@`)
   - Cloud metadata/link-local/wildcard hosts (`169.254.*`, `0.0.0.0`, `::`, `fe80:*`)
   - Any hostname not listed in `INTERNAL_AI_ALLOWLIST`
3. Outbound `fetch()` uses `redirect: 'manual'` and treats HTTP `3xx` redirects as blocked errors.
4. `PUT /api/ai-models/:id` rejects setting `status = 'active'` while `endpointUrl` is empty.

---

## 4. Golden Sample Validation Workflow Before Production

Before switching any module's model to `active` in production:

1. Train and version weights offline on curated, company-approved plant images (store `.pt`/`.onnx` weights outside Git).
2. Run offline evaluation across **Golden Samples** (known `OK` and known `NG` defects for each Part Number).
3. Record `validatedSamples` and `validatedAccuracy` in **AI Model Management** only from measured validation runs.
4. Run the **Pre-Trial Checklist** in **Offline / Shadow Mode** (`Gate 1`) prior to QC sign-off (`Gate 2`).
