import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Play, Save } from 'lucide-react';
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

interface TubeEndDentPageProps {
  config: ModuleConfig;
  onUpdateConfig: (cfg: ModuleConfig) => Promise<void>;
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  aiModel: AIModelConfig | undefined;
  onNavigateToModels: () => void;
}

const TUBE_END_DEFECTS = [
  'Dented Tube End (ปลายท่อบุบ)',
  'Crushed Tube End (ปลายท่อบี้)',
  'Deformed Tube Opening (ปากท่อเสียรูป)',
  'Abnormal Contour / Circularity Fail (ความกลมไม่ผ่านเกณฑ์)',
];

const TUBE_TYPE_PRESETS: Record<
  string,
  { minCircularity: number; maxEccentricity: number; maxDentRatio: number }
> = {
  'Copper 9.52mm': { minCircularity: 0.85, maxEccentricity: 0.22, maxDentRatio: 0.1 },
  'Copper 7.0mm': { minCircularity: 0.82, maxEccentricity: 0.25, maxDentRatio: 0.12 },
  'Aluminum 5.0mm': { minCircularity: 0.8, maxEccentricity: 0.28, maxDentRatio: 0.15 },
};

export function TubeEndDentPage({
  config,
  onUpdateConfig,
  productionLines,
  partNumbers,
  aiModel,
  onNavigateToModels,
}: TubeEndDentPageProps) {
  const camera = useCamera(config.selectedCameraId);
  const [localConfig, setLocalConfig] = useState<ModuleConfig>(config);
  const [showEdgeOverlay, setShowEdgeOverlay] = useState(true);
  const [zoomLevel, setZoomLevel] = useState(1);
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
      const rows = await apiClient.getRecords({ moduleSlug: 'tube-end-dent', limit: 15 });
      setHistory(rows);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadModuleHistory();
  }, [loadModuleHistory]);

  const runInspection = async () => {
    let frame = camera.capturedFrame;
    if (camera.status === 'streaming') {
      frame = camera.captureSnapshot(localConfig.roi);
    }
    if (!frame) {
      setResult({
        moduleSlug: 'tube-end-dent',
        status: 'HOLD',
        errorCode: 'NO_IMAGE_FRAME',
        message: 'ไม่มีภาพ Close-up ปลายท่อ — กรุณาเปิดกล้องหรืออัปโหลดภาพ',
        defectClassification: ['NoFrame'],
        detections: [],
        confidence: null,
        modelVersion: aiModel?.version || 'NONE',
        modelConfigured: false,
        processingTimeMs: 0,
        errorDetails: null,
      });
      return;
    }

    setRunning(true);
    try {
      const res = await apiClient.runInspection('tube-end-dent', {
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
        moduleSlug: 'tube-end-dent',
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
    } finally {
      setRunning(false);
    }
  };

  const handleSaveConfig = async () => {
    setSaveMsg(null);
    setSaveErr(null);
    try {
      await onUpdateConfig(localConfig);
      setSaveMsg('บันทึกค่าโมดูล Tube End Dent แล้ว');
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
        moduleSlug: 'tube-end-dent',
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
          tubeEndStandards: localConfig.tubeEndStandards,
          quality: camera.capturedFrame?.quality || null,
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
            ตรวจสอบรอยบุบปลายท่อ (Tube End Dent Inspection)
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ภาพ Close-up · Sobel Edge Detection · Contour &amp; Circularity Pre-processing · เกณฑ์แยกตามชนิดท่อ
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setShowEdgeOverlay((v) => !v)}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 min-h-[44px] sm:min-h-0 text-[11px] sm:text-xs font-medium rounded-lg border transition-colors text-center whitespace-normal sm:whitespace-nowrap leading-tight shrink-0 ${
              showEdgeOverlay
                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>{showEdgeOverlay ? 'ซ่อน Edge Overlay' : 'แสดง Edge Overlay'}</span>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={runInspection}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2 min-h-[44px] sm:min-h-0 text-[11px] sm:text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 text-center whitespace-normal sm:whitespace-nowrap leading-tight shrink-0"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span>{running ? 'กำลังวิเคราะห์...' : 'ตรวจสอบรอยบุบปลายท่อ'}</span>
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
            showSobelEdgePreview={showEdgeOverlay}
            edgeThreshold={localConfig.tubeEndStandards.edgeSensitivity}
            zoomLevel={zoomLevel}
            onChangeZoomLevel={setZoomLevel}
            onSelectCameraDevice={(deviceId) =>
              setLocalConfig((c) => ({ ...c, selectedCameraId: deviceId }))
            }
            testIdPrefix="tube-end-dent"
          />

          {/* Deterministic Image & Edge Quality + Acceptance Standards */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                เกณฑ์ความกลมและขอบท่อตามชนิดท่อ (Tube Type Acceptance Standards)
              </h2>
              <button
                type="button"
                onClick={handleSaveConfig}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Save className="w-3.5 h-3.5" />
                <span>บันทึกค่าโมดูล</span>
              </button>
            </div>

            {camera.capturedFrame && (
              <div className="grid grid-cols-3 gap-2 text-[11px] sm:text-xs">
                <div className="p-2 sm:p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500 dark:text-slate-400 truncate">ความสว่าง (Brightness)</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {camera.capturedFrame.quality.meanBrightness} / 255
                  </div>
                </div>
                <div className="p-2 sm:p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500 dark:text-slate-400 truncate">ความคมชัด (Contrast)</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {camera.capturedFrame.quality.contrastStdDev}
                  </div>
                </div>
                <div className="p-2 sm:p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500 dark:text-slate-400 truncate">ขอบภาพ (Edge)</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {(camera.capturedFrame.quality.edgeDensity * 100).toFixed(1)}%
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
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
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">ชนิดท่อ (Tube Type)</label>
                <select
                  value={localConfig.tubeEndStandards.tubeType}
                  onChange={(e) => {
                    const preset = TUBE_TYPE_PRESETS[e.target.value];
                    setLocalConfig((c) => ({
                      ...c,
                      tubeEndStandards: {
                        ...c.tubeEndStandards,
                        tubeType: e.target.value,
                        ...(preset || {}),
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  {Object.keys(TUBE_TYPE_PRESETS).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Min Circularity (0–1)</label>
                <input
                  type="number"
                  step="0.02"
                  min="0.3"
                  max="1"
                  value={localConfig.tubeEndStandards.minCircularity}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      tubeEndStandards: { ...c.tubeEndStandards, minCircularity: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Edge Sensitivity</label>
                <input
                  type="number"
                  step="5"
                  min="10"
                  max="150"
                  value={localConfig.tubeEndStandards.edgeSensitivity}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      tubeEndStandards: { ...c.tubeEndStandards, edgeSensitivity: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4">
          <InspectionResultPanel
            moduleSlug="tube-end-dent"
            result={result}
            aiModel={aiModel}
            lineId={localConfig.selectedLineId}
            partNumber={localConfig.selectedPartNumber}
            defectOptions={TUBE_END_DEFECTS}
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
