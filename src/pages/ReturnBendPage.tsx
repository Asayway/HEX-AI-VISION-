import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Play, Save, Trash2 } from 'lucide-react';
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

interface ReturnBendPageProps {
  config: ModuleConfig;
  onUpdateConfig: (cfg: ModuleConfig) => Promise<void>;
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  aiModel: AIModelConfig | undefined;
  onNavigateToModels: () => void;
}

const RETURN_BEND_DEFECTS = [
  'Incorrect Insertion Position (ตำแหน่งสวมผิดพลาด)',
  'Missing Return Bend (Return Bend หาย)',
  'Wrong Tube Connection (สวมผิดท่อ)',
  'Incorrect Orientation (ทิศทาง/องศาผิด)',
  'Excess Return Bend (ใส่ Return Bend เกิน)',
];

export function ReturnBendPage({
  config,
  onUpdateConfig,
  productionLines,
  partNumbers,
  aiModel,
  onNavigateToModels,
}: ReturnBendPageProps) {
  const camera = useCamera(config.selectedCameraId);
  const refUploadRef = useRef<HTMLInputElement | null>(null);
  const [localConfig, setLocalConfig] = useState<ModuleConfig>(config);
  const [overlayOpacity, setOverlayOpacity] = useState(0.25);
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
      const rows = await apiClient.getRecords({ moduleSlug: 'return-bend', limit: 15 });
      setHistory(rows);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadModuleHistory();
  }, [loadModuleHistory]);

  const currentMasterRef =
    localConfig.referenceImagesByPart?.[localConfig.selectedPartNumber] ||
    localConfig.referenceImageDataUrl ||
    null;

  const handleUploadMasterRef = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl.startsWith('data:image/')) return;
      const next: ModuleConfig = {
        ...localConfig,
        referenceImageDataUrl: dataUrl,
        referenceImagesByPart: {
          ...(localConfig.referenceImagesByPart || {}),
          [localConfig.selectedPartNumber]: dataUrl,
        },
      };
      setLocalConfig(next);
      onUpdateConfig(next);
    };
    reader.readAsDataURL(file);
  };

  const handleSetCapturedAsRef = () => {
    if (!camera.capturedFrame) return;
    const next: ModuleConfig = {
      ...localConfig,
      referenceImageDataUrl: camera.capturedFrame.dataUrl,
      referenceImagesByPart: {
        ...(localConfig.referenceImagesByPart || {}),
        [localConfig.selectedPartNumber]: camera.capturedFrame.dataUrl,
      },
    };
    setLocalConfig(next);
    onUpdateConfig(next);
  };

  const handleRemoveMasterRef = () => {
    const copy = { ...(localConfig.referenceImagesByPart || {}) };
    delete copy[localConfig.selectedPartNumber];
    const next: ModuleConfig = {
      ...localConfig,
      referenceImageDataUrl: null,
      referenceImagesByPart: copy,
    };
    setLocalConfig(next);
    onUpdateConfig(next);
  };

  const runInspection = async () => {
    let frame = camera.capturedFrame;
    if (camera.status === 'streaming') {
      frame = camera.captureSnapshot(localConfig.roi);
    }
    if (!frame) {
      setResult({
        moduleSlug: 'return-bend',
        status: 'HOLD',
        errorCode: 'NO_IMAGE_FRAME',
        message: 'ไม่มีภาพชิ้นงานจริง — กรุณาเปิดกล้องหรืออัปโหลดภาพ',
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
      const res = await apiClient.runInspection('return-bend', {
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
        moduleSlug: 'return-bend',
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

  const handleSaveConfig = async (cfgToSave: ModuleConfig = localConfig) => {
    setSaveMsg(null);
    setSaveErr(null);
    try {
      await onUpdateConfig(cfgToSave);
      setSaveMsg('บันทึกค่าโมดูล Return Bend แล้ว');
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
        moduleSlug: 'return-bend',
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
        metadata: { hasMasterReference: Boolean(currentMasterRef) },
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
            ตรวจสอบตำแหน่ง Return Bend (Return Bend Inspection)
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            เทียบภาพต้นแบบ (Master Reference) กับภาพจริง · ตรวจจับ Return Bend หาย · สวมผิดท่อ · กลับด้าน · เกินจำนวน
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={runInspection}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-0 w-full sm:w-auto text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{running ? 'กำลังเปรียบเทียบ...' : 'ตรวจสอบ Return Bend (Inspect)'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 space-y-4">
          <CameraWorkspace
            camera={camera}
            roi={localConfig.roi}
            onChangeRoi={(roi) => setLocalConfig((c) => ({ ...c, roi }))}
            detections={result?.detections || []}
            referenceOverlayImageUrl={currentMasterRef}
            referenceOverlayOpacity={overlayOpacity}
            onSelectCameraDevice={(deviceId) =>
              setLocalConfig((c) => ({ ...c, selectedCameraId: deviceId }))
            }
            testIdPrefix="return-bend"
          />

          {/* Side-by-Side Master Reference vs Actual */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ภาพต้นแบบอ้างอิงประจำรุ่น (Master Reference: {localConfig.selectedPartNumber})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => refUploadRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>อัปโหลด Master Reference</span>
                </button>
                <input
                  ref={refUploadRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadMasterRef(f);
                    e.target.value = '';
                  }}
                />
                {camera.capturedFrame && (
                  <button
                    type="button"
                    onClick={handleSetCapturedAsRef}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50"
                  >
                    ใช้ภาพปัจจุบันเป็น Reference
                  </button>
                )}
                {currentMasterRef && (
                  <button
                    type="button"
                    onClick={handleRemoveMasterRef}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ลบ Reference</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  ภาพต้นแบบ (Master Reference)
                </div>
                <div className="aspect-video rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden flex items-center justify-center">
                  {currentMasterRef ? (
                    <img
                      src={currentMasterRef}
                      alt="Master Reference Return Bend"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400 px-4 text-center">
                      ยังไม่มี Master Reference สำหรับรุ่น {localConfig.selectedPartNumber}
                    </span>
                  )}
                </div>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    ความโปร่งใสการซ้อนภาพ Reference Overlay ({Math.round(overlayOpacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="0.8"
                    step="0.05"
                    value={overlayOpacity}
                    onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                    className="w-full"
                  />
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
                <button
                  type="button"
                  onClick={() => handleSaveConfig()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>บันทึกค่าโมดูล Return Bend</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4">
          <InspectionResultPanel
            moduleSlug="return-bend"
            result={result}
            aiModel={aiModel}
            lineId={localConfig.selectedLineId}
            partNumber={localConfig.selectedPartNumber}
            defectOptions={RETURN_BEND_DEFECTS}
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
