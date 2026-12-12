"""
OpenCV 4.x Computer Vision Inspection Pipelines for Heat Exchanger Lines HE1-HE5.
Free & open-source (Apache 2.0 via official opencv-python-headless).
"""

import base64
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np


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


def clamp_roi(img_w: int, img_h: int, roi: Optional[Dict[str, Any]]) -> Tuple[int, int, int, int]:
    roi = roi or {}
    rx = max(0.0, min(0.95, float(roi.get("x", 0.0))))
    ry = max(0.0, min(0.95, float(roi.get("y", 0.0))))
    rw = max(0.05, min(1.0 - rx, float(roi.get("width", 1.0))))
    rh = max(0.05, min(1.0 - ry, float(roi.get("height", 1.0))))
    x1 = max(0, min(img_w - 16, round(rx * img_w)))
    y1 = max(0, min(img_h - 16, round(ry * img_h)))
    x2 = max(x1 + 16, min(img_w, round((rx + rw) * img_w)))
    y2 = max(y1 + 16, min(img_h, round((ry + rh) * img_h)))
    return x1, y1, x2 - x1, y2 - y1


def norm_bbox(
    lx: int, ly: int, lw: int, lh: int, roi_x: int, roi_y: int, full_w: int, full_h: int
) -> List[float]:
    nx = max(0.0, min(1.0, (roi_x + lx) / max(1, full_w)))
    ny = max(0.0, min(1.0, (roi_y + ly) / max(1, full_h)))
    nw = max(0.01, min(1.0 - nx, lw / max(1, full_w)))
    nh = max(0.01, min(1.0 - ny, lh / max(1, full_h)))
    return [round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)]


