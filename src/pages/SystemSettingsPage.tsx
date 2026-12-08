import React, { useEffect, useState } from 'react';
import { Lock, Plus, Server, ShieldAlert, Trash2 } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type { AuditLogEntry, PartNumber, ProductionLine } from '../types/vision';

interface SystemSettingsPageProps {
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  onPartNumbersUpdated: (parts: PartNumber[]) => void;
}

export function SystemSettingsPage({
  productionLines,
  partNumbers,
  onPartNumbersUpdated,
}: SystemSettingsPageProps) {
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [series, setSeries] = useState('Series 4000');
  const [tubeType, setTubeType] = useState('Copper 9.52mm');
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(12);
  const [palletQty, setPalletQty] = useState(24);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    apiClient.getAuditLogs().then(setAuditLogs).catch(() => {});
  }, []);

  const handleAddPart = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    if (!code.trim() || !name.trim()) {
      setErrMsg('กรุณากรอกรหัส Part Number และชื่อรุ่น');
      return;
    }
    try {
      const updated = await apiClient.createPartNumber({
        code: code.trim(),
        name: name.trim(),
        modelSeries: series,
        tubeType,
        tubeRows: rows,
        tubeCols: cols,
        palletTargetQty: palletQty,
      });
      onPartNumbersUpdated(updated);
      setCode('');
      setName('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'เพิ่ม Part Number ไม่สำเร็จ');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          ตั้งค่าระบบ คู่มือการติดตั้ง และความปลอดภัย (System Settings &amp; Deployment)
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          จัดการรหัสชิ้นงาน (Part Numbers) · สายการผลิต HE1–HE5 · ความปลอดภัย PLC · คู่มือรันบนเซิร์ฟเวอร์ภายในองค์กร
        </p>
      </div>

      {/* PLC Safety Lock Banner */}
      <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl p-4 flex items-start gap-3">
        <Lock className="w-5 h-5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
        <div className="text-xs space-y-1 text-amber-900 dark:text-amber-200">
          <div className="font-semibold">
            PLC Automatic Reject Integration: LOCKED / DISABLED (สงวนไว้สำหรับการพัฒนาที่ได้รับอนุญาตในอนาคต)
          </div>
          <div>
            เพื่อความปลอดภัยในสายการผลิต ระบบปัจจุบันไม่ส่งคำสั่งคัดแยกชิ้นงานอัตโนมัติไปยัง PLC โดยเด็ดขาด หากเกิดข้อผิดพลาด (กล้องหลุด, ไม่มีโมเดล AI, คาลิเบรตไม่สมบูรณ์) ระบบจะแจ้งเตือน REVIEW / HOLD / ERROR เท่านั้น
          </div>
        </div>
      </div>

      {/* Part Numbers Management */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          ฐานข้อมูลรหัสชิ้นงาน Heat Exchanger (Part Numbers)
        </h2>

        {errMsg && (
          <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {errMsg}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                <th className="py-2 pr-3">Part Number</th>
                <th className="py-2 pr-3">ชื่อรุ่น</th>
                <th className="py-2 pr-3">ชนิดท่อ</th>
                <th className="py-2 pr-3 text-right">Rows × Cols</th>
                <th className="py-2 pr-3 text-right">Pallet Target</th>
                <th className="py-2 text-right">ลบ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {partNumbers.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 font-mono font-semibold">{p.code}</td>
                  <td className="py-2 pr-3">{p.name}</td>
                  <td className="py-2 pr-3">{p.tubeType}</td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-right">
                    {p.tubeRows} × {p.tubeCols}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-right">{p.palletTargetQty}</td>
                  <td className="py-2 text-right">
                    <button
                      type="button"
                      aria-label={`ลบ ${p.code}`}
                      onClick={async () => {
                        setErrMsg(null);
                        try {
                          const next = await apiClient.deletePartNumber(p.id);
                          onPartNumbersUpdated(next);
                        } catch (err) {
                          setErrMsg(err instanceof Error ? err.message : 'ลบ Part Number ไม่สำเร็จ');
                        }
                      }}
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

        <form onSubmit={handleAddPart} className="grid grid-cols-1 sm:grid-cols-6 gap-2 pt-2 text-xs">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Part Code (เช่น HE-7000)"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
          />
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ชื่อรุ่น Heat Exchanger"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 sm:col-span-2"
          />
          <input
            type="text"
            value={tubeType}
            onChange={(e) => setTubeType(e.target.value)}
            placeholder="ชนิดท่อ"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <input
            type="number"
            min="1"
            value={palletQty}
            onChange={(e) => setPalletQty(Number(e.target.value))}
            placeholder="Pallet Qty"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>เพิ่ม Part</span>
          </button>
        </form>
      </div>

      {/* Production Lines */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          สายการผลิตที่รองรับ (Production Lines HE1–HE5)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
          {productionLines.map((l) => (
            <div key={l.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70">
              <div className="font-mono font-bold text-slate-900 dark:text-slate-100">{l.id}</div>
              <div className="font-medium text-slate-700 dark:text-slate-300 mt-0.5">{l.name}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{l.description}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Deployment & Internal Server Guide */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <Server className="w-4 h-4 text-blue-600" />
          <span>คู่มือการติดตั้งและเชื่อมต่อใช้งานจริง (Deployment &amp; Integration Guide)</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 dark:text-slate-300">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100">1. การรันบนเครื่องพัฒนา (Running Locally)</div>
            <pre className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950 font-mono text-[11px] overflow-x-auto">
{`npm install
npm run test
npm run dev   # เปิดที่ http://localhost:3000`}
            </pre>
            <div className="font-semibold text-slate-900 dark:text-slate-100 pt-1">2. การเชื่อมต่อกล้อง Webcam และกล้องอุตสาหกรรม</div>
            <p>
              ใช้ USB Webcam ผ่าน Browser MediaDevices API (ต้องเปิดผ่าน HTTPS หรือ localhost) สำหรับกล้อง IP/RTSP ให้ติดตั้ง MediaMTX บนเซิร์ฟเวอร์ภายในเพื่อแปลง RTSP เป็น WebRTC/HLS/MJPEG
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100">3. การเชื่อมต่อ Python AI Service (FastAPI/YOLO/OpenCV)</div>
            <pre className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-950 font-mono text-[11px] overflow-x-auto">
{`cd python_ai_engine
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000`}
            </pre>
            <div className="font-semibold text-slate-900 dark:text-slate-100 pt-1">4. การนำขึ้น Internal Company Server &amp; PostgreSQL</div>
            <p>
              Build ด้วย <code>npm run build</code> และรัน <code>npm start</code> บนเซิร์ฟเวอร์ภายใน กำหนดค่า <code>INTERNAL_AI_ALLOWLIST</code> ใน <code>.env</code> และใช้สคริปต์ <code>db/postgres_schema.sql</code> เมื่อย้ายจาก SQLite ไปยัง PostgreSQL
            </p>
          </div>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <ShieldAlert className="w-4 h-4 text-blue-600" />
          <span>บันทึกเหตุการณ์ระบบ (System Audit Logs)</span>
        </div>
        {auditLogs.length === 0 ? (
          <div className="text-xs text-slate-500">ยังไม่มีบันทึก Audit Log</div>
        ) : (
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {auditLogs.slice(0, 30).map((log) => (
              <div key={log.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-[11px]">
                  <span className="font-semibold">{log.action}</span> · {log.entityType} ({log.entityId}) · {log.details}
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {log.actor} · {new Date(log.createdAt).toLocaleString('th-TH')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
