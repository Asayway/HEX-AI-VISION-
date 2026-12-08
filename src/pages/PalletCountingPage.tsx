import React, { useCallback, useEffect, useState } from 'react';
import { Play, Save } from 'lucide-react';
import { CameraWorkspace } from '../components/CameraWorkspace';
import { InspectionResultPanel } from '../components/InspectionResultPanel';
import { StatusBadge } from '../components/StatusBadge';
import { useCamera } from '../hooks/useCamera';
import { apiClient } from '../services/apiClient';
import type {
  AIModelConfig,
  CountingStatus,
  InspectionRecord,
  InspectionResultPayload,
  InspectionStatus,
  ModuleConfig,
  PartNumber,
  ProductionLine,
} from '../types/vision';

interface PalletCountingPageProps {
  config: ModuleConfig;
  onUpdateConfig: (cfg: ModuleConfig) => Promise<void>;
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  aiModel: AIModelConfig | undefined;
  onNavigateToModels: () => void;
}

const PALLET_DEFECTS = [
  'SHORTAGE (ชิ้นงานขาดจำนวน)',
  'EXCESS (ชิ้นงานเกินจำนวน)',
  'Overlap / Ambiguous Workpiece (ชิ้นงานซ้อนทับ)',
  'Missing Pallet Slot Position (ตำแหน่งวางชิ้นงานว่าง)',
];

