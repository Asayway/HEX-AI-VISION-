import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Crosshair,
  RefreshCw,
  Square,
  Upload,
  Video,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { useCamera } from '../hooks/useCamera';
import type {
  DetectionBox,
  ReferenceTubePoint,
  RoiBox,
  TubeDeviationResult,
} from '../types/vision';

export type CanvasInteractionMode = 'roi' | 'add_tube_ref' | 'calibrate_line' | 'none';

interface CameraWorkspaceProps {
  camera: ReturnType<typeof useCamera>;
  roi: RoiBox | null;
  onChangeRoi: (roi: RoiBox | null) => void;
  detections?: DetectionBox[];
  interactionMode?: CanvasInteractionMode;
  referenceTubes?: ReferenceTubePoint[];
  onAddReferenceTube?: (pt: { x: number; y: number }) => void;
  tubeDeviations?: TubeDeviationResult[];
  calibrationPoints?: Array<{ x: number; y: number }>;
  onAddCalibrationPoint?: (pt: { x: number; y: number }) => void;
  showSobelEdgePreview?: boolean;
  edgeThreshold?: number;
  zoomLevel?: number;
  onChangeZoomLevel?: (z: number) => void;
  referenceOverlayImageUrl?: string | null;
  referenceOverlayOpacity?: number;
  palletGrid?: { rows: number; cols: number; missingLabels?: string[] };
  onSelectCameraDevice?: (deviceId: string) => void;
  testIdPrefix?: string;
}

