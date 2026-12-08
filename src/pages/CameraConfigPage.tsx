import React, { useState } from 'react';
import { Camera, Plus, Save, Video } from 'lucide-react';
import { useCamera } from '../hooks/useCamera';
import { apiClient } from '../services/apiClient';
import type { CameraConfiguration, ProductionLine } from '../types/vision';

interface CameraConfigPageProps {
  cameras: CameraConfiguration[];
  productionLines: ProductionLine[];
  onCamerasUpdated: (cameras: CameraConfiguration[]) => void;
}

export function CameraConfigPage({
  cameras,
  productionLines,
  onCamerasUpdated,
}: CameraConfigPageProps) {
  const testCam = useCamera();
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<CameraConfiguration['type']>('ip_rtsp');
  const [newRtsp, setNewRtsp] = useState('rtsp://192.168.10.50:554/stream1');
  const [newBridge, setNewBridge] = useState('');
  const [newLine, setNewLine] = useState('HE1');
  const [rtspNotice, setRtspNotice] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const handleAddCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!newName.trim()) {
      setFormErr('กรุณาระบุชื่อกล้อง');
      return;
    }
    try {
      const updated = await apiClient.createCamera({
        name: newName.trim(),
        type: newType,
        rtspUrl: newType === 'usb_webcam' ? '' : newRtsp,
        bridgeStreamUrl: newType === 'usb_webcam' ? '' : newBridge,
        lineId: newLine,
        assignedModule: 'shared',
      });
      onCamerasUpdated(updated);
      setNewName('');
      setNewBridge('');
      setRtspNotice(`เพิ่มกล้อง "${newName.trim()}" ลงฐานข้อมูลเรียบร้อยแล้ว`);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'เพิ่มกล้องไม่สำเร็จ');
    }
  };

  const handleTestRtsp = async (cam: CameraConfiguration) => {
    try {
      const res = await apiClient.checkRtspCamera({
        rtspUrl: cam.rtspUrl,
        bridgeStreamUrl: cam.bridgeStreamUrl,
      });
      setRtspNotice(res.message);
    } catch (err) {
      setRtspNotice(err instanceof Error ? err.message : 'ตรวจสอบ RTSP ล้มเหลว');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          ตั้งค่าและทดสอบกล้อง (Camera Configuration)
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          รองรับกล้อง USB Webcam ผ่าน Browser MediaDevices API และส่วนเชื่อมต่อ IP/RTSP/Industrial Camera ผ่าน Media Bridge บนเซิร์ฟเวอร์
        </p>
      </div>

      {/* Live Browser MediaDevices Tester */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Camera className="w-4 h-4 text-blue-600" />
            <span>ทดสอบกล้อง USB / Webcam ในเบราว์เซอร์ (MediaDevices API)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => testCam.requestPermissionAndRefresh()}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              ขอสิทธิ์และค้นหากล้อง USB
            </button>
            {testCam.status !== 'streaming' ? (
              <button
                type="button"
                onClick={() => testCam.startCamera()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                <Video className="w-3.5 h-3.5" />
                <span>เริ่มทดสอบภาพสด</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => testCam.stopCamera()}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
              >
                หยุดกล้อง
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div className="aspect-video bg-slate-950 rounded-lg overflow-hidden border border-slate-800 flex items-center justify-center">
            <video
              ref={testCam.videoRef}
              muted
              playsInline
              className={`w-full h-full object-contain ${
                testCam.status === 'streaming' ? 'block' : 'hidden'
              }`}
            />
            {testCam.status !== 'streaming' && (
              <span className="text-xs text-slate-400 px-4 text-center">
                {testCam.errorMessage || 'กด "ขอสิทธิ์และค้นหากล้อง USB" แล้วกด "เริ่มทดสอบภาพสด"'}
              </span>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              อุปกรณ์กล้องที่พบในระบบ ({testCam.devices.length})
            </div>
            {testCam.devices.length === 0 ? (
              <div className="text-slate-500 dark:text-slate-400">
                ยังไม่มีรายการกล้อง (กรุณาอนุญาตสิทธิ์กล้อง หรือต่อสาย USB Webcam)
              </div>
            ) : (
              <ul className="space-y-1">
                {testCam.devices.map((d) => (
                  <li
                    key={d.deviceId}
                    className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{d.label}</span>
                    <button
                      type="button"
                      onClick={() => {
                        testCam.setSelectedDeviceId(d.deviceId);
                        testCam.startCamera(d.deviceId);
                      }}
                      className="text-blue-600 dark:text-blue-400 font-medium shrink-0"
                    >
                      เลือกใช้
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {testCam.streamResolution && (
              <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                ความละเอียดปัจจุบัน: {testCam.streamResolution.width} × {testCam.streamResolution.height} px
              </div>
            )}
          </div>
        </div>
      </div>

      {/* IP / RTSP & Industrial Camera Notice */}
      <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl p-4 text-xs text-blue-900 dark:text-blue-200 space-y-1">
        <div className="font-semibold">
          ข้อกำหนดทางเทคนิคสำหรับกล้อง IP / RTSP และกล้องอุตสาหกรรม (GigE Vision)
        </div>
        <div>
          เว็บเบราว์เซอร์ทั่วไปไม่สามารถเปิดสตรีม <code>rtsp://</code> ได้โดยตรง หากใช้กล้อง IP/RTSP ในสายผลิต HE1–HE5 ต้องรัน Media Bridge (เช่น MediaMTX หรือ FFmpeg RTSP-to-WebRTC/HLS/MJPEG) บนเซิร์ฟเวอร์ภายในโรงงาน แล้วกรอก URL ของ Bridge ลงในช่อง Bridge Stream URL ด้านล่าง
        </div>
      </div>

      {rtspNotice && (
        <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 text-xs">
          {rtspNotice}
        </div>
      )}

      {/* Registered Cameras */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          รายการกล้องที่ลงทะเบียนไว้ ({cameras.length})
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {cameras.map((cam) => (
            <div key={cam.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 min-w-0">
                <div className="font-semibold text-slate-900 dark:text-slate-100">{cam.name}</div>
                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {cam.type} · Line {cam.lineId} · {cam.resolutionWidth}×{cam.resolutionHeight}@{cam.fps}fps · {cam.status}
                </div>
                {cam.rtspUrl && (
                  <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    RTSP: {cam.rtspUrl}
                  </div>
                )}
              </div>
              {cam.type === 'ip_rtsp' && (
                <button
                  type="button"
                  onClick={() => handleTestRtsp(cam)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  ตรวจสอบสถานะ RTSP/Bridge
                </button>
              )}
            </div>
          ))}
        </div>

        {formErr && (
          <div role="alert" className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {formErr}
          </div>
        )}

        <form onSubmit={handleAddCamera} className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-6 gap-2 text-xs">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="ชื่อกล้องใหม่..."
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value as CameraConfiguration['type'])}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="usb_webcam">USB Webcam</option>
            <option value="ip_rtsp">IP / RTSP Camera</option>
            <option value="industrial_gige">Industrial GigE (via Bridge)</option>
          </select>
          <input
            type="text"
            value={newRtsp}
            disabled={newType === 'usb_webcam'}
            onChange={(e) => setNewRtsp(e.target.value)}
            placeholder="rtsp://192.168.x.x:554/stream1"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono disabled:opacity-40"
          />
          <input
            type="text"
            value={newBridge}
            disabled={newType === 'usb_webcam'}
            onChange={(e) => setNewBridge(e.target.value)}
            placeholder="Bridge URL (HLS/MJPEG/WebRTC)"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono disabled:opacity-40"
          />
          <select
            value={newLine}
            onChange={(e) => setNewLine(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            {productionLines.map((l) => (
              <option key={l.id} value={l.id}>{l.id}</option>
            ))}
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>เพิ่มกล้อง</span>
          </button>
        </form>
      </div>
    </div>
  );
}
