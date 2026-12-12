"""
HE AI VISION INSPECTION PRO - Python FastAPI + Official OpenCV Vision Engine
--------------------------------------------------------------------------
Deploy this service locally or on an internal factory server.
Provides ready-to-use OpenCV 4.x pipelines across all 5 modules (Apache 2.0, free),
plus optional hooks for custom trained YOLO (.pt) / ONNX weights.
"""

import time
from typing import Any, Dict

import cv2
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from opencv_pipelines import (
    decode_data_url_to_bgr,
    inspect_fin_damage_cv,
    inspect_pallet_counting_cv,
    inspect_return_bend_cv,
    inspect_tube_end_dent_cv,
    inspect_tube_position_cv,
)

app = FastAPI(
    title="HE AI Vision Engine (Python OpenCV FastAPI)",
    version="2.0.0",
    description="OpenCV 4.x Vision Inference Engine for Heat Exchanger Lines HE1-HE5",
)


class InspectionRequest(BaseModel):
    module_slug: str
    part_number: str
    line_id: str
    image_data_url: str
    image_width: int
    image_height: int
    config: Dict[str, Any] = {}


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "engine": "python-opencv-fastapi",
        "opencv_version": cv2.__version__,
        "models_loaded": True,
        "modules": [
            "fin-damage",
            "tube-position",
            "return-bend",
            "tube-end-dent",
            "pallet-counting",
        ],
        "note": "Official OpenCV 4.x pipelines active for all 5 modules",
    }


@app.post("/api/v1/inspect/{module_slug}")
def inspect_module(module_slug: str, req: InspectionRequest) -> Dict[str, Any]:
    t0 = time.perf_counter()
    try:
        bgr = decode_data_url_to_bgr(req.image_data_url)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image payload: {exc}") from exc

    if module_slug == "fin-damage":
        result = inspect_fin_damage_cv(bgr, req.config)
    elif module_slug == "tube-position":
        result = inspect_tube_position_cv(bgr, req.config)
    elif module_slug == "return-bend":
        result = inspect_return_bend_cv(bgr, req.part_number, req.config)
    elif module_slug == "tube-end-dent":
        result = inspect_tube_end_dent_cv(bgr, req.config)
    elif module_slug == "pallet-counting":
        result = inspect_pallet_counting_cv(bgr, req.config)
    else:
        raise HTTPException(status_code=404, detail=f"Unknown module: {module_slug}")

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return {
        "module_slug": module_slug,
        "part_number": req.part_number,
        "line_id": req.line_id,
        "engine": "python-opencv-fastapi",
        "opencv_version": cv2.__version__,
        "processing_time_ms": elapsed_ms,
        **result,
    }
