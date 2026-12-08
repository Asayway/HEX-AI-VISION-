import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FilePlus2,
  Printer,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { apiClient } from '../services/apiClient';
import type {
  ChecklistItemStatus,
  PartNumber,
  ProductionLine,
  TrialChecklist,
} from '../types/vision';
import {
  calculateChecklistSummary,
  CHECKLIST_CATEGORY_LABELS,
  createDefaultChecklistItems,
  exportChecklistToCsv,
} from '../utils/checklistLogic';

interface PreTrialChecklistPageProps {
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
}

function createEmptyChecklist(lineId = 'HE1', partNumber = 'HE-4020-A'): TrialChecklist {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: '',
    title: `Pre-Trial Checklist ${lineId} (${today})`,
    testDate: today,
    lineId,
    partNumber,
    cameraModel: 'USB Webcam 1080p',
    aiModelVersion: 'NONE (Shadow / Pre-AI Setup)',
    testerName: '',
    reviewerName: '',
    comments: '',
    evidenceAttachment: '',
    offlineShadowTrialApproved: false,
    productionAiApproved: false,
    productionApprovalNotes: '',
    items: createDefaultChecklistItems(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function PreTrialChecklistPage({
  productionLines,
  partNumbers,
}: PreTrialChecklistPageProps) {
  const [savedList, setSavedList] = useState<TrialChecklist[]>([]);
  const [draft, setDraft] = useState<TrialChecklist>(() =>
    createEmptyChecklist(productionLines[0]?.id || 'HE1', partNumbers[0]?.code || 'HE-4020-A')
  );
  const [filterView, setFilterView] = useState<'ALL' | 'FAIL' | 'PENDING'>('ALL');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadChecklists = useCallback(async () => {
    try {
      const list = await apiClient.getChecklists();
      setSavedList(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadChecklists();
  }, [loadChecklists]);

  const summary = useMemo(() => calculateChecklistSummary(draft), [draft]);

  const updateItem = (
    code: string,
    patch: Partial<{ status: ChecklistItemStatus; comment: string; evidenceNote: string }>
  ) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.code === code ? { ...item, ...patch } : item)),
    }));
  };

  const handleSave = async () => {
    if (!draft.title.trim() || !draft.testerName.trim()) {
      setFeedback({
        type: 'err',
        text: 'กรุณาระบุชื่อเช็กลิสต์และชื่อผู้ทดสอบ (Tester Name) ก่อนบันทึก',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await apiClient.saveChecklist(draft);
      setSavedList(updated);
      const latest = updated[0];
      if (latest && !draft.id) {
        setDraft(latest);
      }
      setFeedback({ type: 'ok', text: 'บันทึก Pre-Trial Checklist ลงฐานข้อมูล SQLite สำเร็จ' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const csv = exportChecklistToCsv(draft);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pre-trial-checklist-${draft.lineId}-${draft.testDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const groupedCategories = useMemo(() => {
    const categories = Object.keys(CHECKLIST_CATEGORY_LABELS) as Array<
      keyof typeof CHECKLIST_CATEGORY_LABELS
    >;
    return categories
      .map((cat) => ({
        category: cat,
        title: CHECKLIST_CATEGORY_LABELS[cat],
        items: draft.items.filter((item) => {
          if (item.category !== cat) return false;
          if (filterView === 'FAIL') return item.status === 'FAIL';
          if (filterView === 'PENDING') return item.status === 'PENDING';
          return true;
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [draft.items, filterView]);

  return (
    <div className="space-y-4 print-full">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            เช็กลิสต์ตรวจความพร้อมก่อนทดลองงานจริง (Pre-Trial Checklist)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ตรวจสอบความพร้อม A–J · รายการ Critical Safety ป้องกันการปล่อยผ่านเมื่อไม่ปลอดภัย
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(
                createEmptyChecklist(
                  productionLines[0]?.id || 'HE1',
                  partNumbers[0]?.code || 'HE-4020-A'
                )
              );
              setFeedback(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>สร้างใบใหม่</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ส่งออก CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>พิมพ์ (Print)</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'กำลังบันทึก...' : 'บันทึกเช็กลิสต์'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs no-print ${
            feedback.type === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
              : 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Readiness Summary & Separate Gates */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              สรุปความพร้อม (Readiness Summary)
            </span>
            <StatusBadge status={summary.readinessStatus} size="md" />
          </div>
          <div className="flex items-baseline justify-between pt-1">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {summary.completionPercentage}%
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              PASS {summary.passedCount} · FAIL {summary.failedCount} · PENDING {summary.pendingCount} · N/A {summary.naCount}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full ${
                summary.readinessStatus === 'READY FOR TRIAL'
                  ? 'bg-emerald-600'
                  : summary.readinessStatus === 'NOT READY'
                  ? 'bg-red-600'
                  : 'bg-amber-500'
              }`}
              style={{ width: `${summary.completionPercentage}%` }}
            />
          </div>
        </div>

        {/* Gate 1: Offline / Shadow Trial */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Gate 1: Offline / Shadow Trial
            </span>
            <StatusBadge status={summary.offlineShadowTrialReady ? 'PASS' : 'FAIL'} size="sm" />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            อนุญาตให้ทดลองเก็บภาพและประเมินผลแบบไม่เชื่อมต่อไลน์อัตโนมัติ (ต้องไม่มีรายการ FAIL หรือ Critical Safety ค้าง)
          </p>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
            <input
              type="checkbox"
              disabled={!summary.offlineShadowTrialReady}
              checked={draft.offlineShadowTrialApproved && summary.offlineShadowTrialReady}
              onChange={(e) =>
                setDraft((d) => ({ ...d, offlineShadowTrialApproved: e.target.checked }))
              }
            />
            <span>ลงนามอนุมัติ Offline / Shadow Trial</span>
          </label>
        </div>

        {/* Gate 2: Production AI Approval */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Gate 2: Production AI Approval
            </span>
            <StatusBadge status={summary.productionAiGateReady ? 'PASS' : 'HOLD'} size="sm" />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            ระบบจะไม่อนุมัติ Production อัตโนมัติจากการกรอกเช็กลิสต์ ต้องทดสอบ Golden Samples และอนุมัติโดยวิศวกรเท่านั้น
          </p>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
            <input
              type="checkbox"
              disabled={summary.readinessStatus !== 'READY FOR TRIAL' || summary.pendingCount > 0}
              checked={draft.productionAiApproved}
              onChange={(e) =>
                setDraft((d) => ({ ...d, productionAiApproved: e.target.checked }))
              }
            />
            <span>วิศวกรคุณภาพอนุมัติ Production AI</span>
          </label>
        </div>
      </div>

      {summary.gateReasons.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>เงื่อนไขที่ต้องตรวจสอบ / รายการปิดกั้น (Readiness Blockers)</span>
          </div>
          <ul className="list-disc list-inside text-xs text-amber-800 dark:text-amber-300 space-y-0.5">
            {summary.gateReasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Checklist Header Metadata */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          ข้อมูลการทดสอบและผู้รับผิดชอบ (Checklist Metadata)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">ชื่อเช็กลิสต์ (Title)</label>
            <input
              type="text"
              value={draft.title}
              onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">วันที่ทดสอบ (Test Date)</label>
            <input
              type="date"
              value={draft.testDate}
              onChange={(e) => setDraft((d) => ({ ...d, testDate: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">สายการผลิต (Line)</label>
            <select
              value={draft.lineId}
              onChange={(e) => setDraft((d) => ({ ...d, lineId: e.target.value }))}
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
              value={draft.partNumber}
              onChange={(e) => setDraft((d) => ({ ...d, partNumber: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              {partNumbers.map((p) => (
                <option key={p.id} value={p.code}>{p.code}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">รุ่นกล้อง (Camera Model)</label>
            <input
              type="text"
              value={draft.cameraModel}
              onChange={(e) => setDraft((d) => ({ ...d, cameraModel: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">เวอร์ชันโมเดล AI</label>
            <input
              type="text"
              value={draft.aiModelVersion}
              onChange={(e) => setDraft((d) => ({ ...d, aiModelVersion: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">
              ผู้ทดสอบ (Tester Name) *
            </label>
            <input
              type="text"
              value={draft.testerName}
              placeholder="ระบุชื่อผู้ทดสอบ"
              onChange={(e) => setDraft((d) => ({ ...d, testerName: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">ผู้ทวนสอบ (Reviewer Name)</label>
            <input
              type="text"
              value={draft.reviewerName}
              placeholder="ระบุชื่อวิศวกรผู้ทวนสอบ"
              onChange={(e) => setDraft((d) => ({ ...d, reviewerName: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-slate-600 dark:text-slate-400 mb-1">ความเห็นเพิ่มเติม (Comments)</label>
            <input
              type="text"
              value={draft.comments}
              onChange={(e) => setDraft((d) => ({ ...d, comments: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-slate-600 dark:text-slate-400 mb-1">
              หลักฐานแนบ / รหัสเอกสารอ้างอิง (Evidence Attachment)
            </label>
            <input
              type="text"
              value={draft.evidenceAttachment}
              placeholder="เช่น ลิงก์โฟลเดอร์ภาพ Golden Sample หรือรหัสใบงาน"
              onChange={(e) => setDraft((d) => ({ ...d, evidenceAttachment: e.target.value }))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>
      </div>

      {/* Saved Checklists Selector & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
          {(
            [
              { id: 'ALL', label: `ทั้งหมด (${draft.items.length})` },
              { id: 'FAIL', label: `ไม่ผ่าน FAIL (${summary.failedCount})` },
              { id: 'PENDING', label: `รอตรวจ PENDING (${summary.pendingCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterView(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterView === tab.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {savedList.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">โหลดใบที่บันทึกไว้:</span>
            <select
              value={draft.id}
              onChange={(e) => {
                const found = savedList.find((c) => c.id === e.target.value);
                if (found) setDraft(found);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="">-- เลือกรายการเก่าเพื่อดู/แก้ไข --</option>
              {savedList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.testDate} · {c.lineId} · {c.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Checklist Categories A–J */}
      <div className="space-y-4">
        {groupedCategories.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500">
            ไม่มีรายการในตัวกรองที่เลือก
          </div>
        ) : (
          groupedCategories.map((grp) => (
            <div
              key={grp.category}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {grp.title}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {grp.items.map((item) => (
                  <div key={item.code} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400">
                            {item.code}
                          </span>
                          <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            {item.titleTh}
                          </span>
                          {item.criticalSafety && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-400">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Critical Safety
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.titleEn}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {(['PASS', 'FAIL', 'PENDING', 'N/A'] as ChecklistItemStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => updateItem(item.code, { status: st })}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                              item.status === st
                                ? st === 'PASS'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : st === 'FAIL'
                                  ? 'bg-red-600 text-white border-red-600'
                                  : st === 'PENDING'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-slate-600 text-white border-slate-600'
                                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={item.comment}
                        onChange={(e) => updateItem(item.code, { comment: e.target.value })}
                        placeholder="ความเห็น / หมายเหตุข้อนี้..."
                        className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50"
                      />
                      <input
                        type="text"
                        value={item.evidenceNote}
                        onChange={(e) => updateItem(item.code, { evidenceNote: e.target.value })}
                        placeholder="อ้างอิงหลักฐาน / ผลทดสอบ..."
                        className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
