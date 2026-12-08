import React, { useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Cpu, Save } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type { AIModelConfig } from '../types/vision';

interface AIModelsPageProps {
  models: AIModelConfig[];
  onModelsUpdated: (models: AIModelConfig[]) => void;
}

export function AIModelsPage({ models, onModelsUpdated }: AIModelsPageProps) {
  const [drafts, setDrafts] = useState<Record<string, AIModelConfig>>(() =>
    Object.fromEntries(models.map((m) => [m.id, m]))
  );
  const [testingId, setTestingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const updateDraft = (id: string, patch: Partial<AIModelConfig>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || models.find((m) => m.id === id)!), ...patch },
    }));
  };

  const handleSave = async (id: string) => {
    const d = drafts[id];
    if (!d) return;
    setSavingId(id);
    setBanner(null);
    try {
      const updated = await apiClient.updateAIModel(id, d);
      onModelsUpdated(updated);
      setDrafts(Object.fromEntries(updated.map((m) => [m.id, m])));
      setBanner({ type: 'ok', text: `บันทึกการตั้งค่าโมเดล "${d.name}" แล้ว` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'บันทึกโมเดลล้มเหลว',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    setBanner(null);
    try {
      await apiClient.updateAIModel(id, drafts[id]);
      const res = await apiClient.testAIModel(id);
      onModelsUpdated(res.models);
      setDrafts(Object.fromEntries(res.models.map((m) => [m.id, m])));
      setBanner({
        type: res.connected ? 'ok' : 'err',
        text: res.message,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'ทดสอบการเชื่อมต่อล้มเหลว',
      });
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          จัดการโมเดล AI และบริการประมวลผลภาพ (AI Model Management)
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          เชื่อมต่อโมเดลที่ฝึกสอนจริง (Python FastAPI / YOLO / OpenCV / ONNX) แยกตามโมดูล · ระบบจะไม่อ้างความแม่นยำหากยังไม่ทดสอบกับ Golden Samples จริง
        </p>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            banner.type === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
              : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="space-y-4">
        {models.map((orig) => {
          const m = drafts[orig.id] || orig;
          return (
            <div
              key={m.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {m.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Module: {m.moduleSlug} · Status: {m.status.toUpperCase()}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={testingId === m.id}
                    onClick={() => handleTest(m.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>{testingId === m.id ? 'กำลังทดสอบ...' : 'ทดสอบเชื่อมต่อ /health'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingId === m.id}
                    onClick={() => handleSave(m.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>บันทึก</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Framework</label>
                  <select
                    value={m.framework}
                    onChange={(e) =>
                      updateDraft(m.id, { framework: e.target.value as AIModelConfig['framework'] })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="yolo_v8">YOLOv8 (Ultralytics)</option>
                    <option value="yolo_v11">YOLO11 (Ultralytics)</option>
                    <option value="opencv_custom">OpenCV Geometry/Contour</option>
                    <option value="onnx_runtime">ONNX Runtime</option>
                    <option value="pytorch_fastapi">PyTorch Custom FastAPI</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">เวอร์ชัน (Version)</label>
                  <input
                    type="text"
                    value={m.version}
                    onChange={(e) => updateDraft(m.id, { version: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">
                    Python FastAPI Endpoint URL (เช่น http://127.0.0.1:8000/api/v1/inspect/{m.moduleSlug})
                  </label>
                  <input
                    type="url"
                    value={m.endpointUrl}
                    placeholder={`http://127.0.0.1:8000/api/v1/inspect/${m.moduleSlug}`}
                    onChange={(e) => updateDraft(m.id, { endpointUrl: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">สถานะใช้งาน</label>
                  <select
                    value={m.status}
                    onChange={(e) =>
                      updateDraft(m.id, { status: e.target.value as AIModelConfig['status'] })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="not_configured">NOT CONFIGURED</option>
                    <option value="validation_required">VALIDATION REQUIRED</option>
                    <option value="active">ACTIVE</option>
                    <option value="offline">OFFLINE</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                <div className="flex items-center gap-2">
                  {m.status === 'active' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  )}
                  <span>
                    {m.lastHealthMessage || 'ยังไม่ได้ทดสอบการเชื่อมต่อกับบริการ AI'}
                  </span>
                </div>
                <span className="font-mono tabular-nums">
                  ตัวอย่างทดสอบจริง: {m.validatedSamples} ชิ้น · ความแม่นยำที่ยืนยันแล้ว:{' '}
                  {m.validatedAccuracy !== null ? `${m.validatedAccuracy}%` : 'ยังไม่ผ่านการทดสอบจริง'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
