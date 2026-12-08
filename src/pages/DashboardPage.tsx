import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, Filter, RefreshCw, ScanLine } from 'lucide-react';
import type {
  DashboardSummary,
  ModuleSlug,
  NavPageId,
  PartNumber,
  ProductionLine,
} from '../types/vision';
import { apiClient } from '../services/apiClient';

interface DashboardPageProps {
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  onNavigate: (page: NavPageId) => void;
}

const MODULE_LABELS: Record<ModuleSlug, string> = {
  'fin-damage': 'Fin Damage',
  'tube-position': 'Tube Position',
  'return-bend': 'Return Bend',
  'tube-end-dent': 'Tube End Dent',
  'pallet-counting': 'Pallet Counting',
};

export function DashboardPage({
  productionLines,
  partNumbers,
  onNavigate,
}: DashboardPageProps) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [lineId, setLineId] = useState('ALL');
  const [partNumber, setPartNumber] = useState('ALL');
  const [moduleSlug, setModuleSlug] = useState('ALL');
  const [status, setStatus] = useState('ALL');

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const activeFilterCount = [
    Boolean(dateFrom),
    Boolean(dateTo),
    lineId !== 'ALL',
    partNumber !== 'ALL',
    moduleSlug !== 'ALL',
    status !== 'ALL',
  ].filter(Boolean).length;

  const fetchSummary = useCallback(async () => {
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError('ช่วงวันที่ไม่ถูกต้อง: "ตั้งแต่วันที่" ต้องไม่มากกว่า "ถึงวันที่"');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getDashboard({
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        lineId,
        partNumber,
        moduleSlug,
        status,
      });
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดข้อมูลแดชบอร์ดล้มเหลว');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, lineId, partNumber, moduleSlug, status]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setLineId('ALL');
    setPartNumber('ALL');
    setModuleSlug('ALL');
    setStatus('ALL');
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
            แดชบอร์ดภาพรวมการตรวจสอบคุณภาพ (Main Dashboard)
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            สถิติจริงจากฐานข้อมูลการตรวจสอบสายการผลิต HE1–HE5 (ไม่มีข้อมูลจำลอง)
          </p>
        </div>
        <button
          type="button"
          onClick={fetchSummary}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[42px] sm:min-h-0 w-full sm:w-auto text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>รีเฟรชข้อมูล</span>
        </button>
      </div>

      {/* Filters Bar (Collapsed by default on phones so KPI cards appear immediately) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
        <div className={`flex items-center justify-between gap-2 ${mobileFiltersOpen ? 'mb-3' : 'sm:mb-3'}`}>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Filter className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>
              ตัวกรองข้อมูล (Filters)
              {activeFilterCount > 0 ? ` · ${activeFilterCount} รายการ` : ''}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline min-h-[36px] sm:min-h-0"
              >
                ล้างตัวกรอง
              </button>
            )}
            {activeFilterCount === 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="hidden sm:inline text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                ล้างตัวกรอง
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              aria-expanded={mobileFiltersOpen}
              className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span>{mobileFiltersOpen ? 'ซ่อน' : 'เลือกตัวกรอง'}</span>
              {mobileFiltersOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        <div
          className={`${mobileFiltersOpen ? 'grid' : 'hidden sm:grid'} grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5`}
        >
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              ตั้งแต่วันที่
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              ถึงวันที่
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              สายการผลิต (Line)
            </label>
            <select
              value={lineId}
              onChange={(e) => setLineId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">ทุกสายการผลิต (HE1–HE5)</option>
              {productionLines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id} — {l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              รหัสสินค้า (Part Number)
            </label>
            <select
              value={partNumber}
              onChange={(e) => setPartNumber(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">ทุก Part Number</option>
              {partNumbers.map((p) => (
                <option key={p.id} value={p.code}>
                  {p.code}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              โมดูลตรวจสอบ (Module)
            </label>
            <select
              value={moduleSlug}
              onChange={(e) => setModuleSlug(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">ทุกโมดูล (5 โมดูล)</option>
              {(Object.keys(MODULE_LABELS) as ModuleSlug[]).map((slug) => (
                <option key={slug} value={slug}>
                  {MODULE_LABELS[slug]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              สถานะผลตรวจ (Status)
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">ทุกสถานะ</option>
              <option value="OK">OK</option>
              <option value="NG">NG</option>
              <option value="REVIEW">REVIEW</option>
              <option value="ERROR">ERROR</option>
              <option value="HOLD">HOLD</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300 text-xs">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">จำนวนตรวจทั้งหมด</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {loading ? '—' : summary?.totalInspections ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Total Inspections</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">จำนวน OK</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {loading ? '—' : summary?.okCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">OK Quantity</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-red-700 dark:text-red-400 font-medium">จำนวน NG</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400 mt-1">
            {loading ? '—' : summary?.ngCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">NG Quantity</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">รอตรวจสอบ (REVIEW)</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {loading ? '—' : summary?.reviewCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">REVIEW Quantity</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">อัตราผ่าน (Yield %)</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {loading || summary?.yieldPercentage === null || summary?.yieldPercentage === undefined
              ? '—'
              : `${summary.yieldPercentage}%`}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">OK / (OK+NG)</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">อัตราของเสีย (Defect %)</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {loading || summary?.defectRate === null || summary?.defectRate === undefined
              ? '—'
              : `${summary.defectRate}%`}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Defect Rate</div>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">เวลาเฉลี่ยต่อชิ้น</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {loading || summary?.avgProcessingTimeMs === null || summary?.avgProcessingTimeMs === undefined
              ? '—'
              : `${summary.avgProcessingTimeMs} ms`}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Avg Inspection Time</div>
        </div>
      </div>

      {/* Empty State or Real Charts */}
      {!loading && summary && summary.totalInspections === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <BarChart3 className="w-10 h-10 mx-auto text-slate-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            ยังไม่มีข้อมูลผลการตรวจสอบที่บันทึกในฐานข้อมูล
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            ระบบจะไม่สร้างสถิติการผลิตปลอมหรือตัวเลขจำลอง กราฟแนวโน้มรายวัน ประเภทความผิดปกติ และสถิติสายผลิต HE1–HE5 จะแสดงผลทันทีเมื่อมีการบันทึกผลการตรวจสอบจริงจากโมดูลต่าง ๆ
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('fin-damage')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>เริ่มตรวจสอบที่โมดูล Fin Damage</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pre-trial-checklist')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              เปิดเช็กลิสต์ก่อนทดลองงานจริง
            </button>
          </div>
        </div>
      ) : (
        summary && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. Daily Inspection Trend */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  แนวโน้มการตรวจสอบรายวัน (Daily Inspection Trend)
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  OK / NG / REVIEW
                </span>
              </div>
              <div className="space-y-2">
                {summary.dailyTrend.map((d) => {
                  const total = d.ok + d.ng + d.review || 1;
                  return (
                    <div key={d.date} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="text-slate-700 dark:text-slate-300">{d.date}</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          OK: {d.ok} · NG: {d.ng} · REV: {d.review}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 flex">
                        <div className="bg-emerald-600" style={{ width: `${(d.ok / total) * 100}%` }} />
                        <div className="bg-red-600" style={{ width: `${(d.ng / total) * 100}%` }} />
                        <div className="bg-amber-500" style={{ width: `${(d.review / total) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Defect Classification */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                การจำแนกประเภทความผิดปกติ (Defect Classification)
              </h2>
              {summary.defectClassification.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  ยังไม่พบรายการความผิดปกติ (NG/Defect) ในช่วงที่เลือก
                </div>
              ) : (
                <div className="space-y-2.5">
                  {summary.defectClassification.map((item) => {
                    const max = summary.defectClassification[0]?.count || 1;
                    return (
                      <div key={item.defectType} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-700 dark:text-slate-300">{item.defectType}</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-red-600 rounded-full"
                            style={{ width: `${(item.count / max) * 100}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Results by Line (HE1-HE5) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ผลการตรวจสอบแยกตามสายการผลิต (HE1–HE5)
              </h2>
              <div className="space-y-2.5">
                {summary.byLine.map((row) => (
                  <div key={row.lineId} className="space-y-1">
                    <div className="flex justify-between text-xs font-mono tabular-nums">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{row.lineId}</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        รวม {row.total} (OK {row.ok} / NG {row.ng} / REV {row.review})
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                      <div className="bg-emerald-600" style={{ width: `${(row.ok / (row.total || 1)) * 100}%` }} />
                      <div className="bg-red-600" style={{ width: `${(row.ng / (row.total || 1)) * 100}%` }} />
                      <div className="bg-amber-500" style={{ width: `${(row.review / (row.total || 1)) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 4. Results by Module */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ผลการตรวจสอบแยกตามโมดูล (By Inspection Module)
              </h2>
              <div className="space-y-2.5">
                {summary.byModule.map((row) => (
                  <div key={row.moduleSlug} className="space-y-1">
                    <div className="flex justify-between text-xs font-mono tabular-nums">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {MODULE_LABELS[row.moduleSlug] || row.moduleSlug}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        รวม {row.total} (OK {row.ok} / NG {row.ng} / REV {row.review})
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                      <div className="bg-emerald-600" style={{ width: `${(row.ok / (row.total || 1)) * 100}%` }} />
                      <div className="bg-red-600" style={{ width: `${(row.ng / (row.total || 1)) * 100}%` }} />
                      <div className="bg-amber-500" style={{ width: `${(row.review / (row.total || 1)) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}
