import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Grid, Play, Ruler, Save, Trash2 } from 'lucide-react';
import { CameraWorkspace, type CanvasInteractionMode } from '../components/CameraWorkspace';
import { InspectionResultPanel } from '../components/InspectionResultPanel';
import { useCamera } from '../hooks/useCamera';
import { apiClient } from '../services/apiClient';
import type {
  AIModelConfig,
  InspectionRecord,
  InspectionResultPayload,
  InspectionStatus,
  ModuleConfig,
  PartNumber,
  ProductionLine,
  ReferenceTubePoint,
} from '../types/vision';
import { computePixelsPerMm, validateCalibration } from '../utils/inspectionLogic';

interface TubePositionPageProps {
  config: ModuleConfig;
  onUpdateConfig: (cfg: ModuleConfig) => Promise<void>;
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  aiModel: AIModelConfig | undefined;
  onNavigateToModels: () => void;
}

const TUBE_POS_DEFECTS = [
  'Missing Tube (ท่อหาย)',
  'Position Deviation Out of Tolerance (ตำแหน่งท่อเบี่ยงเบนเกินเกณฑ์)',
  'Abnormal Tube Spacing (ระยะห่างท่อผิดปกติ)',
];

export function TubePositionPage({
  config,
  onUpdateConfig,
  productionLines,
  partNumbers,
  aiModel,
  onNavigateToModels,
}: TubePositionPageProps) {
  const camera = useCamera(config.selectedCameraId);
  const [localConfig, setLocalConfig] = useState<ModuleConfig>(config);
  const [interactionMode, setInteractionMode] = useState<CanvasInteractionMode>('roi');
  const [calPoints, setCalPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [calKnownMm, setCalKnownMm] = useState<number>(25.4);
  const [result, setResult] = useState<InspectionResultPayload | null>(null);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [history, setHistory] = useState<InspectionRecord[]>([]);

  useEffect(() => {
    setLocalConfig(config);
  }, [config]);

  const loadModuleHistory = useCallback(async () => {
    try {
      const rows = await apiClient.getRecords({ moduleSlug: 'tube-position', limit: 15 });
      setHistory(rows);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadModuleHistory();
  }, [loadModuleHistory]);

  const calValidation = validateCalibration(localConfig.calibration);

  const handleAddCalibrationPoint = (pt: { x: number; y: number }) => {
    setCalPoints((prev) => {
      const next = prev.length >= 2 ? [pt] : [...prev, pt];
      if (next.length === 2) {
        const w = camera.capturedFrame?.width || camera.streamResolution?.width || 1280;
        const h = camera.capturedFrame?.height || camera.streamResolution?.height || 720;
        const dx = (next[1].x - next[0].x) * w;
        const dy = (next[1].y - next[0].y) * h;
        const pxDist = Number(Math.hypot(dx, dy).toFixed(2));
        const pxPerMm = computePixelsPerMm(pxDist, calKnownMm);
        if (pxPerMm) {
          setLocalConfig((c) => ({
            ...c,
            calibration: {
              isCalibrated: true,
              referencePixels: pxDist,
              referenceMm: calKnownMm,
              pixelsPerMm: pxPerMm,
              calibratedAt: new Date().toISOString(),
              calibratedBy: 'QA Engineer',
            },
          }));
        }
      }
      return next;
    });
  };

  const handleApplyManualCalibration = (refPx: number, refMm: number) => {
    const pxPerMm = computePixelsPerMm(refPx, refMm);
    if (!pxPerMm) {
      setLocalConfig((c) => ({
        ...c,
        calibration: {
          ...c.calibration,
          isCalibrated: false,
          referencePixels: refPx,
          referenceMm: refMm,
          pixelsPerMm: 0,
        },
      }));
      return;
    }
    setLocalConfig((c) => ({
      ...c,
      calibration: {
        isCalibrated: true,
        referencePixels: refPx,
        referenceMm: refMm,
        pixelsPerMm: pxPerMm,
        calibratedAt: new Date().toISOString(),
        calibratedBy: 'QA Engineer',
      },
    }));
  };

  const handleGenerateReferenceGrid = () => {
    const part = partNumbers.find((p) => p.code === localConfig.selectedPartNumber);
    const rows = part?.tubeRows || 2;
    const cols = part?.tubeCols || 12;
    const pts: ReferenceTubePoint[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        pts.push({
          id: `T${r + 1}-${c + 1}`,
          row: r + 1,
          col: c + 1,
          x: Number((0.15 + ((c + 0.5) / cols) * 0.7).toFixed(4)),
          y: Number((0.25 + ((r + 0.5) / rows) * 0.5).toFixed(4)),
        });
      }
    }
    setLocalConfig((c) => ({ ...c, referenceTubes: pts }));
  };

  const runInspection = async () => {
    let frame = camera.capturedFrame;
    if (camera.status === 'streaming') {
      frame = camera.captureSnapshot(localConfig.roi);
    }
    if (!frame) {
      setResult({
        moduleSlug: 'tube-position',
        status: 'HOLD',
        errorCode: 'NO_IMAGE_FRAME',
        message: 'ไม่มีภาพจากกล้องหรือไฟล์ภาพ — กรุณาเปิดกล้องหรืออัปโหลดภาพ',
        defectClassification: ['NoFrame'],
        detections: [],
        confidence: null,
        modelVersion: aiModel?.version || 'NONE',
        modelConfigured: false,
        processingTimeMs: 0,
        errorDetails: null,
        calibrationValid: calValidation.valid,
      });
      return;
    }

    setRunning(true);
    try {
      const res = await apiClient.runInspection('tube-position', {
        imageDataUrl: frame.dataUrl,
        imageWidth: frame.width,
        imageHeight: frame.height,
        partNumber: localConfig.selectedPartNumber,
        lineId: localConfig.selectedLineId,
        modelId: aiModel?.id,
        configOverride: localConfig,
        clientQuality: frame.quality,
      });
      setResult(res);
    } catch (err) {
      setResult({
        moduleSlug: 'tube-position',
        status: 'ERROR',
        errorCode: 'BACKEND_UNREACHABLE',
        message: err instanceof Error ? err.message : 'ไม่สามารถติดต่อเซิร์ฟเวอร์ตรวจสอบได้',
        defectClassification: ['BackendError'],
        detections: [],
        confidence: null,
        modelVersion: aiModel?.version || 'NONE',
        modelConfigured: false,
        processingTimeMs: 0,
        errorDetails: null,
        calibrationValid: calValidation.valid,
      });
    } finally {
      setRunning(false);
    }
  };

  const handleSaveConfig = async () => {
    setSaveMsg(null);
    setSaveErr(null);
    try {
      await onUpdateConfig(localConfig);
      setSaveMsg('บันทึกการตั้งค่าโมดูล Tube Position แล้ว');
      setTimeout(() => setSaveMsg(null), 2500);
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : 'บันทึกการตั้งค่าโมดูลล้มเหลว');
    }
  };

  const handleSaveRecord = async (payload: {
    result: InspectionStatus;
    defectType: string;
    operatorName: string;
    notes: string;
  }) => {
    setSaving(true);
    setSaveMsg(null);
    setSaveErr(null);
    try {
      const saved = await apiClient.saveRecord({
        moduleSlug: 'tube-position',
        lineId: localConfig.selectedLineId,
        partNumber: localConfig.selectedPartNumber,
        result: payload.result,
        defectType: payload.defectType,
        confidence: result?.confidence ?? null,
        aiModelVersion: result?.modelVersion || aiModel?.version || 'NONE',
        operatorName: payload.operatorName,
        processingTimeMs: result?.processingTimeMs || 0,
        notes: payload.notes,
        imageDataUrl: camera.capturedFrame?.dataUrl || null,
        imageWidth: camera.capturedFrame?.width || 0,
        imageHeight: camera.capturedFrame?.height || 0,
        metadata: {
          calibrationValid: calValidation.valid,
          pixelsPerMm: calValidation.valid ? localConfig.calibration.pixelsPerMm : null,
          referenceTubeCount: localConfig.referenceTubes.length,
        },
      });
      setSaveMsg(`บันทึกสำเร็จ: ${saved.inspectionCode}`);
      await loadModuleHistory();
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : 'บันทึกผลการตรวจสอบไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
            ตรวจสอบตำแหน่งท่อ (Tube Position Inspection)
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ตรวจจับตำแหน่งท่อ · ท่อหาย · เปรียบเทียบ Reference · คำนวณระยะเบี่ยงเบนและระยะห่าง
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={runInspection}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-0 w-full sm:w-auto text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{running ? 'กำลังตรวจสอบ...' : 'ตรวจสอบตำแหน่งท่อ (Inspect)'}</span>
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2 sm:p-2.5 text-xs">
        <span className="hidden sm:inline font-medium text-slate-600 dark:text-slate-400 px-1 shrink-0">
          โหมดเครื่องมือบนภาพ:
        </span>
        {(
          [
            { id: 'roi', label: 'วาดพื้นที่ ROI' },
            { id: 'add_tube_ref', label: 'คลิกเพิ่มจุดท่ออ้างอิง (Reference)' },
            { id: 'calibrate_line', label: 'ลากจุดคาลิเบรต 2 จุด (Calibrate)' },
          ] as Array<{ id: CanvasInteractionMode; label: string }>
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setInteractionMode(m.id)}
            className={`px-3 py-1.5 min-h-[38px] sm:min-h-0 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 ${
              interactionMode === m.id
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 space-y-4">
          <CameraWorkspace
            camera={camera}
            roi={localConfig.roi}
            onChangeRoi={(roi) => setLocalConfig((c) => ({ ...c, roi }))}
            detections={result?.detections || []}
            interactionMode={interactionMode}
            referenceTubes={localConfig.referenceTubes}
            onAddReferenceTube={(pt) =>
              setLocalConfig((c) => ({
                ...c,
                referenceTubes: [
                  ...c.referenceTubes,
                  {
                    id: `T${c.referenceTubes.length + 1}`,
                    row: 1,
                    col: c.referenceTubes.length + 1,
                    x: Number(pt.x.toFixed(4)),
                    y: Number(pt.y.toFixed(4)),
                  },
                ],
              }))
            }
            tubeDeviations={result?.tubeDeviations || []}
            calibrationPoints={calPoints}
            onAddCalibrationPoint={handleAddCalibrationPoint}
            onSelectCameraDevice={(deviceId) =>
              setLocalConfig((c) => ({ ...c, selectedCameraId: deviceId }))
            }
            testIdPrefix="tube-position"
          />

          {/* Calibration & Reference Template Panel */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Ruler className="w-4 h-4 text-blue-600" />
                  <span>การคาลิเบรตระยะ (Spatial Calibration)</span>
                </div>
                <span
                  className={`text-[11px] font-semibold ${
                    calValidation.valid
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {calValidation.valid ? 'CALIBRATED' : 'UNCALIBRATED'}
                </span>
              </div>

              {!calValidation.valid && (
                <div className="flex items-start gap-2 p-2.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{calValidation.reason}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">ระยะอ้างอิงจริง (mm)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={calKnownMm}
                    onChange={(e) => {
                      const mm = Number(e.target.value);
                      setCalKnownMm(mm);
                      if (localConfig.calibration.referencePixels > 0) {
                        handleApplyManualCalibration(localConfig.calibration.referencePixels, mm);
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">ระยะพิกเซล (px)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={localConfig.calibration.referencePixels}
                    onChange={(e) =>
                      handleApplyManualCalibration(Number(e.target.value), calKnownMm)
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  อัตราส่วน:{' '}
                  {calValidation.valid ? `${localConfig.calibration.pixelsPerMm} px/mm` : 'ยังไม่คาลิเบรต (ห้ามแสดง mm)'}
                </span>
                {calValidation.valid && (
                  <button
                    type="button"
                    onClick={() => {
                      setCalPoints([]);
                      setLocalConfig((c) => ({
                        ...c,
                        calibration: {
                          isCalibrated: false,
                          referencePixels: 0,
                          referenceMm: 0,
                          pixelsPerMm: 0,
                        },
                      }));
                    }}
                    className="text-red-600 dark:text-red-400 hover:underline"
                  >
                    ล้างค่าคาลิเบรต
                  </button>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Grid className="w-4 h-4 text-blue-600" />
                  <span>แม่แบบตำแหน่งท่อ (Reference Template)</span>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {localConfig.referenceTubes.length} จุด
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">สายผลิต</label>
                  <select
                    value={localConfig.selectedLineId}
                    onChange={(e) => setLocalConfig((c) => ({ ...c, selectedLineId: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {productionLines.map((l) => (
                      <option key={l.id} value={l.id}>{l.id}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Part Number</label>
                  <select
                    value={localConfig.selectedPartNumber}
                    onChange={(e) => setLocalConfig((c) => ({ ...c, selectedPartNumber: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {partNumbers.map((p) => (
                      <option key={p.id} value={p.code}>{p.code}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateReferenceGrid}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  สร้างตารางท่อตามรุ่น (Auto Grid)
                </button>
                <button
                  type="button"
                  onClick={() => setLocalConfig((c) => ({ ...c, referenceTubes: [] }))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>ล้างแม่แบบ</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveConfig}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>บันทึกค่าโมดูล</span>
                </button>
              </div>
            </div>
          </div>

          {/* Tube Deviation Table */}
          {result?.tubeDeviations && result.tubeDeviations.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ตารางเปรียบเทียบตำแหน่งท่อ Reference vs Actual
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                      <th className="py-2 pr-3">Ref ID</th>
                      <th className="py-2 pr-3">สถานะ</th>
                      <th className="py-2 pr-3 text-right">ค่าเบี่ยงเบน (px)</th>
                      <th className="py-2 text-right">ค่าเบี่ยงเบน (mm)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {result.tubeDeviations.map((dev) => (
                      <tr key={dev.referenceId}>
                        <td className="py-1.5 pr-3">{dev.referenceId}</td>
                        <td className="py-1.5 pr-3">
                          {dev.missing ? 'MISSING' : dev.outOfTolerance ? 'OUT OF TOL' : 'OK'}
                        </td>
                        <td className="py-1.5 pr-3 text-right">
                          {dev.deviationPx !== null ? `${dev.deviationPx} px` : '—'}
                        </td>
                        <td className="py-1.5 text-right">
                          {calValidation.valid && dev.deviationMm !== null
                            ? `${dev.deviationMm} mm`
                            : 'N/A (Uncalibrated)'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="xl:col-span-4">
          <InspectionResultPanel
            moduleSlug="tube-position"
            result={result}
            aiModel={aiModel}
            lineId={localConfig.selectedLineId}
            partNumber={localConfig.selectedPartNumber}
            defectOptions={TUBE_POS_DEFECTS}
            onSaveResult={handleSaveRecord}
            saving={saving}
            saveSuccessMessage={saveMsg}
            saveErrorMessage={saveErr}
            moduleHistory={history}
            onNavigateToModels={onNavigateToModels}
          />
        </div>
      </div>
    </div>
  );
}
