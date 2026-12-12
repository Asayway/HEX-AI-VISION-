import React, { useState } from 'react';
import { AlertTriangle, Cpu, Save, ShieldAlert } from 'lucide-react';
import type {
  AIModelConfig,
  InspectionRecord,
  InspectionResultPayload,
  InspectionStatus,
  ModuleSlug,
} from '../types/vision';
import { StatusBadge } from './StatusBadge';

interface InspectionResultPanelProps {
  moduleSlug: ModuleSlug;
  result: InspectionResultPayload | null;
  aiModel: AIModelConfig | undefined;
  lineId: string;
  partNumber: string;
  defectOptions: string[];
  onSaveResult: (payload: {
    result: InspectionStatus;
    defectType: string;
    operatorName: string;
    notes: string;
  }) => Promise<void>;
  saving: boolean;
  saveSuccessMessage: string | null;
  saveErrorMessage?: string | null;
  moduleHistory: InspectionRecord[];
  onNavigateToModels: () => void;
}

export function InspectionResultPanel({
  result,
  aiModel,
  defectOptions,
  onSaveResult,
  saving,
  saveSuccessMessage,
  saveErrorMessage,
  moduleHistory,
  onNavigateToModels,
}: InspectionResultPanelProps) {
  const [operatorName, setOperatorName] = useState('QA Inspector');
  const [manualResult, setManualResult] = useState<InspectionStatus>('REVIEW');
  const [selectedDefect, setSelectedDefect] = useState(defectOptions[0] || 'None');
  const [notes, setNotes] = useState('');

  const modelConfigured = Boolean(aiModel && aiModel.status === 'active' && aiModel.endpointUrl);

  const effectiveResultToSave: InspectionStatus =
    result && result.modelConfigured ? result.status : manualResult;

  const effectiveDefectToSave =
    effectiveResultToSave === 'OK'
      ? 'None'
      : selectedDefect || result?.defectClassification?.[0] || 'Unclassified';

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* AI Model Connection Status Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>สถานะโมเดล AI ประจำโมดูล</span>
          </div>
          {!modelConfigured ? (
            <StatusBadge status="REVIEW" size="sm" />
          ) : (
            <StatusBadge status="OK" size="sm" />
          )}
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-300">
          {modelConfigured ? (
            <div className="space-y-0.5">
              <div>
                เชื่อมต่อแล้ว: {aiModel?.name} · เวอร์ชัน {aiModel?.version}
              </div>
              {aiModel?.framework === 'opencv_custom' && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Runtime:{' '}
                  {result?.engineRuntime === 'python-opencv-fastapi'
                    ? 'Python OpenCV FastAPI'
                    : result?.engineRuntime === 'builtin-opencv-wasm'
                    ? 'Built-in OpenCV WASM (Auto)'
                    : 'OpenCV Hybrid (Python FastAPI / Built-in WASM)'}
                </div>
              )}
            </div>
          ) : (
            <span className="font-semibold text-amber-700 dark:text-amber-300">
              AI MODEL NOT CONFIGURED — ยังไม่ได้เชื่อมต่อโมเดล AI ที่ผ่านการฝึกสอน
            </span>
          )}
        </div>

        {!modelConfigured && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              ระบบ Fail-Safe จะไม่อนุมัติผล OK อัตโนมัติจนกว่าจะเชื่อมต่อโมเดลจริง
            </span>
            <button
              type="button"
              onClick={onNavigateToModels}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              ตั้งค่าโมเดล AI
            </button>
          </div>
        )}
      </div>

      {/* Latest Inspection Result Box */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            ผลการตรวจสอบล่าสุด (Inspection Result)
          </h3>
          {result && <StatusBadge status={result.status} size="lg" />}
        </div>

        {!result ? (
          <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
            ยังไม่มีผลการตรวจสอบในเซสชันนี้ — กรุณาจับภาพหรืออัปโหลดภาพแล้วกด &ldquo;เริ่มตรวจสอบ&rdquo;
          </div>
        ) : (
          <div className="space-y-3">
            {!result.modelConfigured && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 text-xs">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">AI MODEL NOT CONFIGURED</div>
                  <div className="mt-0.5">{result.message}</div>
                </div>
              </div>
            )}

            {result.errorCode && result.modelConfigured && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">{result.errorCode}</div>
                  <div>{result.message}</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">ความเชื่อมั่น (Confidence)</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {result.confidence !== null ? `${(result.confidence * 100).toFixed(1)}%` : 'ไม่มีข้อมูล (N/A)'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">เวลาประมวลผล</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {result.processingTimeMs.toFixed(1)} ms
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">เวอร์ชันโมเดล</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                  {result.modelVersion}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">จำนวนจุดที่ตรวจพบ</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {result.detections.length}
                </div>
              </div>
            </div>

            {result.engineRuntime && (
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Engine ที่ประมวลผล:{' '}
                {result.engineRuntime === 'python-opencv-fastapi'
                  ? 'Python OpenCV FastAPI'
                  : result.engineRuntime === 'builtin-opencv-wasm'
                  ? 'Built-in OpenCV WASM (Server Auto)'
                  : 'External AI Service'}
              </div>
            )}

            {result.errorDetails && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                รายละเอียด: {result.errorDetails}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Save Inspection Result (Database Persistence) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          บันทึกผลการตรวจสอบลงฐานข้อมูล (Save Inspection Result)
        </h3>

        {(!result || !result.modelConfigured) && (
          <div className="space-y-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              เนื่องจากยังไม่มีโมเดล AI อัตโนมัติ ผู้ตรวจสอบสามารถระบุผลการประเมินจากสายตา (Operator Review) เพื่อบันทึกลงฐานข้อมูลได้
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['OK', 'NG', 'REVIEW'] as InspectionStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setManualResult(st)}
                  className={`min-h-[42px] sm:min-h-0 py-2 sm:py-1.5 px-2 text-xs font-semibold rounded-lg border transition-colors ${
                    manualResult === st
                      ? st === 'OK'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : st === 'NG'
                        ? 'bg-red-600 text-white border-red-600'
                        : 'bg-amber-600 text-white border-amber-600'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              ประเภทความผิดปกติ (Defect Type)
            </label>
            <select
              value={effectiveResultToSave === 'OK' ? 'None' : selectedDefect}
              disabled={effectiveResultToSave === 'OK'}
              onChange={(e) => setSelectedDefect(e.target.value)}
              className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
            >
              <option value="None">None (ปกติ)</option>
              {defectOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              ผู้บันทึก (Operator)
            </label>
            <input
              type="text"
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              placeholder="ระบุชื่อผู้ตรวจสอบ"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            หมายเหตุ (Notes)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            placeholder="รายละเอียดเพิ่มเติม / หมายเลขล็อต..."
          />
        </div>

        <button
          type="button"
          disabled={saving || !operatorName.trim()}
          onClick={() =>
            onSaveResult({
              result: effectiveResultToSave,
              defectType: effectiveDefectToSave,
              operatorName: operatorName.trim(),
              notes,
            })
          }
          className="w-full min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'กำลังบันทึก...' : 'บันทึกผลการตรวจสอบ (Save Result)'}</span>
        </button>

        {saveSuccessMessage && (
          <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2">
            {saveSuccessMessage}
          </div>
        )}

        {saveErrorMessage && (
          <div
            role="alert"
            className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2"
          >
            {saveErrorMessage}
          </div>
        )}
      </div>

      {/* Independent Module History Preview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            ประวัติล่าสุดของโมดูลนี้ ({moduleHistory.length})
          </h3>
        </div>
        {moduleHistory.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
            ยังไม่มีรายการที่บันทึกสำหรับโมดูลนี้
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {moduleHistory.slice(0, 5).map((rec) => (
              <div key={rec.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-mono text-[11px] text-slate-900 dark:text-slate-100 truncate">
                    {rec.inspectionCode} · {rec.lineId} · {rec.partNumber}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {new Date(rec.createdAt).toLocaleString('th-TH')} · {rec.defectType}
                  </div>
                </div>
                <StatusBadge status={rec.result} size="sm" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
