import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Cpu, RefreshCw, Save, Zap } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type { AIModelConfig, VisionRuntimeStatus } from '../types/vision';

interface AIModelsPageProps {
  models: AIModelConfig[];
  visionRuntime?: VisionRuntimeStatus;
  onModelsUpdated: (models: AIModelConfig[]) => void;
  onRuntimeUpdated?: (runtime: VisionRuntimeStatus) => void;
}

export function AIModelsPage({
  models,
  visionRuntime,
  onModelsUpdated,
  onRuntimeUpdated,
}: AIModelsPageProps) {
  const [drafts, setDrafts] = useState<Record<string, AIModelConfig>>(() =>
    Object.fromEntries(models.map((m) => [m.id, m]))
  );
  const [runtime, setRuntime] = useState<VisionRuntimeStatus | undefined>(visionRuntime);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const [refreshingRuntime, setRefreshingRuntime] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDrafts(Object.fromEntries(models.map((m) => [m.id, m])));
  }, [models]);

  useEffect(() => {
    if (visionRuntime) setRuntime(visionRuntime);
  }, [visionRuntime]);

  const refreshRuntime = async () => {
    setRefreshingRuntime(true);
    try {
      const next = await apiClient.getVisionRuntime();
      setRuntime(next);
      onRuntimeUpdated?.(next);
    } catch {
      // keep existing status on transient failure
    } finally {
      setRefreshingRuntime(false);
    }
  };

  const updateDraft = (id: string, patch: Partial<AIModelConfig>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || models.find((m) => m.id === id)!), ...patch },
    }));
  };

  const handleAutoConnectAll = async (mode: 'hybrid' | 'wasm' = 'hybrid') => {
    setAutoConnecting(true);
    setBanner(null);
    try {
      const res = await apiClient.autoConnectOpenCV(mode);
      onModelsUpdated(res.models);
      setDrafts(Object.fromEntries(res.models.map((m) => [m.id, m])));
      setRuntime(res.visionRuntime);
      onRuntimeUpdated?.(res.visionRuntime);
      setBanner({
        type: 'ok',
        text:
          res.visionRuntime.activeMode === 'python-opencv-fastapi'
            ? `เชื่อมต่อ OpenCV อัตโนมัติครบทั้ง 5 โมดูลแล้ว — ใช้ Python OpenCV FastAPI (${res.visionRuntime.pythonOpenCvVersion || '4.x'})`
            : `เชื่อมต่อ OpenCV อัตโนมัติครบทั้ง 5 โมดูลแล้ว — ทำงานผ่าน Built-in OpenCV WASM (${res.visionRuntime.wasmOpenCvVersion}) พร้อมใช้งานทันที`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'เชื่อมต่อ OpenCV อัตโนมัติไม่สำเร็จ',
      });
    } finally {
      setAutoConnecting(false);
    }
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
      await refreshRuntime();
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

  const activeOpenCvCount = models.filter(
    (m) => m.status === 'active' && m.framework === 'opencv_custom'
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            จัดการโมเดล AI และ OpenCV Engine (AI Model Management)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            เชื่อมต่อ OpenCV อัตโนมัติทั้ง 5 โมดูล (Apache 2.0 ฟรีไม่มีค่าใช้จ่าย API) พร้อมรองรับ Python FastAPI, YOLO และ ONNX Runtime
          </p>
        </div>

        <button
          type="button"
          disabled={autoConnecting}
          onClick={() => handleAutoConnectAll('hybrid')}
          className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shrink-0 transition-colors"
        >
          <Zap className="w-4 h-4" />
          <span>
            {autoConnecting
              ? 'กำลังเชื่อมต่อ OpenCV...'
              : 'เชื่อมต่อ OpenCV อัตโนมัติ (Auto-Connect 5 โมดูล)'}
          </span>
        </button>
      </div>

      {/* Live OpenCV Runtime Diagnostics */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              สถานะ OpenCV Runtime อัตโนมัติ (Hybrid Vision Engine)
            </h2>
          </div>

          <button
            type="button"
            disabled={refreshingRuntime}
            onClick={refreshRuntime}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingRuntime ? 'animate-spin' : ''}`} />
            <span>รีเฟรชสถานะ Engine</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
            <div className="text-slate-500 dark:text-slate-400">Python OpenCV FastAPI</div>
            <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
              {runtime?.pythonFastApiConnected
                ? `CONNECTED (OpenCV ${runtime.pythonOpenCvVersion || '4.x'})`
                : 'STANDBY (ใช้ Built-in WASM แทนอัตโนมัติ)'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
              {runtime?.pythonUrl || 'http://127.0.0.1:8000'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
            <div className="text-slate-500 dark:text-slate-400">Built-in OpenCV WASM (Node.js)</div>
            <div className="mt-1 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              {runtime?.wasmReady ? `READY (${runtime.wasmOpenCvVersion})` : 'CHECKING...'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              ทำงานอัตโนมัติในเซิร์ฟเวอร์ทันที ไม่ต้องลง Python เพิ่ม
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
            <div className="text-slate-500 dark:text-slate-400">โมดูล OpenCV ที่เปิดใช้งาน</div>
            <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {activeOpenCvCount} / 5 Modules Active
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {runtime?.pythonAutoSpawnNote || 'โหมด Hybrid: Python OpenCV -> Built-in OpenCV WASM'}
            </div>
          </div>
        </div>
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
                <div className="flex items-center gap-2 min-w-0">
                  <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {m.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Module: {m.moduleSlug} · Status: {m.status.toUpperCase()}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={testingId === m.id}
                    onClick={() => handleTest(m.id)}
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>{testingId === m.id ? 'กำลังทดสอบ...' : 'ทดสอบเชื่อมต่อ /health'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingId === m.id}
                    onClick={() => handleSave(m.id)}
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>บันทึก</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 items-end gap-2.5 text-xs">
                <div className="lg:col-span-3">
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Framework</label>
                  <select
                    value={m.framework}
                    onChange={(e) =>
                      updateDraft(m.id, { framework: e.target.value as AIModelConfig['framework'] })
                    }
                    className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="opencv_custom">OpenCV Geometry/Contour (Free Auto)</option>
                    <option value="yolo_v8">YOLOv8 (Ultralytics)</option>
                    <option value="yolo_v11">YOLO11 (Ultralytics)</option>
                    <option value="onnx_runtime">ONNX Runtime</option>
                    <option value="pytorch_fastapi">PyTorch Custom FastAPI</option>
                  </select>
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">เวอร์ชัน (Version)</label>
                  <input
                    type="text"
                    value={m.version}
                    onChange={(e) => updateDraft(m.id, { version: e.target.value })}
                    className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>

                <div className="lg:col-span-5">
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">
                    Endpoint URL (HTTP หรือ builtin://opencv-wasm)
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    value={m.endpointUrl}
                    placeholder={`http://127.0.0.1:8000/api/v1/inspect/${m.moduleSlug}`}
                    onChange={(e) => updateDraft(m.id, { endpointUrl: e.target.value })}
                    className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">สถานะใช้งาน</label>
                  <select
                    value={m.status}
                    onChange={(e) =>
                      updateDraft(m.id, { status: e.target.value as AIModelConfig['status'] })
                    }
                    className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="active">ACTIVE</option>
                    <option value="validation_required">VALIDATION REQUIRED</option>
                    <option value="not_configured">NOT CONFIGURED</option>
                    <option value="offline">OFFLINE</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                <div className="flex items-center gap-2">
                  {m.status === 'active' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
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
