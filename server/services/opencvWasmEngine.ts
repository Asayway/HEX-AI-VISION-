import { createRequire } from 'node:module';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type {
  DetectionBox,
  InspectionStatus,
  ModuleConfig,
  ModuleSlug,
} from '../../src/types/vision';

const require = createRequire(process.cwd() + '/package.json');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedCv: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let loadingPromise: Promise<any> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getOpenCvWasm(): Promise<any> {
  if (cachedCv) return cachedCv;
  if (!loadingPromise) {
    loadingPromise = (async () => {
      const mod = require('@techstark/opencv-js');
      const cv = mod && typeof mod.then === 'function' ? await mod : mod;
      if (!cv.Mat) {
        await new Promise<void>((resolve) => {
          cv.onRuntimeInitialized = () => resolve();
        });
      }
      cachedCv = cv;
      return cv;
    })();
  }
  return loadingPromise;
}

export interface OpenCVWasmOutput {
  status: InspectionStatus;
  defectClassification: string[];
  detections: DetectionBox[];
  confidence: number | null;
  detectedTubeCenters?: Array<{ id: string; x: number; y: number }>;
  errorDetails?: string;
}

interface DecodedRgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function decodeDataUrlToRgba(dataUrl: string): DecodedRgba {
  const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('รูปแบบ Data URL ของภาพไม่ถูกต้อง');
  }
  const mime = match[1].toLowerCase();
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 20 * 1024 * 1024) {
    throw new Error('ขนาดภาพเกิน 20MB');
  }

  if (mime === 'png') {
    const parsed = PNG.sync.read(buf);
    return {
      width: parsed.width,
      height: parsed.height,
      data: new Uint8ClampedArray(parsed.data),
    };
  }

  if (mime === 'jpeg' || mime === 'jpg') {
    const parsed = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
    return {
      width: parsed.width,
      height: parsed.height,
      data: new Uint8ClampedArray(parsed.data),
    };
  }

  throw new Error(`OpenCV WASM รองรับ PNG และ JPEG (ได้รับ image/${mime})`);
}