export function PalletCountingPage({
  config,
  onUpdateConfig,
  productionLines,
  partNumbers,
  aiModel,
  onNavigateToModels,
}: PalletCountingPageProps) {
  const camera = useCamera(config.selectedCameraId);
  const [localConfig, setLocalConfig] = useState<ModuleConfig>(config);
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
      const rows = await apiClient.getRecords({ moduleSlug: 'pallet-counting', limit: 15 });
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
        moduleSlug: 'pallet-counting',
        status: 'HOLD',
        errorCode: 'NO_IMAGE_FRAME',
        message: 'ไม่มีภาพพาเลท — กรุณาเปิดกล้องหรืออัปโหลดภาพพาเลทก่อนเริ่มนับ',
        defectClassification: ['NoFrame'],
        detections: [],
        confidence: null,
        modelVersion: aiModel?.version || 'NONE',
        modelConfigured: false,
        processingTimeMs: 0,
        errorDetails: null,
        palletSummary: {
          targetQuantity: localConfig.palletLayout.targetQuantity,
          actualQuantity: 0,
          difference: -localConfig.palletLayout.targetQuantity,
          countingStatus: 'REVIEW',
          missingPositions: [],
          duplicateIds: [],
          overlapDetected: false,
        },
      });
      return;
    }

    setRunning(true);
    try {
      const res = await apiClient.runInspection('pallet-counting', {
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
        moduleSlug: 'pallet-counting',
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
      setSaveMsg('บันทึกผังพาเลทและค่าโมดูลแล้ว');
      setTimeout(() => setSaveMsg(null), 2500);
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : 'บันทึกผังพาเลทล้มเหลว');
    }
  };

  const targetQty = localConfig.palletLayout.targetQuantity;
  const actualQty = result?.palletSummary ? result.palletSummary.actualQuantity : null;
  const diffQty = actualQty !== null ? actualQty - targetQty : null;
  const countingStatus: CountingStatus = result?.palletSummary?.countingStatus || 'REVIEW';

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
        moduleSlug: 'pallet-counting',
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
        palletSummary: {
          targetQuantity: targetQty,
          actualQuantity: actualQty ?? 0,
          difference: diffQty ?? -targetQty,
          countingStatus,
          layoutRows: localConfig.palletLayout.rows,
          layoutCols: localConfig.palletLayout.cols,
          missingPositions: result?.palletSummary?.missingPositions || [],
        },
      });
      setSaveMsg(`บันทึกผลการนับพาเลทแล้ว: ${saved.inspectionCode}`);
      await loadModuleHistory();
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : 'บันทึกผลการนับพาเลทไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
            นับชิ้นงานบนพาเลท (Pallet Workpiece Counting)
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ตรวจจับชิ้นงานรายชิ้นพร้อม Detection ID · ป้องกันการนับซ้ำ · ตรวจสอบตำแหน่งว่างบนพาเลท
          </p>
        </div>

        <button
          type="button"
          disabled={running}
          onClick={runInspection}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-0 w-full sm:w-auto text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{running ? 'กำลังนับชิ้นงาน...' : 'เริ่มนับชิ้นงานบนพาเลท'}</span>
        </button>
      </div>

      {/* 4 Large KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">TARGET QUANTITY</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {targetQty}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            ผัง {localConfig.palletLayout.rows} × {localConfig.palletLayout.cols} ช่อง
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">ACTUAL QUANTITY</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {result?.modelConfigured && actualQty !== null ? actualQty : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {result?.modelConfigured ? 'จำนวนที่ตรวจจับได้จริง' : 'รอเชื่อมต่อโมเดล AI'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">DIFFERENCE</div>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {result?.modelConfigured && diffQty !== null
              ? diffQty > 0
                ? `+${diffQty}`
                : `${diffQty}`
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">ผลต่างเทียบเป้าหมาย</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col justify-between">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">COUNTING STATUS</div>
          <div className="mt-2">
            <StatusBadge status={result ? countingStatus : 'REVIEW'} size="lg" />
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {result?.palletSummary?.overlapDetected
              ? 'พบการซ้อนทับ — ส่ง REVIEW'
              : 'MATCH / SHORTAGE / EXCESS / REVIEW'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 space-y-4">
          <CameraWorkspace
            camera={camera}
            roi={localConfig.roi}
            onChangeRoi={(roi) => setLocalConfig((c) => ({ ...c, roi }))}
            detections={result?.detections || []}
            palletGrid={{
              rows: localConfig.palletLayout.rows,
              cols: localConfig.palletLayout.cols,
              missingLabels: result?.palletSummary?.missingPositions.map((m) => m.label) || [],
            }}
            onSelectCameraDevice={(deviceId) =>
              setLocalConfig((c) => ({ ...c, selectedCameraId: deviceId }))
            }
            testIdPrefix="pallet-counting"
          />

          {/* Pallet Layout Configuration */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ตั้งค่าผังพาเลทและป้องกันการนับซ้ำ (Pallet Layout &amp; Anti-Duplicate Guard)
              </h2>
              <button
                type="button"
                onClick={handleSaveConfig}
                className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Save className="w-3.5 h-3.5" />
                <span>บันทึกผังพาเลท</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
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
                  onChange={(e) => {
                    const pn = partNumbers.find((p) => p.code === e.target.value);
                    setLocalConfig((c) => ({
                      ...c,
                      selectedPartNumber: e.target.value,
                      palletLayout: {
                        ...c.palletLayout,
                        targetQuantity: pn?.palletTargetQty || c.palletLayout.targetQuantity,
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  {partNumbers.map((p) => (
                    <option key={p.id} value={p.code}>{p.code}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">จำนวนแถว (Rows)</label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={localConfig.palletLayout.rows}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      palletLayout: { ...c.palletLayout, rows: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">จำนวนคอลัมน์ (Cols)</label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={localConfig.palletLayout.cols}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      palletLayout: { ...c.palletLayout, cols: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Target Qty</label>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={localConfig.palletLayout.targetQuantity}
                  onChange={(e) =>
                    setLocalConfig((c) => ({
                      ...c,
                      palletLayout: { ...c.palletLayout, targetQuantity: Number(e.target.value) },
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
            moduleSlug="pallet-counting"
            result={result}
            aiModel={aiModel}
            lineId={localConfig.selectedLineId}
            partNumber={localConfig.selectedPartNumber}
            defectOptions={PALLET_DEFECTS}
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