export function CameraWorkspace({
  camera,
  roi,
  onChangeRoi,
  detections = [],
  interactionMode = 'roi',
  referenceTubes = [],
  onAddReferenceTube,
  tubeDeviations = [],
  calibrationPoints = [],
  onAddCalibrationPoint,
  showSobelEdgePreview = false,
  edgeThreshold = 45,
  zoomLevel = 1,
  onChangeZoomLevel,
  referenceOverlayImageUrl = null,
  referenceOverlayOpacity = 0,
  palletGrid,
  onSelectCameraDevice,
  testIdPrefix = 'workspace',
}: CameraWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [viewMode, setViewMode] = useState<'live' | 'captured'>(
    camera.capturedFrame ? 'captured' : 'live'
  );
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [draftRoi, setDraftRoi] = useState<RoiBox | null>(null);

  useEffect(() => {
    if (camera.capturedFrame) {
      setViewMode('captured');
    }
  }, [camera.capturedFrame]);

  useEffect(() => {
    if (camera.status === 'streaming' && !camera.capturedFrame) {
      setViewMode('live');
    }
  }, [camera.status, camera.capturedFrame]);

  // Render Sobel Edge Detection preview on deterministic pixel buffer when enabled
  useEffect(() => {
    const canvas = edgeCanvasRef.current;
    if (!canvas || !showSobelEdgePreview || !camera.capturedFrame || viewMode !== 'captured') {
      return;
    }
    const img = new Image();
    img.onload = () => {
      const maxW = 480;
      const scale = Math.min(1, maxW / img.naturalWidth);
      const w = Math.max(32, Math.floor(img.naturalWidth * scale));
      const h = Math.max(32, Math.floor(img.naturalHeight * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const src = ctx.getImageData(0, 0, w, h);
      const out = ctx.createImageData(w, h);
      const s = src.data;
      const d = out.data;

      const lum = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        return 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2];
      };

      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const gx =
            -lum(x - 1, y - 1) +
            lum(x + 1, y - 1) -
            2 * lum(x - 1, y) +
            2 * lum(x + 1, y) -
            lum(x - 1, y + 1) +
            lum(x + 1, y + 1);
          const gy =
            -lum(x - 1, y - 1) -
            2 * lum(x, y - 1) -
            lum(x + 1, y - 1) +
            lum(x - 1, y + 1) +
            2 * lum(x, y + 1) +
            lum(x + 1, y + 1);
          const mag = Math.min(255, Math.hypot(gx, gy));
          const idx = (y * w + x) * 4;
          if (mag >= edgeThreshold) {
            d[idx] = 56;
            d[idx + 1] = 189;
            d[idx + 2] = 248;
            d[idx + 3] = 230;
          } else {
            d[idx] = 0;
            d[idx + 1] = 0;
            d[idx + 2] = 0;
            d[idx + 3] = 90;
          }
        }
      }
      ctx.putImageData(out, 0, 0);
    };
    img.src = camera.capturedFrame.dataUrl;
  }, [showSobelEdgePreview, edgeThreshold, camera.capturedFrame, viewMode]);

  // Draw overlays (ROI, detections, reference tubes, deviations, calibration line, pallet grid)
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(100, Math.round(rect.width));
    const h = Math.max(100, Math.round(rect.height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    // Pallet grid overlay
    if (palletGrid && palletGrid.rows > 0 && palletGrid.cols > 0) {
      const missingSet = new Set(palletGrid.missingLabels || []);
      ctx.save();
      for (let r = 0; r < palletGrid.rows; r++) {
        for (let c = 0; c < palletGrid.cols; c++) {
          const sx = (c / palletGrid.cols) * w;
          const sy = (r / palletGrid.rows) * h;
          const sw = w / palletGrid.cols;
          const sh = h / palletGrid.rows;
          const label = `R${r + 1}-C${c + 1}`;
          const isMissing = missingSet.has(label);
          ctx.strokeStyle = isMissing ? 'rgba(220, 38, 38, 0.85)' : 'rgba(59, 130, 246, 0.35)';
          ctx.lineWidth = isMissing ? 2 : 1;
          ctx.strokeRect(sx + 2, sy + 2, sw - 4, sh - 4);
          ctx.fillStyle = isMissing ? 'rgba(220, 38, 38, 0.9)' : 'rgba(148, 163, 184, 0.85)';
          ctx.font = '11px monospace';
          ctx.fillText(isMissing ? `${label} MISSING` : label, sx + 6, sy + 15);
        }
      }
      ctx.restore();
    }

    // Active ROI or draft ROI
    const activeRoi = draftRoi || roi;
    if (activeRoi) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(
        activeRoi.x * w,
        activeRoi.y * h,
        activeRoi.width * w,
        activeRoi.height * h
      );
      ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.fillRect(
        activeRoi.x * w,
        activeRoi.y * h,
        activeRoi.width * w,
        activeRoi.height * h
      );
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(activeRoi.x * w, Math.max(0, activeRoi.y * h - 18), 54, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('ROI', activeRoi.x * w + 6, Math.max(12, activeRoi.y * h - 5));
      ctx.restore();
    }

    // Reference tubes
    for (const ref of referenceTubes) {
      const rx = ref.x * w;
      const ry = ref.y * h;
      ctx.save();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rx, ry, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#2563eb';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(ref.id, rx + 12, ry + 3);
      ctx.restore();
    }

    // Tube deviation vectors
    for (const dev of tubeDeviations) {
      const rx = dev.refX * w;
      const ry = dev.refY * h;
      if (dev.missing || dev.actualX === null || dev.actualY === null) {
        ctx.save();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rx - 8, ry - 8);
        ctx.lineTo(rx + 8, ry + 8);
        ctx.moveTo(rx + 8, ry - 8);
        ctx.lineTo(rx - 8, ry + 8);
        ctx.stroke();
        ctx.restore();
      } else {
        const ax = dev.actualX * w;
        const ay = dev.actualY * h;
        ctx.save();
        ctx.strokeStyle = dev.outOfTolerance ? '#dc2626' : '#16a34a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(ax, ay);
        ctx.stroke();
        ctx.fillStyle = dev.outOfTolerance ? '#dc2626' : '#16a34a';
        ctx.beginPath();
        ctx.arc(ax, ay, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Calibration line
    if (calibrationPoints.length > 0) {
      ctx.save();
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      calibrationPoints.forEach((p, idx) => {
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = 'bold 11px monospace';
        ctx.fillText(`C${idx + 1}`, p.x * w + 8, p.y * h - 6);
      });
      if (calibrationPoints.length === 2) {
        ctx.beginPath();
        ctx.moveTo(calibrationPoints[0].x * w, calibrationPoints[0].y * h);
        ctx.lineTo(calibrationPoints[1].x * w, calibrationPoints[1].y * h);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Detections (bounding boxes & IDs)
    for (const det of detections) {
      const [bx, by, bw, bh] = det.bbox;
      const x = bx * w;
      const y = by * h;
      const boxW = bw * w;
      const boxH = bh * h;
      const color =
        det.ambiguousOverlap || det.severity === 'medium'
          ? '#d97706'
          : det.severity === 'high'
          ? '#dc2626'
          : '#16a34a';
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, boxW, boxH);
      const label = `${det.id} ${det.label}${
        det.confidence !== null ? ` ${(det.confidence * 100).toFixed(0)}%` : ''
      }`;
      ctx.font = 'bold 11px monospace';
      const textW = ctx.measureText(label).width + 10;
      ctx.fillStyle = color;
      ctx.fillRect(x, Math.max(0, y - 18), textW, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, x + 5, Math.max(13, y - 5));
      ctx.restore();
    }
  }, [
    roi,
    draftRoi,
    detections,
    referenceTubes,
    tubeDeviations,
    calibrationPoints,
    palletGrid,
  ]);

  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedCoords(e);
    if (interactionMode === 'add_tube_ref' && onAddReferenceTube) {
      onAddReferenceTube(pt);
      return;
    }
    if (interactionMode === 'calibrate_line' && onAddCalibrationPoint) {
      onAddCalibrationPoint(pt);
      return;
    }
    if (interactionMode === 'roi') {
      setDragStart(pt);
      setDraftRoi({ x: pt.x, y: pt.y, width: 0, height: 0 });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStart || interactionMode !== 'roi') return;
    const pt = getNormalizedCoords(e);
    setDraftRoi({
      x: Math.min(dragStart.x, pt.x),
      y: Math.min(dragStart.y, pt.y),
      width: Math.abs(pt.x - dragStart.x),
      height: Math.abs(pt.y - dragStart.y),
    });
  };

  const handlePointerUp = () => {
    if (dragStart && draftRoi) {
      if (draftRoi.width >= 0.03 && draftRoi.height >= 0.03) {
        onChangeRoi({
          x: Number(draftRoi.x.toFixed(3)),
          y: Number(draftRoi.y.toFixed(3)),
          width: Number(draftRoi.width.toFixed(3)),
          height: Number(draftRoi.height.toFixed(3)),
        });
      }
      setDragStart(null);
      setDraftRoi(null);
    }
  };

  const cameraStatusText: Record<string, string> = {
    idle: 'พร้อมใช้งาน (รอเปิดกล้อง)',
    requesting: 'กำลังขอสิทธิ์เชื่อมต่อกล้อง...',
    streaming: 'กำลังถ่ายทอดสด (Live Streaming)',
    permission_denied: 'ถูกปฏิเสธสิทธิ์กล้อง',
    disconnected: 'กล้องตัดการเชื่อมต่อ',
    unavailable: 'ไม่พบกล้องหรือถูกใช้งานอยู่',
    unsupported: 'เบราว์เซอร์ไม่รองรับกล้อง',
    error: 'เกิดข้อผิดพลาดของกล้อง',
  };

  const activeResolution =
    viewMode === 'captured' && camera.capturedFrame
      ? `${camera.capturedFrame.width} × ${camera.capturedFrame.height} px`
      : camera.streamResolution
      ? `${camera.streamResolution.width} × ${camera.streamResolution.height} px`
      : 'ยังไม่มีภาพ';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 space-y-2.5 sm:space-y-3">
      {/* Camera Toolbar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto flex-1 min-w-0">
          {/* Device Selector + Refresh Row */}
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <select
              aria-label="เลือกกล้อง"
              value={camera.selectedDeviceId}
              onChange={(e) => {
                camera.setSelectedDeviceId(e.target.value);
                onSelectCameraDevice?.(e.target.value);
              }}
              className="flex-1 sm:flex-initial min-w-0 min-h-[42px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 sm:max-w-[240px]"
            >
              {camera.devices.length === 0 ? (
                <option value="">ไม่พบกล้อง USB (กดรีเฟรชเพื่อขอสิทธิ์)</option>
              ) : (
                camera.devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              onClick={() => camera.requestPermissionAndRefresh()}
              className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="sm:hidden">รีเฟรช</span>
              <span className="hidden sm:inline">ขอสิทธิ์ / รีเฟรชกล้อง</span>
            </button>
          </div>

          {/* Primary Camera Actions: 3-column grid on mobile, inline flex on tablet/desktop */}
          <div className="grid grid-cols-3 gap-1.5 w-full sm:w-auto sm:flex sm:items-center sm:gap-2">
            {camera.status !== 'streaming' ? (
              <button
                type="button"
                onClick={() => {
                  setViewMode('live');
                  camera.startCamera();
                }}
                className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                <Video className="w-3.5 h-3.5 shrink-0" />
                <span>
                  เปิดกล้อง<span className="hidden sm:inline"> (Start Camera)</span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => camera.stopCamera()}
                className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 shrink-0" />
                <span>
                  หยุดกล้อง<span className="hidden sm:inline"> (Stop Camera)</span>
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={camera.status !== 'streaming'}
              onClick={() => {
                const snap = camera.captureSnapshot(roi);
                if (snap) setViewMode('captured');
              }}
              className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>
                จับภาพ<span className="hidden sm:inline"> (Capture)</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>
                อัปโหลด<span className="hidden sm:inline">ภาพ (Upload)</span>
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              data-testid={`${testIdPrefix}-upload-input`}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) camera.loadImageFile(f, roi);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {onChangeZoomLevel && (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              aria-label="ลดการซูม"
              onClick={() => onChangeZoomLevel(Math.max(1, Number((zoomLevel - 0.5).toFixed(1))))}
              className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {zoomLevel.toFixed(1)}x
            </span>
            <button
              type="button"
              aria-label="ซูมเข้า"
              onClick={() => onChangeZoomLevel(Math.min(4, Number((zoomLevel + 0.5).toFixed(1))))}
              className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Camera Metadata Line (Zero-Pill clean text) */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>สถานะ: {cameraStatusText[camera.status]}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{activeResolution}</span>
          {camera.capturedFrame && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {camera.capturedFrame.source === 'webcam' ? 'Webcam' : 'Uploaded'}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {camera.capturedFrame && (
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-md">
              <button
                type="button"
                onClick={() => setViewMode('live')}
                className={`px-2 py-1 text-[11px] font-medium rounded ${
                  viewMode === 'live'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ภาพสด (Live)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('captured')}
                className={`px-2 py-1 text-[11px] font-medium rounded ${
                  viewMode === 'captured'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ภาพที่จับ/อัปโหลด
              </button>
            </div>
          )}
        </div>
      </div>

      {camera.errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300 text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>{camera.errorMessage}</div>
        </div>
      )}

      {/* Main Viewport Canvas */}
      <div className="relative w-full min-h-[210px] sm:min-h-0 aspect-video bg-slate-950 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 select-none">
        <div
          className="w-full h-full relative transition-transform duration-150"
          style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }}
        >
          <video
            ref={camera.videoRef}
            muted
            playsInline
            className={`w-full h-full object-contain ${
              viewMode === 'live' && camera.status === 'streaming' ? 'block' : 'hidden'
            }`}
          />

          {viewMode === 'captured' && camera.capturedFrame && (
            <img
              src={camera.capturedFrame.dataUrl}
              alt="ภาพชิ้นงานสำหรับการตรวจสอบ"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          )}

          {referenceOverlayImageUrl && referenceOverlayOpacity > 0 && (
            <img
              src={referenceOverlayImageUrl}
              alt="ภาพต้นแบบอ้างอิง"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              style={{ opacity: referenceOverlayOpacity }}
            />
          )}

          {showSobelEdgePreview && viewMode === 'captured' && camera.capturedFrame && (
            <canvas
              ref={edgeCanvasRef}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />
          )}

          {((viewMode === 'live' && camera.status !== 'streaming') ||
            (viewMode === 'captured' && !camera.capturedFrame)) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 p-4 sm:p-6 text-center">
              <CameraOff className="w-7 h-7 sm:w-10 sm:h-10 mb-1.5 sm:mb-2 text-slate-500" aria-hidden="true" />
              <div className="text-xs sm:text-sm font-medium text-slate-200">
                ยังไม่มีสัญญาณภาพจากกล้องหรือไฟล์ภาพ
              </div>
              <div className="text-[11px] sm:text-xs text-slate-400 mt-1 max-w-[260px] sm:max-w-md leading-relaxed">
                กด &ldquo;เปิดกล้อง&rdquo; เพื่อใช้ Webcam หรือกด &ldquo;อัปโหลด&rdquo; เพื่อเลือกภาพชิ้นงาน
              </div>
            </div>
          )}

          <canvas
            ref={overlayCanvasRef}
            data-testid={`${testIdPrefix}-overlay-canvas`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`absolute inset-0 w-full h-full ${
              interactionMode === 'none' ? 'pointer-events-none' : 'cursor-crosshair'
            }`}
          />
        </div>
      </div>

      {/* ROI Footer Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-1.5 sm:gap-2 font-mono tabular-nums min-w-0">
          <Crosshair className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
          {roi ? (
            <span className="truncate">
              ROI: x={(roi.x * 100).toFixed(0)}%, y={(roi.y * 100).toFixed(0)}%, w={(roi.width * 100).toFixed(0)}%, h={(roi.height * 100).toFixed(0)}%
            </span>
          ) : (
            <span className="truncate">ROI: ทั้งภาพ (ลากบนภาพเพื่อกำหนดพื้นที่)</span>
          )}
        </div>
        {roi && (
          <button
            type="button"
            onClick={() => onChangeRoi(null)}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
          >
            ล้างพื้นที่ ROI
          </button>
        )}
      </div>
    </div>
  );
}
