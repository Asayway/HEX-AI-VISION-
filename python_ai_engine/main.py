"""
HE AI VISION INSPECTION PRO - Python FastAPI Vision AI Service Interface
-----------------------------------------------------------------------
Deploy this service on an internal GPU/CPU server with trained YOLO/OpenCV models.
Node.js backend calls these endpoints when an AI Model is configured & set to active.
"""

import base64
import io
import time
from typing import Any, Dict, List, Optional

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI(
    title="HE AI Vision Engine (Python FastAPI)",
    version="1.0.0",
    description="External Vision Inference Engine for Heat Exchanger Lines HE1-HE5",
)


class InspectionRequest(BaseModel):
    module_slug: str
    part_number: str
    line_id: str
    image_data_url: str
    image_width: int
    image_height: int
    config: Dict[str, Any] = {}


def decode_data_url_to_bgr(data_url: str) -> np.ndarray:
    if "," not in data_url:
        raise ValueError("Invalid image data URL")
    _, b64_data = data_url.split(",", 1)
    img_bytes = base64.b64decode(b64_data)
    np_arr = np.frombuffer(img_bytes, np.uint8)
    img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Unable to decode image buffer")
    return img


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "engine": "fastapi-opencv-yolo-interface",
        "models_loaded": False,
        "note": "Load trained .pt / .onnx weights before setting production active status",
    }


@app.post("/api/v1/inspect/{module_slug}")
def inspect_module(module_slug: str, req: InspectionRequest) -> Dict[str, Any]:
    t0 = time.perf_counter()
    try:
        frame = decode_data_url_to_bgr(req.image_data_url)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Image decode failed: {exc}")

    h, w = frame.shape[:2]
    # Replace the block below with actual Ultralytics YOLO / OpenCV model inference:
    # e.g., results = loaded_models[module_slug].predict(frame, conf=...)
    # Never fabricate OK predictions if trained weights are not loaded!
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    return {
        "status": "REVIEW",
        "defect_classification": ["TrainedWeightsNotLoaded"],
        "detections": [],
        "confidence": None,
        "processing_time_ms": elapsed_ms,
        "image_shape": [w, h],
        "error_details": f"FastAPI engine decoded {w}x{h} image for '{module_slug}', waiting for trained model weights (.pt/.onnx).",
    }
