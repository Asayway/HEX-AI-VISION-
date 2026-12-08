# AI Model Integration Guide — HE AI VISION INSPECTION PRO

## 1. Modular Architecture & Strict Truthfulness

All 5 inspection modules (`fin-damage`, `tube-position`, `return-bend`, `tube-end-dent`, `pallet-counting`) initialize in SQLite with `status = 'not_configured'` and `version = 'UNCONFIGURED'`.

- **No Built-in Fake AI**: The Node.js server **never** guesses `OK` or generates synthetic defect boxes when a trained model is absent or offline.
- **External Vision Engine (`python_ai_engine/main.py`)**: Provided as a standalone FastAPI service interface ready for Ultralytics YOLO (`.pt`), ONNX Runtime (`.onnx`), or custom OpenCV/PyTorch pipelines.

---

## 2. FastAPI Service Contract

Node.js (`server/services/visionEngine.ts`) communicates with each module's configured `endpointUrl`:

### Health Check (`GET /health`)
Triggered from **AI Model Management** (`POST /api/ai-models/:id/test`):

```json
{
  "status": "ok",
  "engine": "fastapi-opencv-yolo-interface",
  "models_loaded": true
}
```

> Return HTTP `200` only when the service is ready; note that `python_ai_engine/main.py` intentionally returns `"models_loaded": false` and `status: "REVIEW"` on `/api/v1/inspect/*` until real `.pt`/`.onnx` weights are plugged in.

### Inference Request (`POST /api/v1/inspect/{module_slug}`)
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
