import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Save, Square } from 'lucide-react';
import { CameraWorkspace } from '../components/CameraWorkspace';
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
} from '../types/vision';

interface FinDamagePageProps {
  config: ModuleConfig;
  onUpdateConfig: (cfg: ModuleConfig) => Promise<void>;
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  aiModel: AIModelConfig | undefined;
  onNavigateToModels: () => void;
}

const FIN_DEFECT_TYPES = [
  'Bent Fins (ครีบล้ม/งอ)',
  'Crushed Fins (ครีบยับ/บี้)',
  'Torn Fins (ครีบฉีกขาด)',
  'Deformed Fins (ครีบผิดรูป)',
  'Missing Fins (ครีบหาย)',
  'Abnormal Fin Alignment (แนวครีบผิดปกติ)',
];

export function FinDamagePage({
  config,
  onUpdateConfig,
  productionLines,
  partNumbers,
  aiModel,
  onNavigateToModels,
}: FinDamagePageProps) {
  const camera = useCamera(config.selectedCameraId);
  const [localConfig, setLocalConfig] = useState<ModuleConfig>(config);
  const [result, setResult] = useState<InspectionResultPayload | null>(null);
  const [running, setRunning] = useState(false);
  const [continuous, setContinuous] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [history, setHistory] = useState<InspectionRecord[]>([]);
  const loopTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setLocalConfig(config);
  }, [config]);

  const loadModuleHistory = useCallback(async () => {
    try {
      const rows = await apiClient.getRecords({ moduleSlug: 'fin-damage', limit: 15 });
      setHistory(rows);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadModuleHistory();
  }, [loadModuleHistory]);

  const runSingleInspection = useCallback(async () => {
    let frame = camera.capturedFrame;
    if (camera.status === 'streaming') {
      frame = camera.captureSnapshot(localConfig.roi);
    }
    if (!frame) {
      setResult({
        moduleSlug: 'fin-damage',
        status: 'HOLD',
        errorCode: 'NO_IMAGE_FRAME',
        message: 'ไม่มีภาพจากกล้องหรือไฟล์ภาพ — กรุณาเปิดกล้องหรืออัปโหลดภาพก่อนเริ่มตรวจสอบ',
        defectClassification: ['NoFrame'],
        detections: [],
        confidence: null,
        modelVersion: aiModel?.version || 'NONE',
        modelConfigured: false,
        processingTimeMs: 0,
        errorDetails: 'Camera/Upload frame missing',
      });
      setContinuous(false);
      return;
    }

    setRunning(true);
    try {
      const res = await apiClient.runInspection('fin-damage', {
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
      if (!res.modelConfigured || res.status === 'ERROR' || res.status === 'HOLD') {
        setContinuous(false);
      }
    } catch (err) {
      setResult({
        moduleSlug: 'fin-damage',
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
      });
      setContinuous(false);
    } finally {
      setRunning(false);
    }
  }, [aiModel, camera, localConfig]);

  useEffect(() => {
    if (!continuous) {
      if (loopTimerRef.current) window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
      return;
    }
    loopTimerRef.current = window.setInterval(() => {
      runSingleInspection();
    }, 1800);
    return () => {
      if (loopTimerRef.current) window.clearInterval(loopTimerRef.current);
    };
  }, [continuous, runSingleInspection]);

  const handleSaveConfig = async () => {
    setSaveMsg(null);
    setSaveErr(null);
    try {
      await onUpdateConfig(localConfig);
      setSaveMsg('บันทึกการตั้งค่าโมดูล Fin Damage แล้ว');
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
        moduleSlug: 'fin-damage',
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
        metadata: { roi: localConfig.roi, standards: localConfig.finStandards },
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
            ตรวจสอบความเสียหายของครีบ (Fin Damage Inspection)
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ตรวจจับครีบล้ม · ครีบยับ · ครีบฉีก · ครีบผิดรูป · ครีบหาย · แนวครีบผิดปกติ
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            disabled={running}
            onClick={() => {
              if (camera.status === 'streaming') setContinuous(true);
              runSingleInspection();
            }}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2 min-h-[44px] sm:min-h-0 text-[11px] sm:text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 text-center whitespace-normal sm:whitespace-nowrap leading-tight shrink-0"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span>{running ? 'กำลังตรวจสอบ...' : 'เริ่มตรวจสอบ (Start Inspection)'}</span>
          </button>

          <button
            type="button"
            disabled={!continuous && !running}
            onClick={() => setContinuous(false)}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 min-h-[44px] sm:min-h-0 text-[11px] sm:text-xs font-semibold rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:bg-red-100 disabled:opacity-40 text-center whitespace-normal sm:whitespace-nowrap leading-tight shrink-0"
          >
            <Square className="w-3.5 h-3.5 shrink-0" />
            <span>หยุดตรวจสอบ (Stop)</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 space-y-4">
          <CameraWorkspace
            camera={camera}
            roi={localConfig.roi}
            onChangeRoi={(roi) => setLocalConfig((c) => ({ ...c, roi }))}
            detections={result?.detections || []}
            onSelectCameraDevice={(deviceId) =>
              setLocalConfig((c) => ({ ...c, selectedCameraId: deviceId }))
            }
            testIdPrefix="fin-damage"
          />

          {/* Product-Specific Standards Panel */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                เกณฑ์มาตรฐานครีบประจำรุ่นสินค้า (Product-Specific Defect Standards)
              </h2>
              <button
                type="button"
                onClick={handleSaveConfig}
                className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Save className="w-3.5 h-3.5" />
                <span>บันทึกพารามิเตอร์โมดูล</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 items-end gap-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">สายการผลิต (Line)</label>
                <select
                  value={localConfig.selectedLineId}
                  onChange={(e) => setLocalConfig((c) => ({ ...c, selectedLineId: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  {productionLines.map((l) => (
                    <option key={l.id} value={l.id}>{l.id} — {l.name}</option>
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
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">
                  ความไวครีบล้ม (Bent Threshold)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="1"
                  value={localConfig.finStandards.bentThreshold}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      finStandards: { ...c.finStandards, bentThreshold: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">
                  ความเชื่อมั่นขั้นต่ำ (Min Confidence)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="0.99"
                  value={localConfig.finStandards.minConfidence}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      finStandards: { ...c.finStandards, minConfidence: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={!localConfig.finStandards.missingFinAllowed}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      finStandards: { ...c.finStandards, missingFinAllowed: !e.target.checked },
                    }))
                  }
                />
                <span>ปฏิเสธชิ้นงานทันทีเมื่อพบครีบหาย (Missing Fin = NG)</span>
              </label>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4">
          <InspectionResultPanel
            moduleSlug="fin-damage"
            result={result}
            aiModel={aiModel}
            lineId={localConfig.selectedLineId}
            partNumber={localConfig.selectedPartNumber}
            defectOptions={FIN_DEFECT_TYPES}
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
