import type {
  CalibrationConfig,
  CountingStatus,
  DetectionBox,
  ImageQualityMetrics,
  InspectionStatus,
  PalletLayoutConfig,
  ReferenceTubePoint,
  RoiBox,
  TubeDeviationResult,
} from '../types/vision';

export interface CalibrationValidationResult {
  valid: boolean;
  reason: string | null;
}

export function validateCalibration(cal: CalibrationConfig | null | undefined): CalibrationValidationResult {
  if (!cal || !cal.isCalibrated) {
    return {
      valid: false,
      reason: 'ยังไม่ได้คาลิเบรต (Calibration Required) — ห้ามรายงานค่าเป็นมิลลิเมตร',
    };
  }
  if (
    !Number.isFinite(cal.referencePixels) ||
    !Number.isFinite(cal.referenceMm) ||
    !Number.isFinite(cal.pixelsPerMm) ||
    cal.referencePixels <= 0 ||
    cal.referenceMm <= 0 ||
    cal.pixelsPerMm <= 0
  ) {
    return {
      valid: false,
      reason: 'ค่าคาลิเบรตไม่ถูกต้อง (Invalid Calibration Values) — กรุณาตั้งค่าใหม่อีกครั้ง',
    };
  }
  const expectedRatio = cal.referencePixels / cal.referenceMm;
  if (Math.abs(expectedRatio - cal.pixelsPerMm) > 0.05 * expectedRatio) {
    return {
      valid: false,
      reason: 'อัตราส่วน pixels/mm ไม่สอดคล้องกับค่าอ้างอิง',
    };
  }
  return { valid: true, reason: null };
}

export function computePixelsPerMm(referencePixels: number, referenceMm: number): number | null {
  if (!Number.isFinite(referencePixels) || !Number.isFinite(referenceMm)) return null;
  if (referencePixels <= 0 || referenceMm <= 0) return null;
  return Number((referencePixels / referenceMm).toFixed(4));
}

export function pixelsToMillimeters(
  pixels: number,
  cal: CalibrationConfig | null | undefined
): number | null {
  if (!Number.isFinite(pixels)) return null;
  const check = validateCalibration(cal);
  if (!check.valid || !cal) return null;
  return Number((pixels / cal.pixelsPerMm).toFixed(3));
}

export function computeBoundingBoxIoU(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const [ax, ay, aw, ah] = a;
  const [bx, by, bw, bh] = b;
  const x1 = Math.max(ax, bx);
  const y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw);
  const y2 = Math.min(ay + ah, by + bh);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const unionArea = aw * ah + bw * bh - interArea;
  if (unionArea <= 0) return 0;
  return interArea / unionArea;
}

export interface PalletEvaluationResult {
  targetQuantity: number;
  actualQuantity: number;
  difference: number;
  countingStatus: CountingStatus;
  inspectionStatus: InspectionStatus;
  duplicateIds: string[];
  overlapDetected: boolean;
  missingPositions: Array<{ row: number; col: number; label: string }>;
  reason: string;
}