def inspect_fin_damage_cv(bgr: np.ndarray, config: Dict[str, Any]) -> Dict[str, Any]:
    full_h, full_w = bgr.shape[:2]
    rx, ry, rw, rh = clamp_roi(full_w, full_h, config.get("roi"))
    roi_bgr = bgr[ry : ry + rh, rx : rx + rw]

    gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    gx = cv2.Sobel(blur, cv2.CV_16S, 1, 0, ksize=3)
    gy = cv2.Sobel(blur, cv2.CV_16S, 0, 1, ksize=3)
    abs_gx = cv2.convertScaleAbs(gx)
    abs_gy = cv2.convertScaleAbs(gy)
    edges = cv2.Canny(blur, 50, 150)

    total_edge_density = float(cv2.countNonZero(edges)) / max(1, rw * rh)
    if total_edge_density < 0.008:
        return {
            "status": "REVIEW",
            "defect_classification": ["LowFeatureContrast"],
            "detections": [],
            "confidence": 0.55,
            "error_details": f"OpenCV Python Fin Analysis: Edge density ต่ำ ({total_edge_density * 100:.2f}%) กรุณาปรับแสงหรือโฟกัส",
        }

    grid_rows, grid_cols = 4, 4
    tile_h = max(8, rh // grid_rows)
    tile_w = max(8, rw // grid_cols)
    tiles = []
    for r in range(grid_rows):
        for c in range(grid_cols):
            x1 = c * tile_w
            y1 = r * tile_h
            w = rw - x1 if c == grid_cols - 1 else tile_w
            h = rh - y1 if r == grid_rows - 1 else tile_h
            sub_edges = edges[y1 : y1 + h, x1 : x1 + w]
            sub_gx = abs_gx[y1 : y1 + h, x1 : x1 + w]
            sub_gy = abs_gy[y1 : y1 + h, x1 : x1 + w]
            edge_density = float(cv2.countNonZero(sub_edges)) / max(1, w * h)
            mean_gx = float(np.mean(sub_gx))
            mean_gy = float(np.mean(sub_gy))
            horiz_ratio = mean_gy / max(1e-5, mean_gx + mean_gy)
            tiles.append({"x": x1, "y": y1, "w": w, "h": h, "edge_density": edge_density, "horiz_ratio": horiz_ratio})

    med_edges = float(np.median([t["edge_density"] for t in tiles]))
    med_horiz = float(np.median([t["horiz_ratio"] for t in tiles]))
    fin_std = config.get("finStandards") or {}
    bent_th = float(fin_std.get("bentThreshold", 0.65))
    crushed_th = float(fin_std.get("crushedThreshold", 0.70))
    missing_allowed = bool(fin_std.get("missingFinAllowed", False))

    detections = []
    defect_types: List[str] = []
    scores: List[float] = []

    for idx, t in enumerate(tiles):
        orient_delta = abs(t["horiz_ratio"] - med_horiz)
        density_ratio = t["edge_density"] / max(1e-5, med_edges)
        is_missing = (not missing_allowed) and med_edges > 0.025 and density_ratio < 0.30
        is_crushed = density_ratio > 1.35 + (1.0 - crushed_th)
        is_bent = orient_delta > 0.14 + (1.0 - bent_th) * 0.28

        if is_missing or is_crushed or is_bent:
            label = "BentFin"
            score = min(0.96, 0.72 + min(0.24, orient_delta * 0.9))
            if is_missing:
                label = "MissingFin"
                score = min(0.95, 0.72 + (1.0 - density_ratio) * 0.22)
            elif is_crushed:
                label = "CrushedFin"
                score = min(0.96, 0.74 + min(0.22, (density_ratio - 1.3) * 0.25))

            if label not in defect_types:
                defect_types.append(label)
            scores.append(score)
            detections.append(
                {
                    "id": f"FIN-{idx + 1:02d}",
                    "label": label,
                    "confidence": round(score, 3),
                    "bbox": norm_bbox(t["x"], t["y"], t["w"], t["h"], rx, ry, full_w, full_h),
                    "severity": "high" if score >= 0.85 else "medium",
                }
            )

    if detections:
        return {
            "status": "NG",
            "defect_classification": defect_types,
            "detections": detections,
            "confidence": round(float(np.mean(scores)), 3),
            "error_details": f"OpenCV Python Fin Inspection: พบจุดผิดปกติ {len(detections)} โซน (Edge density={total_edge_density * 100:.1f}%)",
        }

    horiz_std = float(np.std([t["horiz_ratio"] for t in tiles]))
    ok_conf = max(0.78, min(0.96, 0.95 - horiz_std * 0.8))
    return {
        "status": "OK",
        "defect_classification": ["None"],
        "detections": [],
        "confidence": round(ok_conf, 3),
        "error_details": f"OpenCV Python Fin Inspection: แนวครีบสม่ำเสมอ ({total_edge_density * 100:.1f}% edge density, std={horiz_std:.3f})",
    }


def inspect_tube_position_cv(bgr: np.ndarray, config: Dict[str, Any]) -> Dict[str, Any]:
    full_h, full_w = bgr.shape[:2]
    rx, ry, rw, rh = clamp_roi(full_w, full_h, config.get("roi"))
    roi_bgr = bgr[ry : ry + rh, rx : rx + rw]

    gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 1.2)
    ref_tubes = config.get("referenceTubes") or []
    expected_count = max(1, len(ref_tubes))
    min_dim = min(rw, rh)
    approx_spacing = max(14, int(min_dim / max(2.0, (expected_count ** 0.5) * 1.4)))
    min_r = max(4, int(approx_spacing * 0.12))
    max_r = max(min_r + 6, int(min_dim * 0.24))

    found: List[Tuple[float, float, float, float]] = []
    circles = cv2.HoughCircles(
        blur,
        cv2.HOUGH_GRADIENT,
        dp=1.2,
        minDist=max(12, int(min_r * 1.8)),
        param1=90,
        param2=26,
        minRadius=min_r,
        maxRadius=max_r,
    )
    if circles is not None:
        for c in circles[0]:
            cx, cy, r = float(c[0]), float(c[1]), float(c[2])
            if 0 <= cx < rw and 0 <= cy < rh:
                found.append((cx, cy, r, 0.89))

    if len(found) < max(1, expected_count // 2):
        _, thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        cnts, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        min_area = np.pi * min_r * min_r * 0.65
        max_area = np.pi * max_r * max_r * 1.4
        for cnt in cnts:
            area = float(cv2.contourArea(cnt))
            if area < min_area or area > max_area:
                continue
            perim = float(cv2.arcLength(cnt, True))
            if perim <= 1e-5:
                continue
            circ = (4.0 * np.pi * area) / (perim * perim)
            if circ < 0.58:
                continue
            (cx, cy), radius = cv2.minEnclosingCircle(cnt)
            if not any(((cx - f[0]) ** 2 + (cy - f[1]) ** 2) ** 0.5 < max(10.0, radius * 0.9) for f in found):
                found.append((float(cx), float(cy), float(radius), min(0.92, 0.65 + circ * 0.25)))

    found.sort(key=lambda item: (round(item[1] / max(12, min_r * 2)), item[0]))
    centers = []
    detections = []
    for idx, (cx, cy, r, conf) in enumerate(found[:120]):
        tid = f"TUBE-{idx + 1:02d}"
        centers.append(
            {
                "id": tid,
                "x": round(max(0.0, min(1.0, (rx + cx) / max(1, full_w))), 4),
                "y": round(max(0.0, min(1.0, (ry + cy) / max(1, full_h))), 4),
            }
        )
        detections.append(
            {
                "id": tid,
                "label": "TubeCenter",
                "confidence": round(conf, 3),
                "bbox": norm_bbox(round(cx - r), round(cy - r), round(r * 2), round(r * 2), rx, ry, full_w, full_h),
            }
        )

    avg_conf = round(float(np.mean([f[3] for f in found])), 3) if found else None
    return {
        "status": "OK" if centers else "REVIEW",
        "defect_classification": ["None"] if centers else ["NoTubesDetected"],
        "detections": detections,
        "detected_tube_centers": centers,
        "confidence": avg_conf,
        "error_details": f"OpenCV Python Tube Detection: พบจุดศูนย์กลางท่อ {len(centers)} จุดใน ROI",
    }


def inspect_return_bend_cv(bgr: np.ndarray, part_number: str, config: Dict[str, Any]) -> Dict[str, Any]:
    ref_map = config.get("referenceImagesByPart") or {}
    ref_url = ref_map.get(part_number) or config.get("referenceImageDataUrl")
    if not ref_url:
        return {
            "status": "REVIEW",
            "defect_classification": ["MasterReferenceMissing"],
            "detections": [],
            "confidence": None,
            "error_details": f"ไม่มีภาพ Master Reference สำหรับรุ่น {part_number}",
        }

    ref_bgr = decode_data_url_to_bgr(ref_url)
    full_h, full_w = bgr.shape[:2]
    ref_h, ref_w = ref_bgr.shape[:2]

    rx, ry, rw, rh = clamp_roi(full_w, full_h, config.get("roi"))
    rrx, rry, rrw, rrh = clamp_roi(ref_w, ref_h, config.get("roi"))

    live_roi = bgr[ry : ry + rh, rx : rx + rw]
    ref_roi = cv2.resize(ref_bgr[rry : rry + rrh, rrx : rrx + rrw], (rw, rh), interpolation=cv2.INTER_AREA)

    live_gray = cv2.normalize(cv2.GaussianBlur(cv2.cvtColor(live_roi, cv2.COLOR_BGR2GRAY), (5, 5), 0), None, 0, 255, cv2.NORM_MINMAX)
    ref_gray = cv2.normalize(cv2.GaussianBlur(cv2.cvtColor(ref_roi, cv2.COLOR_BGR2GRAY), (5, 5), 0), None, 0, 255, cv2.NORM_MINMAX)

    diff = cv2.absdiff(ref_gray, live_gray)
    _, diff_bin = cv2.threshold(diff, 42, 255, cv2.THRESH_BINARY)
    kernel = np.ones((5, 5), np.uint8)
    cleaned = cv2.dilate(cv2.morphologyEx(diff_bin, cv2.MORPH_OPEN, kernel), kernel)
    cnts, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    roi_area = rw * rh
    min_blob = max(36.0, roi_area * 0.004)
    rb_std = config.get("returnBendStandards") or {}
    max_offset = max(3.0, float(rb_std.get("maxOffsetPx", 18)))

    detections = []
    total_diff_area = 0.0
    for cnt in cnts:
        area = float(cv2.contourArea(cnt))
        if area < min_blob:
            continue
        bx, by, bw, bh = cv2.boundingRect(cnt)
        if bw < max_offset * 0.4 and bh < max_offset * 0.4 and area < roi_area * 0.01:
            continue
        total_diff_area += area
        conf = min(0.96, 0.72 + min(0.24, (area / max(1, roi_area)) * 4.0))
        detections.append(
            {
                "id": f"RB-{len(detections) + 1:02d}",
                "label": "ReturnBendDeviation",
                "confidence": round(conf, 3),
                "bbox": norm_bbox(bx, by, bw, bh, rx, ry, full_w, full_h),
                "severity": "high" if area > roi_area * 0.03 else "medium",
            }
        )

    diff_ratio = total_diff_area / max(1, roi_area)
    if detections and diff_ratio > 0.012:
        return {
            "status": "NG",
            "defect_classification": ["IncorrectInsertionOrMissingBend"],
            "detections": detections,
            "confidence": round(min(0.96, 0.76 + diff_ratio * 1.5), 3),
            "error_details": f"OpenCV Python Master Diff: พบความต่างจากต้นแบบ {len(detections)} จุด ({diff_ratio * 100:.1f}% ของ ROI)",
        }

    return {
        "status": "OK",
        "defect_classification": ["None"],
        "detections": [],
        "confidence": round(max(0.80, min(0.97, 0.96 - diff_ratio * 2.5)), 3),
        "error_details": f"OpenCV Python Master Diff: ตำแหน่ง Return Bend สอดคล้องกับภาพต้นแบบ (diff={diff_ratio * 100:.2f}%)",
    }


def inspect_tube_end_dent_cv(bgr: np.ndarray, config: Dict[str, Any]) -> Dict[str, Any]:
    full_h, full_w = bgr.shape[:2]
    rx, ry, rw, rh = clamp_roi(full_w, full_h, config.get("roi"))
    roi_bgr = bgr[ry : ry + rh, rx : rx + rw]

    std = config.get("tubeEndStandards") or {}
    min_circ = float(std.get("minCircularity", 0.82))
    max_ecc = float(std.get("maxEccentricity", 0.25))
    max_dent = float(std.get("maxDentRatio", 0.12))
    edge_sens = max(15, min(150, int(std.get("edgeSensitivity", 45))))

    gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, bin_inv = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    edges = cv2.Canny(blur, edge_sens, min(255, edge_sens * 2))
    kernel = np.ones((5, 5), np.uint8)
    edges_closed = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel)

    cnts1, _ = cv2.findContours(bin_inv, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cnts2, _ = cv2.findContours(edges_closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    roi_area = rw * rh
    best = None
    for cnt in list(cnts1) + list(cnts2):
        area = float(cv2.contourArea(cnt))
        if area < roi_area * 0.015 or area > roi_area * 0.92:
            continue
        perim = float(cv2.arcLength(cnt, True))
        if perim <= 1e-5:
            continue
        circ = min(1.0, (4.0 * np.pi * area) / (perim * perim))
        bx, by, bw, bh = cv2.boundingRect(cnt)
        ecc = abs(bw - bh) / max(1, max(bw, bh))
        hull = cv2.convexHull(cnt)
        hull_area = float(cv2.contourArea(hull))
        dent_ratio = max(0.0, (hull_area - area) / max(1.0, hull_area))
        if best is None or area > best["area"]:
            best = {
                "area": area,
                "circ": circ,
                "ecc": ecc,
                "dent": dent_ratio,
                "bx": bx,
                "by": by,
                "bw": bw,
                "bh": bh,
            }

    if best is None:
        return {
            "status": "REVIEW",
            "defect_classification": ["TubeContourNotDetected"],
            "detections": [],
            "confidence": 0.5,
            "error_details": "OpenCV Python Tube End: ไม่พบขอบปลายท่อที่ชัดเจนใน ROI กรุณาปรับกรอบหรือความคมชัด",
        }

    defects: List[str] = []
    if best["dent"] > max_dent:
        defects.append("DentedTubeEnd")
    if best["circ"] < min_circ:
        defects.append("CircularityFail")
    if best["ecc"] > max_ecc:
        defects.append("CrushedTubeOpening")

    bbox = norm_bbox(best["bx"], best["by"], best["bw"], best["bh"], rx, ry, full_w, full_h)
    metrics_msg = (
        f"Circularity={best['circ']:.3f} (min {min_circ:.2f}), "
        f"Eccentricity={best['ecc']:.3f} (max {max_ecc:.2f}), "
        f"DentRatio={best['dent']:.3f} (max {max_dent:.2f})"
    )

    if defects:
        margin_fail = max(
            max(0.0, (min_circ - best["circ"]) * 2.0),
            max(0.0, (best["dent"] - max_dent) * 3.0),
            max(0.0, (best["ecc"] - max_ecc) * 2.0),
        )
        conf = round(min(0.97, 0.78 + min(0.19, margin_fail)), 3)
        return {
            "status": "NG",
            "defect_classification": defects,
            "detections": [
                {
                    "id": "DENT-01",
                    "label": defects[0],
                    "confidence": conf,
                    "bbox": bbox,
                    "severity": "high" if margin_fail > 0.15 else "medium",
                }
            ],
            "confidence": conf,
            "error_details": f"OpenCV Python Tube End NG: {metrics_msg}",
        }

    conf = round(max(0.80, min(0.97, 0.80 + (best["circ"] - min_circ) * 0.9)), 3)
    return {
        "status": "OK",
        "defect_classification": ["None"],
        "detections": [
            {
                "id": "TUBE-OK-01",
                "label": "TubeEndOK",
                "confidence": conf,
                "bbox": bbox,
                "severity": "low",
            }
        ],
        "confidence": conf,
        "error_details": f"OpenCV Python Tube End OK: {metrics_msg}",
    }


def inspect_pallet_counting_cv(bgr: np.ndarray, config: Dict[str, Any]) -> Dict[str, Any]:
    full_h, full_w = bgr.shape[:2]
    rx, ry, rw, rh = clamp_roi(full_w, full_h, config.get("roi"))
    roi_bgr = bgr[ry : ry + rh, rx : rx + rw]

    layout = config.get("palletLayout") or {}
    rows = max(1, int(layout.get("rows", 4)))
    cols = max(1, int(layout.get("cols", 6)))
    slots = rows * cols

    gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, th_inv = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    _, th_norm = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

    roi_area = rw * rh
    expected_slot_area = roi_area / max(1, slots)
    min_obj_area = max(25.0, expected_slot_area * 0.08)
    max_obj_area = expected_slot_area * 1.85
    kernel = np.ones((3, 3), np.uint8)

    def extract_valid(mask: np.ndarray) -> List[Tuple[int, int, int, int, float]]:
        opened = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
        cnts, _ = cv2.findContours(opened, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        boxes = []
        for cnt in cnts:
            area = float(cv2.contourArea(cnt))
            if min_obj_area <= area <= max_obj_area:
                bx, by, bw, bh = cv2.boundingRect(cnt)
                if bw < rw * 0.92 and bh < rh * 0.92:
                    boxes.append((bx, by, bw, bh, area))
        return boxes

    inv_boxes = extract_valid(th_inv)
    norm_boxes = extract_valid(th_norm)
    chosen = inv_boxes if len(inv_boxes) >= len(norm_boxes) else norm_boxes
    chosen.sort(key=lambda b: (round(b[1] / max(10, rh / rows)), b[0]))

    detections = []
    for idx, (bx, by, bw, bh, area) in enumerate(chosen[:500]):
        area_ratio = area / max(1.0, expected_slot_area)
        conf = round(max(0.74, min(0.96, 0.92 - abs(0.45 - min(0.9, area_ratio)) * 0.25)), 3)
        detections.append(
            {
                "id": f"WP-{idx + 1:02d}",
                "label": "Workpiece",
                "confidence": conf,
                "bbox": norm_bbox(bx, by, bw, bh, rx, ry, full_w, full_h),
            }
        )

    avg_conf = round(float(np.mean([d["confidence"] for d in detections])), 3) if detections else None
    return {
        "status": "OK" if detections else "REVIEW",
        "defect_classification": ["None"] if detections else ["NoWorkpiecesDetected"],
        "detections": detections,
        "confidence": avg_conf,
        "error_details": f"OpenCV Python Pallet Segmentation: ตรวจพบชิ้นงานอิสระ {len(detections)} ชิ้น (ผังเป้าหมาย {rows}x{cols})",
    }