function clampRoiBounds(
  w: number,
  h: number,
  roi: ModuleConfig['roi']
): { x: number; y: number; width: number; height: number } {
  const rx = Math.max(0, Math.min(0.95, roi?.x ?? 0));
  const ry = Math.max(0, Math.min(0.95, roi?.y ?? 0));
  const rw = Math.max(0.05, Math.min(1 - rx, roi?.width ?? 1));
  const rh = Math.max(0.05, Math.min(1 - ry, roi?.height ?? 1));

  const x1 = Math.max(0, Math.min(w - 16, Math.round(rx * w)));
  const y1 = Math.max(0, Math.min(h - 16, Math.round(ry * h)));
  const x2 = Math.max(x1 + 16, Math.min(w, Math.round((rx + rw) * w)));
  const y2 = Math.max(y1 + 16, Math.min(h, Math.round((ry + rh) * h)));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

function toNormBbox(
  lx: number,
  ly: number,
  lw: number,
  lh: number,
  roiBox: { x: number; y: number },
  fullW: number,
  fullH: number
): [number, number, number, number] {
  const nx = Math.max(0, Math.min(1, (roiBox.x + lx) / Math.max(1, fullW)));
  const ny = Math.max(0, Math.min(1, (roiBox.y + ly) / Math.max(1, fullH)));
  const nw = Math.max(0.01, Math.min(1 - nx, lw / Math.max(1, fullW)));
  const nh = Math.max(0.01, Math.min(1 - ny, lh / Math.max(1, fullH)));
  return [
    Number(nx.toFixed(4)),
    Number(ny.toFixed(4)),
    Number(nw.toFixed(4)),
    Number(nh.toFixed(4)),
  ];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runFinDamageWasm(cv: any, rgbaMat: any, cfg: ModuleConfig): OpenCVWasmOutput {
  const fullW = rgbaMat.cols;
  const fullH = rgbaMat.rows;
  const roiBox = clampRoiBounds(fullW, fullH, cfg.roi);
  const rect = new cv.Rect(roiBox.x, roiBox.y, roiBox.width, roiBox.height);

  const roiMat = rgbaMat.roi(rect);
  const gray = new cv.Mat();
  const blur = new cv.Mat();
  const gx = new cv.Mat();
  const gy = new cv.Mat();
  const absGx = new cv.Mat();
  const absGy = new cv.Mat();
  const edges = new cv.Mat();

  try {
    cv.cvtColor(roiMat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    cv.Sobel(blur, gx, cv.CV_16S, 1, 0, 3);
    cv.Sobel(blur, gy, cv.CV_16S, 0, 1, 3);
    cv.convertScaleAbs(gx, absGx);
    cv.convertScaleAbs(gy, absGy);
    cv.Canny(blur, edges, 50, 150);

    const rh = roiMat.rows;
    const rw = roiMat.cols;
    const totalNonZero = cv.countNonZero(edges);
    const totalEdgeDensity = totalNonZero / Math.max(1, rh * rw);

    if (totalEdgeDensity < 0.008) {
      return {
        status: 'REVIEW',
        defectClassification: ['LowFeatureContrast'],
        detections: [],
        confidence: 0.55,
        errorDetails: `OpenCV WASM Fin Analysis: Edge density ต่ำ (${(totalEdgeDensity * 100).toFixed(2)}%) กรุณาปรับแสงหรือโฟกัส`,
      };
    }

    const gridRows = 4;
    const gridCols = 4;
    const tileH = Math.max(8, Math.floor(rh / gridRows));
    const tileW = Math.max(8, Math.floor(rw / gridCols));

    const tiles: Array<{
      r: number;
      c: number;
      x: number;
      y: number;
      w: number;
      h: number;
      edgeDensity: number;
      horizRatio: number;
    }> = [];

    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const x1 = c * tileW;
        const y1 = r * tileH;
        const w = c === gridCols - 1 ? rw - x1 : tileW;
        const h = r === gridRows - 1 ? rh - y1 : tileH;
        const subRect = new cv.Rect(x1, y1, w, h);

        const subEdges = edges.roi(subRect);
        const subGx = absGx.roi(subRect);
        const subGy = absGy.roi(subRect);
        try {
          const edgeDensity = cv.countNonZero(subEdges) / Math.max(1, w * h);
          const meanGx = cv.mean(subGx)[0];
          const meanGy = cv.mean(subGy)[0];
          const horizRatio = meanGy / Math.max(1e-5, meanGx + meanGy);
          tiles.push({ r, c, x: x1, y: y1, w, h, edgeDensity, horizRatio });
        } finally {
          subEdges.delete();
          subGx.delete();
          subGy.delete();
        }
      }
    }

    const medEdges = median(tiles.map((t) => t.edgeDensity));
    const medHoriz = median(tiles.map((t) => t.horizRatio));
    const { bentThreshold, crushedThreshold, missingFinAllowed } = cfg.finStandards;

    const detections: DetectionBox[] = [];
    const defectTypes: string[] = [];
    const scores: number[] = [];

    tiles.forEach((t, idx) => {
      const orientDelta = Math.abs(t.horizRatio - medHoriz);
      const densityRatio = t.edgeDensity / Math.max(1e-5, medEdges);

      const isMissing = !missingFinAllowed && medEdges > 0.025 && densityRatio < 0.3;
      const isCrushed = densityRatio > 1.35 + (1 - crushedThreshold);
      const isBent = orientDelta > 0.14 + (1 - bentThreshold) * 0.28;

      if (isMissing || isCrushed || isBent) {
        let label = 'BentFin';
        let score = Math.min(0.96, 0.72 + Math.min(0.24, orientDelta * 0.9));
        if (isMissing) {
          label = 'MissingFin';
          score = Math.min(0.95, 0.72 + (1 - densityRatio) * 0.22);
        } else if (isCrushed) {
          label = 'CrushedFin';
          score = Math.min(0.96, 0.74 + Math.min(0.22, (densityRatio - 1.3) * 0.25));
        }

        if (!defectTypes.includes(label)) defectTypes.push(label);
        scores.push(score);
        detections.push({
          id: `FIN-${String(idx + 1).padStart(2, '0')}`,
          label,
          confidence: Number(score.toFixed(3)),
          bbox: toNormBbox(t.x, t.y, t.w, t.h, roiBox, fullW, fullH),
          severity: score >= 0.85 ? 'high' : 'medium',
        });
      }
    });

    if (detections.length > 0) {
      const avgConf = scores.reduce((a, b) => a + b, 0) / scores.length;
      return {
        status: 'NG',
        defectClassification: defectTypes,
        detections,
        confidence: Number(avgConf.toFixed(3)),
        errorDetails: `OpenCV WASM Fin Inspection: พบจุดผิดปกติ ${detections.length} โซน (Edge density=${(totalEdgeDensity * 100).toFixed(1)}%)`,
      };
    }

    const horizMean = tiles.reduce((a, b) => a + b.horizRatio, 0) / tiles.length;
    const horizStd = Math.sqrt(
      tiles.reduce((acc, t) => acc + (t.horizRatio - horizMean) ** 2, 0) / tiles.length
    );
    const okConf = Math.max(0.78, Math.min(0.96, 0.95 - horizStd * 0.8));

    return {
      status: 'OK',
      defectClassification: ['None'],
      detections: [],
      confidence: Number(okConf.toFixed(3)),
      errorDetails: `OpenCV WASM Fin Inspection: แนวครีบสม่ำเสมอ (${(totalEdgeDensity * 100).toFixed(1)}% edge density, std=${horizStd.toFixed(3)})`,
    };
  } finally {
    roiMat.delete();
    gray.delete();
    blur.delete();
    gx.delete();
    gy.delete();
    absGx.delete();
    absGy.delete();
    edges.delete();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runTubePositionWasm(cv: any, rgbaMat: any, cfg: ModuleConfig): OpenCVWasmOutput {
  const fullW = rgbaMat.cols;
  const fullH = rgbaMat.rows;
  const roiBox = clampRoiBounds(fullW, fullH, cfg.roi);
  const rect = new cv.Rect(roiBox.x, roiBox.y, roiBox.width, roiBox.height);

  const roiMat = rgbaMat.roi(rect);
  const gray = new cv.Mat();
  const blur = new cv.Mat();
  const circles = new cv.Mat();
  const thresh = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();

  try {
    cv.cvtColor(roiMat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 1.2);

    const rh = roiMat.rows;
    const rw = roiMat.cols;
    const expectedCount = Math.max(1, cfg.referenceTubes.length);
    const minDim = Math.min(rw, rh);
    const approxSpacing = Math.max(14, Math.floor(minDim / Math.max(2, Math.sqrt(expectedCount) * 1.4)));
    const minR = Math.max(4, Math.floor(approxSpacing * 0.12));
    const maxR = Math.max(minR + 6, Math.floor(minDim * 0.24));

    const found: Array<{ cx: number; cy: number; r: number; conf: number }> = [];

    cv.HoughCircles(
      blur,
      circles,
      cv.HOUGH_GRADIENT,
      1.2,
      Math.max(12, Math.floor(minR * 1.8)),
      90,
      26,
      minR,
      maxR
    );

    for (let i = 0; i < circles.cols; i++) {
      const cx = circles.data32F[i * 3];
      const cy = circles.data32F[i * 3 + 1];
      const r = circles.data32F[i * 3 + 2];
      if (cx >= 0 && cx < rw && cy >= 0 && cy < rh) {
        found.push({ cx, cy, r, conf: 0.89 });
      }
    }

    if (found.length < Math.max(1, Math.floor(expectedCount / 2))) {
      cv.threshold(blur, thresh, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
      cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      const minArea = Math.PI * minR * minR * 0.65;
      const maxArea = Math.PI * maxR * maxR * 1.4;

      for (let i = 0; i < contours.size(); i++) {
        const cnt = contours.get(i);
        try {
          const area = cv.contourArea(cnt);
          if (area < minArea || area > maxArea) continue;
          const perim = cv.arcLength(cnt, true);
          if (perim <= 1e-5) continue;
          const circ = (4 * Math.PI * area) / (perim * perim);
          if (circ < 0.58) continue;
          const circle = cv.minEnclosingCircle(cnt);
          const cx = circle.center.x;
          const cy = circle.center.y;
          const radius = circle.radius;
          if (!found.some((f) => Math.hypot(cx - f.cx, cy - f.cy) < Math.max(10, radius * 0.9))) {
            found.push({
              cx,
              cy,
              r: radius,
              conf: Math.min(0.92, 0.65 + circ * 0.25),
            });
          }
        } finally {
          cnt.delete();
        }
      }
    }

    found.sort((a, b) => {
      const rowA = Math.round(a.cy / Math.max(12, minR * 2));
      const rowB = Math.round(b.cy / Math.max(12, minR * 2));
      return rowA !== rowB ? rowA - rowB : a.cx - b.cx;
    });

    const centers: Array<{ id: string; x: number; y: number }> = [];
    const detections: DetectionBox[] = [];

    found.slice(0, 120).forEach((item, idx) => {
      const tid = `TUBE-${String(idx + 1).padStart(2, '0')}`;
      const normX = Number(Math.max(0, Math.min(1, (roiBox.x + item.cx) / Math.max(1, fullW))).toFixed(4));
      const normY = Number(Math.max(0, Math.min(1, (roiBox.y + item.cy) / Math.max(1, fullH))).toFixed(4));
      centers.push({ id: tid, x: normX, y: normY });
      detections.push({
        id: tid,
        label: 'TubeCenter',
        confidence: Number(item.conf.toFixed(3)),
        bbox: toNormBbox(
          Math.round(item.cx - item.r),
          Math.round(item.cy - item.r),
          Math.round(item.r * 2),
          Math.round(item.r * 2),
          roiBox,
          fullW,
          fullH
        ),
      });
    });

    const avgConf =
      found.length > 0
        ? Number((found.reduce((s, f) => s + f.conf, 0) / found.length).toFixed(3))
        : null;

    return {
      status: centers.length > 0 ? 'OK' : 'REVIEW',
      defectClassification: centers.length > 0 ? ['None'] : ['NoTubesDetected'],
      detections,
      detectedTubeCenters: centers,
      confidence: avgConf,
      errorDetails: `OpenCV WASM Tube Detection: พบจุดศูนย์กลางท่อ ${centers.length} จุดใน ROI`,
    };
  } finally {
    roiMat.delete();
    gray.delete();
    blur.delete();
    circles.delete();
    thresh.delete();
    contours.delete();
    hierarchy.delete();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runReturnBendWasm(cv: any, liveRgbaMat: any, partNumber: string, cfg: ModuleConfig): OpenCVWasmOutput {
  const refUrl = cfg.referenceImagesByPart?.[partNumber] || cfg.referenceImageDataUrl;
  if (!refUrl) {
    return {
      status: 'REVIEW',
      defectClassification: ['MasterReferenceMissing'],
      detections: [],
      confidence: null,
      errorDetails: `ไม่มีภาพ Master Reference สำหรับรุ่น ${partNumber}`,
    };
  }

  const refDecoded = decodeDataUrlToRgba(refUrl);
  const refRgbaMat = cv.matFromImageData({
    data: refDecoded.data,
    width: refDecoded.width,
    height: refDecoded.height,
  });

  const fullW = liveRgbaMat.cols;
  const fullH = liveRgbaMat.rows;
  const liveRoiBox = clampRoiBounds(fullW, fullH, cfg.roi);
  const refRoiBox = clampRoiBounds(refRgbaMat.cols, refRgbaMat.rows, cfg.roi);

  const liveRoi = liveRgbaMat.roi(new cv.Rect(liveRoiBox.x, liveRoiBox.y, liveRoiBox.width, liveRoiBox.height));
  const refRoi = refRgbaMat.roi(new cv.Rect(refRoiBox.x, refRoiBox.y, refRoiBox.width, refRoiBox.height));
  const refResized = new cv.Mat();
  const liveGray = new cv.Mat();
  const refGray = new cv.Mat();
  const liveBlur = new cv.Mat();
  const refBlur = new cv.Mat();
  const liveNorm = new cv.Mat();
  const refNorm = new cv.Mat();
  const diff = new cv.Mat();
  const diffBin = new cv.Mat();
  const kernel = cv.Mat.ones(5, 5, cv.CV_8U);
  const cleaned = new cv.Mat();
  const dilated = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();

  try {
    const rw = liveRoi.cols;
    const rh = liveRoi.rows;
    cv.resize(refRoi, refResized, new cv.Size(rw, rh), 0, 0, cv.INTER_AREA);

    cv.cvtColor(liveRoi, liveGray, cv.COLOR_RGBA2GRAY);
    cv.cvtColor(refResized, refGray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(liveGray, liveBlur, new cv.Size(5, 5), 0);
    cv.GaussianBlur(refGray, refBlur, new cv.Size(5, 5), 0);
    cv.normalize(liveBlur, liveNorm, 0, 255, cv.NORM_MINMAX);
    cv.normalize(refBlur, refNorm, 0, 255, cv.NORM_MINMAX);

    cv.absdiff(refNorm, liveNorm, diff);
    cv.threshold(diff, diffBin, 42, 255, cv.THRESH_BINARY);
    cv.morphologyEx(diffBin, cleaned, cv.MORPH_OPEN, kernel);
    cv.dilate(cleaned, dilated, kernel);
    cv.findContours(dilated, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    const roiArea = rw * rh;
    const minBlobArea = Math.max(36, roiArea * 0.004);
    const maxOffsetPx = Math.max(3, cfg.returnBendStandards?.maxOffsetPx ?? 18);

    const detections: DetectionBox[] = [];
    let totalDiffArea = 0;

    for (let i = 0; i < contours.size(); i++) {
      const cnt = contours.get(i);
      try {
        const area = cv.contourArea(cnt);
        if (area < minBlobArea) continue;
        const rect = cv.boundingRect(cnt);
        if (rect.width < maxOffsetPx * 0.4 && rect.height < maxOffsetPx * 0.4 && area < roiArea * 0.01) {
          continue;
        }
        totalDiffArea += area;
        const conf = Math.min(0.96, 0.72 + Math.min(0.24, (area / Math.max(1, roiArea)) * 4));
        detections.push({
          id: `RB-${String(detections.length + 1).padStart(2, '0')}`,
          label: 'ReturnBendDeviation',
          confidence: Number(conf.toFixed(3)),
          bbox: toNormBbox(rect.x, rect.y, rect.width, rect.height, liveRoiBox, fullW, fullH),
          severity: area > roiArea * 0.03 ? 'high' : 'medium',
        });
      } finally {
        cnt.delete();
      }
    }

    const diffRatio = totalDiffArea / Math.max(1, roiArea);
    if (detections.length > 0 && diffRatio > 0.012) {
      return {
        status: 'NG',
        defectClassification: ['IncorrectInsertionOrMissingBend'],
        detections,
        confidence: Number(Math.min(0.96, 0.76 + diffRatio * 1.5).toFixed(3)),
        errorDetails: `OpenCV WASM Master Diff: พบความต่างจากต้นแบบ ${detections.length} จุด (${(diffRatio * 100).toFixed(1)}% ของ ROI)`,
      };
    }

    return {
      status: 'OK',
      defectClassification: ['None'],
      detections: [],
      confidence: Number(Math.max(0.8, Math.min(0.97, 0.96 - diffRatio * 2.5)).toFixed(3)),
      errorDetails: `OpenCV WASM Master Diff: ตำแหน่ง Return Bend สอดคล้องกับภาพต้นแบบ (diff=${(diffRatio * 100).toFixed(2)}%)`,
    };
  } finally {
    refRgbaMat.delete();
    liveRoi.delete();
    refRoi.delete();
    refResized.delete();
    liveGray.delete();
    refGray.delete();
    liveBlur.delete();
    refBlur.delete();
    liveNorm.delete();
    refNorm.delete();
    diff.delete();
    diffBin.delete();
    kernel.delete();
    cleaned.delete();
    dilated.delete();
    contours.delete();
    hierarchy.delete();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runTubeEndDentWasm(cv: any, rgbaMat: any, cfg: ModuleConfig): OpenCVWasmOutput {
  const fullW = rgbaMat.cols;
  const fullH = rgbaMat.rows;
  const roiBox = clampRoiBounds(fullW, fullH, cfg.roi);
  const roiMat = rgbaMat.roi(new cv.Rect(roiBox.x, roiBox.y, roiBox.width, roiBox.height));

  const gray = new cv.Mat();
  const blur = new cv.Mat();
  const binInv = new cv.Mat();
  const edges = new cv.Mat();
  const edgesClosed = new cv.Mat();
  const kernel = cv.Mat.ones(5, 5, cv.CV_8U);
  const cntsBin = new cv.MatVector();
  const cntsEdge = new cv.MatVector();
  const hier1 = new cv.Mat();
  const hier2 = new cv.Mat();

  try {
    const { minCircularity, maxEccentricity, maxDentRatio, edgeSensitivity } = cfg.tubeEndStandards;
    const edgeSens = Math.max(15, Math.min(150, Math.round(edgeSensitivity || 45)));

    cv.cvtColor(roiMat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    cv.threshold(blur, binInv, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
    cv.Canny(blur, edges, edgeSens, Math.min(255, edgeSens * 2));
    cv.morphologyEx(edges, edgesClosed, cv.MORPH_CLOSE, kernel);

    cv.findContours(binInv, cntsBin, hier1, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    cv.findContours(edgesClosed, cntsEdge, hier2, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    const roiArea = roiMat.rows * roiMat.cols;

    let bestMetrics: {
      area: number;
      perim: number;
      circularity: number;
      eccentricity: number;
      dentRatio: number;
      bx: number;
      by: number;
      bw: number;
      bh: number;
    } | null = null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const evaluateVector = (vec: any) => {
      for (let i = 0; i < vec.size(); i++) {
        const cnt = vec.get(i);
        const hull = new cv.Mat();
        try {
          const area = cv.contourArea(cnt);
          if (area < roiArea * 0.015 || area > roiArea * 0.92) continue;
          const perim = cv.arcLength(cnt, true);
          if (perim <= 1e-5) continue;
          const circularity = Math.min(1, (4 * Math.PI * area) / (perim * perim));
          const rect = cv.boundingRect(cnt);
          const eccentricity = Math.abs(rect.width - rect.height) / Math.max(1, Math.max(rect.width, rect.height));
          cv.convexHull(cnt, hull);
          const hullArea = cv.contourArea(hull);
          const dentRatio = Math.max(0, (hullArea - area) / Math.max(1, hullArea));

          if (!bestMetrics || area > bestMetrics.area) {
            bestMetrics = {
              area,
              perim,
              circularity,
              eccentricity,
              dentRatio,
              bx: rect.x,
              by: rect.y,
              bw: rect.width,
              bh: rect.height,
            };
          }
        } finally {
          hull.delete();
          cnt.delete();
        }
      }
    };

    evaluateVector(cntsBin);
    evaluateVector(cntsEdge);

    if (!bestMetrics) {
      return {
        status: 'REVIEW',
        defectClassification: ['TubeContourNotDetected'],
        detections: [],
        confidence: 0.5,
        errorDetails: 'OpenCV WASM Tube End: ไม่พบขอบปลายท่อที่ชัดเจนใน ROI กรุณาปรับกรอบหรือความคมชัด',
      };
    }

    const m = bestMetrics as {
      circularity: number;
      eccentricity: number;
      dentRatio: number;
      bx: number;
      by: number;
      bw: number;
      bh: number;
    };

    const defects: string[] = [];
    if (m.dentRatio > maxDentRatio) defects.push('DentedTubeEnd');
    if (m.circularity < minCircularity) defects.push('CircularityFail');
    if (m.eccentricity > maxEccentricity) defects.push('CrushedTubeOpening');

    const bbox = toNormBbox(m.bx, m.by, m.bw, m.bh, roiBox, fullW, fullH);
    const metricsMsg = `Circularity=${m.circularity.toFixed(3)} (min ${minCircularity.toFixed(2)}), Eccentricity=${m.eccentricity.toFixed(3)} (max ${maxEccentricity.toFixed(2)}), DentRatio=${m.dentRatio.toFixed(3)} (max ${maxDentRatio.toFixed(2)})`;

    if (defects.length > 0) {
      const marginFail = Math.max(
        Math.max(0, (minCircularity - m.circularity) * 2),
        Math.max(0, (m.dentRatio - maxDentRatio) * 3),
        Math.max(0, (m.eccentricity - maxEccentricity) * 2)
      );
      const conf = Number(Math.min(0.97, 0.78 + Math.min(0.19, marginFail)).toFixed(3));
      return {
        status: 'NG',
        defectClassification: defects,
        detections: [
          {
            id: 'DENT-01',
            label: defects[0],
            confidence: conf,
            bbox,
            severity: marginFail > 0.15 ? 'high' : 'medium',
          },
        ],
        confidence: conf,
        errorDetails: `OpenCV WASM Tube End NG: ${metricsMsg}`,
      };
    }

    const conf = Number(Math.max(0.8, Math.min(0.97, 0.8 + (m.circularity - minCircularity) * 0.9)).toFixed(3));
    return {
      status: 'OK',
      defectClassification: ['None'],
      detections: [
        {
          id: 'TUBE-OK-01',
          label: 'TubeEndOK',
          confidence: conf,
          bbox,
          severity: 'low',
        },
      ],
      confidence: conf,
      errorDetails: `OpenCV WASM Tube End OK: ${metricsMsg}`,
    };
  } finally {
    roiMat.delete();
    gray.delete();
    blur.delete();
    binInv.delete();
    edges.delete();
    edgesClosed.delete();
    kernel.delete();
    cntsBin.delete();
    cntsEdge.delete();
    hier1.delete();
    hier2.delete();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runPalletCountingWasm(cv: any, rgbaMat: any, cfg: ModuleConfig): OpenCVWasmOutput {
  const fullW = rgbaMat.cols;
  const fullH = rgbaMat.rows;
  const roiBox = clampRoiBounds(fullW, fullH, cfg.roi);
  const roiMat = rgbaMat.roi(new cv.Rect(roiBox.x, roiBox.y, roiBox.width, roiBox.height));

  const gray = new cv.Mat();
  const blur = new cv.Mat();
  const thInv = new cv.Mat();
  const thNorm = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);

  try {
    const rows = Math.max(1, cfg.palletLayout.rows || 4);
    const cols = Math.max(1, cfg.palletLayout.cols || 6);
    const slots = rows * cols;

    cv.cvtColor(roiMat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    cv.threshold(blur, thInv, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
    cv.threshold(blur, thNorm, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);

    const rw = roiMat.cols;
    const rh = roiMat.rows;
    const roiArea = rw * rh;
    const expectedSlotArea = roiArea / Math.max(1, slots);
    const minObjArea = Math.max(25, expectedSlotArea * 0.08);
    const maxObjArea = expectedSlotArea * 1.85;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const extractValid = (mask: any) => {
      const opened = new cv.Mat();
      const contours = new cv.MatVector();
      const hierarchy = new cv.Mat();
      const boxes: Array<{ x: number; y: number; w: number; h: number; area: number }> = [];
      try {
        cv.morphologyEx(mask, opened, cv.MORPH_OPEN, kernel);
        cv.findContours(opened, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
        for (let i = 0; i < contours.size(); i++) {
          const cnt = contours.get(i);
          try {
            const area = cv.contourArea(cnt);
            if (area >= minObjArea && area <= maxObjArea) {
              const r = cv.boundingRect(cnt);
              if (r.width < rw * 0.92 && r.height < rh * 0.92) {
                boxes.push({ x: r.x, y: r.y, w: r.w, h: r.h, area });
              }
            }
          } finally {
            cnt.delete();
          }
        }
        return boxes;
      } finally {
        opened.delete();
        contours.delete();
        hierarchy.delete();
      }
    };

    const invBoxes = extractValid(thInv);
    const normBoxes = extractValid(thNorm);
    const chosen = invBoxes.length >= normBoxes.length ? invBoxes : normBoxes;

    chosen.sort((a, b) => {
      const rowA = Math.round(a.y / Math.max(10, rh / rows));
      const rowB = Math.round(b.y / Math.max(10, rh / rows));
      return rowA !== rowB ? rowA - rowB : a.x - b.x;
    });

    const detections: DetectionBox[] = chosen.slice(0, 500).map((b, idx) => {
      const areaRatio = b.area / Math.max(1, expectedSlotArea);
      const conf = Number(
        Math.max(0.74, Math.min(0.96, 0.92 - Math.abs(0.45 - Math.min(0.9, areaRatio)) * 0.25)).toFixed(3)
      );
      return {
        id: `WP-${String(idx + 1).padStart(2, '0')}`,
        label: 'Workpiece',
        confidence: conf,
        bbox: toNormBbox(b.x, b.y, b.w, b.h, roiBox, fullW, fullH),
      };
    });

    const avgConf =
      detections.length > 0
        ? Number((detections.reduce((s, d) => s + (d.confidence ?? 0), 0) / detections.length).toFixed(3))
        : null;

    return {
      status: detections.length > 0 ? 'OK' : 'REVIEW',
      defectClassification: detections.length > 0 ? ['None'] : ['NoWorkpiecesDetected'],
      detections,
      confidence: avgConf,
      errorDetails: `OpenCV WASM Pallet Segmentation: ตรวจพบชิ้นงานอิสระ ${detections.length} ชิ้น (ผังเป้าหมาย ${rows}x${cols})`,
    };
  } finally {
    roiMat.delete();
    gray.delete();
    blur.delete();
    thInv.delete();
    thNorm.delete();
    kernel.delete();
  }
}

export async function runOpenCVWasmInspection(
  moduleSlug: ModuleSlug,
  imageDataUrl: string,
  partNumber: string,
  cfg: ModuleConfig
): Promise<OpenCVWasmOutput> {
  const cv = await getOpenCvWasm();
  const decoded = decodeDataUrlToRgba(imageDataUrl);
  const rgbaMat = cv.matFromImageData({
    data: decoded.data,
    width: decoded.width,
    height: decoded.height,
  });

  try {
    if (moduleSlug === 'fin-damage') return runFinDamageWasm(cv, rgbaMat, cfg);
    if (moduleSlug === 'tube-position') return runTubePositionWasm(cv, rgbaMat, cfg);
    if (moduleSlug === 'return-bend') return runReturnBendWasm(cv, rgbaMat, partNumber, cfg);
    if (moduleSlug === 'tube-end-dent') return runTubeEndDentWasm(cv, rgbaMat, cfg);
    return runPalletCountingWasm(cv, rgbaMat, cfg);
  } finally {
    rgbaMat.delete();
  }
}

export async function getOpenCVWasmInfo(): Promise<{ ready: boolean; version: string }> {
  try {
    const cv = await getOpenCvWasm();
    const buildInfo = typeof cv.getBuildInformation === 'function' ? String(cv.getBuildInformation()) : '';
    const verMatch = /General configuration for OpenCV\s+([^\s=]+)/i.exec(buildInfo);
    return {
      ready: Boolean(cv && cv.Mat),
      version: verMatch ? verMatch[1] : '4.x-WASM',
    };
  } catch {
    return { ready: false, version: 'UNAVAILABLE' };
  }
}