export function evaluatePalletCount(
  detections: DetectionBox[],
  layout: PalletLayoutConfig,
  modelConfigured: boolean
): PalletEvaluationResult {
  const targetQuantity = Math.max(0, Math.floor(layout.targetQuantity));

  if (!modelConfigured) {
    return {
      targetQuantity,
      actualQuantity: 0,
      difference: -targetQuantity,
      countingStatus: 'REVIEW',
      inspectionStatus: 'REVIEW',
      duplicateIds: [],
      overlapDetected: false,
      missingPositions: [],
      reason: 'AI MODEL NOT CONFIGURED — ไม่สามารถตรวจนับชิ้นงานอัตโนมัติได้',
    };
  }

  // Prevent duplicate counting by checking detection IDs
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const uniqueDetections: DetectionBox[] = [];

  for (const det of detections) {
    if (seenIds.has(det.id)) {
      duplicateIds.push(det.id);
    } else {
      seenIds.add(det.id);
      uniqueDetections.push(det);
    }
  }

  // Check overlapping or ambiguous detections
  let overlapDetected = uniqueDetections.some((d) => Boolean(d.ambiguousOverlap));
  const iouLimit = layout.overlapIouThreshold > 0 ? layout.overlapIouThreshold : 0.45;
  if (!overlapDetected) {
    for (let i = 0; i < uniqueDetections.length; i++) {
      for (let j = i + 1; j < uniqueDetections.length; j++) {
        if (computeBoundingBoxIoU(uniqueDetections[i].bbox, uniqueDetections[j].bbox) >= iouLimit) {
          overlapDetected = true;
          break;
        }
      }
      if (overlapDetected) break;
    }
  }

  const actualQuantity = uniqueDetections.length;
  const difference = actualQuantity - targetQuantity;

  // Map occupied grid slots (normalized 0..1 across layout.rows x layout.cols)
  const missingPositions: Array<{ row: number; col: number; label: string }> = [];
  const rows = Math.max(1, layout.rows);
  const cols = Math.max(1, layout.cols);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const slotIndex = r * cols + c + 1;
      if (slotIndex > targetQuantity) continue;
      const slotCenterX = (c + 0.5) / cols;
      const slotCenterY = (r + 0.5) / rows;

      const occupied = uniqueDetections.some((d) => {
        const [x, y, w, h] = d.bbox;
        const cx = x + w / 2;
        const cy = y + h / 2;
        return (
          Math.abs(cx - slotCenterX) <= 0.55 / cols &&
          Math.abs(cy - slotCenterY) <= 0.55 / rows
        );
      });

      if (!occupied) {
        missingPositions.push({
          row: r + 1,
          col: c + 1,
          label: `R${r + 1}-C${c + 1}`,
        });
      }
    }
  }

  if (overlapDetected || (!layout.allowDuplicateIds && duplicateIds.length > 0)) {
    return {
      targetQuantity,
      actualQuantity,
      difference,
      countingStatus: 'REVIEW',
      inspectionStatus: 'REVIEW',
      duplicateIds,
      overlapDetected,
      missingPositions,
      reason: overlapDetected
        ? 'ตรวจพบชิ้นงานซ้อนทับหรือแยกไม่ออก — ส่งสถานะ REVIEW เพื่อความปลอดภัย'
        : 'ตรวจพบ Detection ID ซ้ำซ้อน — ส่งสถานะ REVIEW เพื่อตรวจสอบซ้ำ',
    };
  }

  let countingStatus: CountingStatus = 'MATCH';
  let inspectionStatus: InspectionStatus = 'OK';
  let reason = 'จำนวนชิ้นงานตรงตามเป้าหมาย (MATCH)';

  if (actualQuantity < targetQuantity) {
    countingStatus = 'SHORTAGE';
    inspectionStatus = 'NG';
    reason = `ชิ้นงานขาดจำนวน ${Math.abs(difference)} ชิ้น (SHORTAGE)`;
  } else if (actualQuantity > targetQuantity) {
    countingStatus = 'EXCESS';
    inspectionStatus = 'NG';
    reason = `ชิ้นงานเกินจำนวน +${difference} ชิ้น (EXCESS)`;
  }

  return {
    targetQuantity,
    actualQuantity,
    difference,
    countingStatus,
    inspectionStatus,
    duplicateIds,
    overlapDetected: false,
    missingPositions,
    reason,
  };
}

