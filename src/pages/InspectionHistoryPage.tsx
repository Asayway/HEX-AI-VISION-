import React, { useCallback, useEffect, useState } from 'react';
import { Download, Eye, Search, Trash2, X } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { apiClient } from '../services/apiClient';
import type { InspectionRecord, ModuleSlug, ProductionLine } from '../types/vision';
import { escapeCsvCell } from '../utils/checklistLogic';

interface InspectionHistoryPageProps {
  productionLines: ProductionLine[];
}

export function InspectionHistoryPage({ productionLines }: InspectionHistoryPageProps) {
  const [records, setRecords] = useState<InspectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lineId, setLineId] = useState('ALL');
  const [moduleSlug, setModuleSlug] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<InspectionRecord | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const rows = await apiClient.getRecords({ lineId, moduleSlug, status, search, limit: 200 });
      setRecords(rows);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถโหลดประวัติการตรวจสอบได้');
    } finally {
      setLoading(false);
    }
  }, [lineId, moduleSlug, status, search]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const handleOpenDetail = async (rec: InspectionRecord) => {
    setSelectedRecord(rec);
    setSelectedImage(null);
    if (rec.imageRef) {
      try {
        const img = await apiClient.getRecordImage(rec.id);
        setSelectedImage(img.imageDataUrl);
      } catch {
        setSelectedImage(null);
      }
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      await apiClient.deleteRecord(id);
      if (selectedRecord?.id === id) setSelectedRecord(null);
      await loadRecords();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ลบรายการไม่สำเร็จ');
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Inspection ID',
      'Date/Time',
      'Line',
      'Part Number',
      'Module',
      'Result',
      'Defect Type',
      'Confidence',
      'AI Model Version',
      'Operator',
      'Processing Time (ms)',
    ];
    const rows = records.map((r) =>
      [
        r.inspectionCode,
        r.createdAt,
        r.lineId,
        r.partNumber,
        r.moduleSlug,
        r.result,
        r.defectType,
        r.confidence !== null ? `${(r.confidence * 100).toFixed(1)}%` : 'N/A',
        r.aiModelVersion,
        r.operatorName,
        r.processingTimeMs,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    const csv = `\uFEFF${[header.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inspection-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
            ประวัติการตรวจสอบคุณภาพ (Inspection History)
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            บันทึกผลการตรวจสอบทั้งหมดจากฐานข้อมูล SQLite พร้อมภาพถ่ายและผู้ปฏิบัติงาน
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={records.length === 0}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[42px] sm:min-h-0 w-full sm:w-auto text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>ส่งออก CSV ({records.length})</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหา Part Number / ID / ผู้ตรวจ..."
            className="w-full pl-8 pr-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>
        <select
          value={lineId}
          onChange={(e) => setLineId(e.target.value)}
          className="px-2.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="ALL">ทุกสายการผลิต (HE1–HE5)</option>
          {productionLines.map((l) => (
            <option key={l.id} value={l.id}>{l.id}</option>
          ))}
        </select>
        <select
          value={moduleSlug}
          onChange={(e) => setModuleSlug(e.target.value)}
          className="px-2.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="ALL">ทุกโมดูลตรวจสอบ</option>
          {(
            [
              ['fin-damage', 'Fin Damage'],
              ['tube-position', 'Tube Position'],
              ['return-bend', 'Return Bend'],
              ['tube-end-dent', 'Tube End Dent'],
              ['pallet-counting', 'Pallet Counting'],
            ] as Array<[ModuleSlug, string]>
          ).map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-2.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="ALL">ทุกสถานะ</option>
          <option value="OK">OK</option>
          <option value="NG">NG</option>
          <option value="REVIEW">REVIEW</option>
          <option value="ERROR">ERROR</option>
          <option value="HOLD">HOLD</option>
        </select>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div role="alert" className="p-3 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300 text-xs">
          {errorMsg}
        </div>
      )}

      {/* Records List (Cards on Mobile, Table on Tablet/Desktop) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">กำลังโหลดข้อมูล...</div>
        ) : records.length === 0 ? (
          <div className="p-8 sm:p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            ยังไม่มีบันทึกผลการตรวจสอบในฐานข้อมูลที่ตรงกับเงื่อนไข
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {records.map((r) => (
                <div key={r.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {r.inspectionCode}
                      </div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {new Date(r.createdAt).toLocaleString('th-TH')}
                      </div>
                    </div>
                    <StatusBadge status={r.result} size="sm" />
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                    <div>
                      สาย/รุ่น: <span className="font-mono font-medium">{r.lineId} · {r.partNumber}</span>
                    </div>
                    <div className="truncate">
                      โมดูล: <span className="font-medium">{r.moduleSlug}</span>
                    </div>
                    <div className="col-span-2 truncate">
                      ความผิดปกติ: <span className="text-slate-900 dark:text-slate-100">{r.defectType || '—'}</span>
                    </div>
                    <div>
                      ผู้ตรวจ: <span className="font-medium">{r.operatorName}</span>
                    </div>
                    <div className="font-mono tabular-nums text-right text-slate-500">
                      {r.confidence !== null ? `${(r.confidence * 100).toFixed(1)}% · ` : ''}
                      {r.processingTimeMs.toFixed(0)} ms
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(r)}
                      aria-label={`ดูรายละเอียด ${r.inspectionCode}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[40px] rounded-lg border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>ดูรายละเอียด</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(r.id)}
                      aria-label={`ลบรายการ ${r.inspectionCode}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[40px] rounded-lg border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>ลบ</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-left text-slate-600 dark:text-slate-400">
                    <th className="px-3 py-2.5">Inspection ID</th>
                    <th className="px-3 py-2.5">วัน-เวลา</th>
                    <th className="px-3 py-2.5">Line</th>
                    <th className="px-3 py-2.5">Part Number</th>
                    <th className="px-3 py-2.5">Module</th>
                    <th className="px-3 py-2.5">Result</th>
                    <th className="px-3 py-2.5">Defect Type</th>
                    <th className="px-3 py-2.5 text-right">Confidence</th>
                    <th className="px-3 py-2.5">AI Model</th>
                    <th className="px-3 py-2.5">Operator</th>
                    <th className="px-3 py-2.5 text-right">Time</th>
                    <th className="px-3 py-2.5 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {records.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono text-[11px]">{r.inspectionCode}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-[11px] whitespace-nowrap">
                        {new Date(r.createdAt).toLocaleString('th-TH')}
                      </td>
                      <td className="px-3 py-2 font-mono">{r.lineId}</td>
                      <td className="px-3 py-2 font-mono">{r.partNumber}</td>
                      <td className="px-3 py-2">{r.moduleSlug}</td>
                      <td className="px-3 py-2">
                        <StatusBadge status={r.result} size="sm" />
                      </td>
                      <td className="px-3 py-2 max-w-[180px] truncate">{r.defectType}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right">
                        {r.confidence !== null ? `${(r.confidence * 100).toFixed(1)}%` : 'N/A'}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">{r.aiModelVersion}</td>
                      <td className="px-3 py-2">{r.operatorName}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right">
                        {r.processingTimeMs.toFixed(0)} ms
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenDetail(r)}
                          aria-label={`ดูรายละเอียด ${r.inspectionCode}`}
                          className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded mr-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(r.id)}
                          aria-label={`ลบรายการ ${r.inspectionCode}`}
                          className="p-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Detail Modal */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                {selectedRecord.inspectionCode}
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่างรายละเอียด"
                onClick={() => setSelectedRecord(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedImage ? (
              <div className="aspect-video bg-slate-950 rounded-lg overflow-hidden">
                <img
                  src={selectedImage}
                  alt={selectedRecord.inspectionCode}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                ไม่มีภาพประกอบที่บันทึกไว้สำหรับรายการนี้
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>สายผลิต: {selectedRecord.lineId}</div>
              <div>Part Number: {selectedRecord.partNumber}</div>
              <div>โมดูล: {selectedRecord.moduleSlug}</div>
              <div>สถานะ: {selectedRecord.result}</div>
              <div>ความผิดปกติ: {selectedRecord.defectType}</div>
              <div>ผู้ตรวจ: {selectedRecord.operatorName}</div>
              <div className="col-span-2">หมายเหตุ: {selectedRecord.notes || '—'}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