export function evaluateTubePositions(
  detectedCenters: Array<{ id: string; x: number; y: number }>,
  referenceTubes: ReferenceTubePoint[],
  tolerancePx: number,
  imageWidth: number,
  imageHeight: number,
  calibration: CalibrationConfig
): {
  status: InspectionStatus;
  calibrationValid: boolean;
  deviations: TubeDeviationResult[];
  missingCount: number;
  outOfToleranceCount: number;
  reason: string;
} {
  if (referenceTubes.length === 0) {
    return {
      status: 'REVIEW',
      calibrationValid: validateCalibration(calibration).valid,
      deviations: [],
      missingCount: 0,
      outOfToleranceCount: 0,
      reason: 'ยังไม่ได้กำหนดตำแหน่งท่ออ้างอิง (Reference Template Missing)',
    };
  }

  const calValid = validateCalibration(calibration).valid;
  const usedDetections = new Set<string>();
  const deviations: TubeDeviationResult[] = [];
  let missingCount = 0;
  let outOfToleranceCount = 0;

  const maxMatchRadiusPx = Math.max(tolerancePx * 3, 45);

  for (const ref of referenceTubes) {
    let bestDet: { id: string; x: number; y: number } | null = null;
    let bestDistPx = Infinity;

    for (const det of detectedCenters) {
      if (usedDetections.has(det.id)) continue;
      const dx = (det.x - ref.x) * imageWidth;
      const dy = (det.y - ref.y) * imageHeight;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDistPx && dist <= maxMatchRadiusPx) {
        bestDistPx = dist;
        bestDet = det;
      }
    }

    if (!bestDet) {
      missingCount++;
      deviations.push({
        referenceId: ref.id,
        detectedId: null,
        refX: ref.x,
        refY: ref.y,
        actualX: null,
        actualY: null,
        deviationPx: null,
        deviationMm: null,
        missing: true,
        outOfTolerance: true,
      });
    } else {
      usedDetections.add(bestDet.id);
      const roundedPx = Number(bestDistPx.toFixed(2));
      const outOfTol = roundedPx > tolerancePx;
      if (outOfTol) outOfToleranceCount++;
      deviations.push({
        referenceId: ref.id,
        detectedId: bestDet.id,
        refX: ref.x,
        refY: ref.y,
        actualX: bestDet.x,
        actualY: bestDet.y,
        deviationPx: roundedPx,
        deviationMm: calValid ? pixelsToMillimeters(roundedPx, calibration) : null,
        missing: false,
        outOfTolerance: outOfTol,
      });
    }
  }

  if (!calValid) {
    return {
      status: 'REVIEW',
      calibrationValid: false,
      deviations,
      missingCount,
      outOfToleranceCount,
      reason: 'ยังไม่ได้คาลิเบรต (Calibration Invalid) — ไม่สามารถรายงานระยะเบี่ยงเบนเป็น mm และไม่อนุมัติ OK',
    };
  }

  if (missingCount > 0 || outOfToleranceCount > 0) {
    return {
      status: 'NG',
      calibrationValid: true,
      deviations,
      missingCount,
      outOfToleranceCount,
      reason: `พบท่อหาย ${missingCount} จุด, ตำแหน่งเกินเกณฑ์ ${outOfToleranceCount} จุด`,
    };
  }

  return {
    status: 'OK',
    calibrationValid: true,
    deviations,
    missingCount: 0,
    outOfToleranceCount: 0,
    reason: 'ตำแหน่งท่อทุกจุดอยู่ในค่าความคลาดเคลื่อนที่กำหนด',
  };
}

export function analyzeRgbaImageQuality(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  roi?: RoiBox | null
): ImageQualityMetrics {
  if (width <= 2 || height <= 2 || rgba.length < width * height * 4) {
    return {
      meanBrightness: 0,
      contrastStdDev: 0,
      edgeDensity: 0,
      estimatedCircularity: null,
      qualityOk: false,
      qualityIssues: ['ขนาดภาพไม่ถูกต้องหรือไม่สมบูรณ์'],
    };
  }

  const startX = roi ? Math.max(1, Math.floor(roi.x * width)) : 1;
  const startY = roi ? Math.max(1, Math.floor(roi.y * height)) : 1;
  const endX = roi ? Math.min(width - 2, Math.floor((roi.x + roi.width) * width)) : width - 2;
  const endY = roi ? Math.min(height - 2, Math.floor((roi.y + roi.height) * height)) : height - 2;

  if (endX <= startX || endY <= startY) {
    return {
      meanBrightness: 0,
      contrastStdDev: 0,
      edgeDensity: 0,
      estimatedCircularity: null,
      qualityOk: false,
      qualityIssues: ['พื้นที่ ROI เล็กเกินไป'],
    };
  }

  const stride = Math.max(1, Math.floor(Math.max(endX - startX, endY - startY) / 160));
  let count = 0;
  let sum = 0;
  let sumSq = 0;
  let strongEdges = 0;

  const lum = (x: number, y: number): number => {
    const idx = (y * width + x) * 4;
    return 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
  };

  for (let y = startY; y <= endY; y += stride) {
    for (let x = startX; x <= endX; x += stride) {
      const l = lum(x, y);
      sum += l;
      sumSq += l * l;
      const gx = lum(x + 1, y) - lum(x - 1, y);
      const gy = lum(x, y + 1) - lum(x, y - 1);
      const mag = Math.hypot(gx, gy);
      if (mag > 45) strongEdges++;
      count++;
    }
  }

  const mean = count > 0 ? sum / count : 0;
  const variance = count > 0 ? Math.max(0, sumSq / count - mean * mean) : 0;
  const stdDev = Math.sqrt(variance);
  const edgeDensity = count > 0 ? strongEdges / count : 0;

  const issues: string[] = [];
  if (mean < 20) issues.push('ภาพมืดเกินไป (Underexposed)');
  if (mean > 245) issues.push('ภาพสว่างจ้าเกินไป (Overexposed)');
  if (stdDev < 8) issues.push('ความคมชัด/คอนทราสต์ต่ำมาก (Low Contrast / Blank Frame)');

  return {
    meanBrightness: Number(mean.toFixed(1)),
    contrastStdDev: Number(stdDev.toFixed(1)),
    edgeDensity: Number(edgeDensity.toFixed(3)),
    estimatedCircularity: null,
    qualityOk: issues.length === 0,
    qualityIssues: issues,
  };
}

export function computeFailSafeStatus(params: {
  cameraConnected: boolean;
  modelConfigured: boolean;
  imageQualityOk: boolean;
  referenceRequired: boolean;
  referencePresent: boolean;
  calibrationRequired: boolean;
  calibrationValid: boolean;
  backendReachable: boolean;
}): { status: InspectionStatus; blockedReason: string | null } {
  if (!params.backendReachable) {
    return { status: 'ERROR', blockedReason: 'ไม่สามารถเชื่อมต่อระบบประมวลผลหลังบ้านได้ (Backend Connection Failed)' };
  }
  if (!params.cameraConnected) {
    return { status: 'HOLD', blockedReason: 'ไม่มีภาพหรือกล้องตัดการเชื่อมต่อ (Camera Disconnected)' };
  }
  if (!params.imageQualityOk) {
    return { status: 'REVIEW', blockedReason: 'คุณภาพภาพไม่เพียงพอสำหรับการตรวจสอบ (Insufficient Image Quality)' };
  }
  if (params.referenceRequired && !params.referencePresent) {
    return { status: 'REVIEW', blockedReason: 'ไม่พบข้อมูลอ้างอิง (Reference Configuration Missing)' };
  }
  if (params.calibrationRequired && !params.calibrationValid) {
    return { status: 'REVIEW', blockedReason: 'การคาลิเบรตไม่สมบูรณ์ (Calibration Invalid)' };
  }
  if (!params.modelConfigured) {
    return { status: 'REVIEW', blockedReason: 'AI MODEL NOT CONFIGURED — ระบบไม่อนุมัติผล OK อัตโนมัติ' };
  }
  return { status: 'OK', blockedReason: null };
}
