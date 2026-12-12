import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImageQualityMetrics, RoiBox } from '../types/vision';
import { analyzeRgbaImageQuality } from '../utils/inspectionLogic';

export type CameraConnectionStatus =
  | 'idle'
  | 'requesting'
  | 'streaming'
  | 'permission_denied'
  | 'disconnected'
  | 'unavailable'
  | 'unsupported'
  | 'error';

export interface CameraDeviceInfo {
  deviceId: string;
  label: string;
}

export interface CapturedFrame {
  dataUrl: string;
  width: number;
  height: number;
  source: 'webcam' | 'upload';
  capturedAt: string;
  quality: ImageQualityMetrics;
}

function normalizeHardwareDeviceId(id: string): string {
  if (!id || id === 'cam-usb-default') return '';
  return id;
}

export function useCamera(initialDeviceId = '') {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [devices, setDevices] = useState<CameraDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() =>
    normalizeHardwareDeviceId(initialDeviceId)
  );
  const [status, setStatus] = useState<CameraConnectionStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [streamResolution, setStreamResolution] = useState<{ width: number; height: number } | null>(null);
  const [capturedFrame, setCapturedFrame] = useState<CapturedFrame | null>(null);

  useEffect(() => {
    const norm = normalizeHardwareDeviceId(initialDeviceId);
    if (norm) {
      setSelectedDeviceId(norm);
    }
  }, [initialDeviceId]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamResolution(null);
    setStatus((prev) =>
      prev === 'disconnected' || prev === 'permission_denied' || prev === 'unsupported'
        ? prev
        : 'idle'
    );
  }, []);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      setStatus('unsupported');
      setErrorMessage('เบราว์เซอร์นี้ไม่รองรับ MediaDevices API สำหรับการเข้าถึงกล้อง');
      return [];
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = list
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `กล้อง USB / Webcam #${idx + 1}`,
        }));
      setDevices(videoInputs);
      if (videoInputs.length > 0) {
        const currentIsValid =
          selectedDeviceId && videoInputs.some((d) => d.deviceId === selectedDeviceId);
        if (!currentIsValid) {
          setSelectedDeviceId(videoInputs[0].deviceId);
        }
      } else if (selectedDeviceId) {
        setSelectedDeviceId('');
      }
      return videoInputs;
    } catch {
      return [];
    }
  }, [selectedDeviceId]);

  const requestPermissionAndRefresh = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatus('unsupported');
      setErrorMessage('เบราว์เซอร์ไม่รองรับการเปิดกล้อง (MediaDevices API Unsupported)');
      return false;
    }
    setStatus('requesting');
    setErrorMessage(null);
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      tempStream.getTracks().forEach((t) => t.stop());
      await refreshDevices();
      setStatus('idle');
      return true;
    } catch (err) {
      const domErr = err as DOMException;
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setStatus('permission_denied');
        setErrorMessage('ถูกปฏิเสธสิทธิ์เข้าถึงกล้อง (Permission Denied) — กรุณาอนุญาตการใช้กล้องในเบราว์เซอร์');
      } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
        setStatus('unavailable');
        setErrorMessage('ไม่พบกล้องเชื่อมต่ออยู่กับเครื่อง (Camera Unavailable / Not Found)');
      } else if (domErr?.name === 'NotReadableError' || domErr?.name === 'TrackStartError') {
        setStatus('unavailable');
        setErrorMessage('กล้องกำลังถูกใช้งานโดยโปรแกรมอื่น หรือไม่สามารถอ่านสัญญาณได้ (Camera In Use)');
      } else {
        setStatus('error');
        setErrorMessage(`ไม่สามารถขอสิทธิ์กล้องได้: ${domErr?.message || 'Unknown error'}`);
      }
      return false;
    }
  }, [refreshDevices]);

  const startCamera = useCallback(
    async (overrideDeviceId?: string) => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('unsupported');
        setErrorMessage('เบราว์เซอร์นี้ไม่รองรับ MediaDevices API สำหรับเปิดกล้อง');
        return false;
      }

      stopCamera();
      setStatus('requesting');
      setErrorMessage(null);

      const candidateId = normalizeHardwareDeviceId(overrideDeviceId ?? selectedDeviceId);
      const hasKnownMatch =
        candidateId.length > 0 &&
        (devices.length === 0 || devices.some((d) => d.deviceId === candidateId));

      try {
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: hasKnownMatch
            ? { deviceId: { exact: candidateId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } },
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            setStatus('disconnected');
            setErrorMessage('กล้องตัดการเชื่อมต่อกะทันหัน (Camera Disconnected) — ระบบเข้าสู่สถานะ HOLD เพื่อความปลอดภัย');
            streamRef.current = null;
          };
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          const settings = videoTrack?.getSettings();
          const w = videoRef.current.videoWidth || settings?.width || 1280;
          const h = videoRef.current.videoHeight || settings?.height || 720;
          setStreamResolution({ width: w, height: h });
        }

        await refreshDevices();
        setStatus('streaming');
        return true;
      } catch (err) {
        const domErr = err as DOMException;
        if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
          setStatus('permission_denied');
          setErrorMessage('ถูกปฏิเสธสิทธิ์เข้าถึงกล้อง (Permission Denied) — กรุณาอนุญาตการใช้กล้อง');
        } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'OverconstrainedError') {
          setStatus('unavailable');
          setErrorMessage('ไม่พบกล้องที่เลือก หรือความละเอียดที่กำหนดไม่รองรับ');
        } else if (domErr?.name === 'NotReadableError') {
          setStatus('unavailable');
          setErrorMessage('ไม่สามารถเปิดกล้องได้ กล้องอาจถูกใช้งานโดยแอปอื่นอยู่');
        } else {
          setStatus('error');
          setErrorMessage(`เกิดข้อผิดพลาดในการเปิดกล้อง: ${domErr?.message || 'Unknown error'}`);
        }
        return false;
      }
    },
    [devices, refreshDevices, selectedDeviceId, stopCamera]
  );

  const captureSnapshot = useCallback(
    (roi?: RoiBox | null): CapturedFrame | null => {
      const video = videoRef.current;
      if (!video || status !== 'streaming' || video.videoWidth === 0 || video.videoHeight === 0) {
        setErrorMessage('จับภาพไม่สำเร็จ (Image Capture Failure) — กล้องยังไม่ได้เปิดใช้งานหรือยังไม่มีภาพ');
        return null;
      }

      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setErrorMessage('ไม่สามารถสร้าง Canvas สำหรับจับภาพได้');
          return null;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const quality = analyzeRgbaImageQuality(imgData.data, canvas.width, canvas.height, roi);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const frame: CapturedFrame = {
          dataUrl,
          width: canvas.width,
          height: canvas.height,
          source: 'webcam',
          capturedAt: new Date().toISOString(),
          quality,
        };
        setCapturedFrame(frame);
        setErrorMessage(null);
        return frame;
      } catch (err) {
        setErrorMessage(
          `จับภาพล้มเหลว: ${err instanceof Error ? err.message : 'Capture Error'}`
        );
        return null;
      }
    },
    [status]
  );

  const loadImageFile = useCallback(
    (file: File, roi?: RoiBox | null): Promise<CapturedFrame | null> => {
      return new Promise((resolve) => {
        if (!file.type.startsWith('image/')) {
          setErrorMessage('ไฟล์ที่เลือกไม่ใช่ไฟล์รูปภาพที่รองรับ (PNG, JPG, WebP, BMP)');
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => {
          setErrorMessage('ไม่สามารถอ่านไฟล์รูปภาพได้');
          resolve(null);
        };
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const img = new Image();
          img.onerror = () => {
            setErrorMessage('ไฟล์รูปภาพเสียหายหรือไม่สามารถถอดรหัสภาพได้');
            resolve(null);
          };
          img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            let quality: ImageQualityMetrics = {
              meanBrightness: 0,
              contrastStdDev: 0,
              edgeDensity: 0,
              estimatedCircularity: null,
              qualityOk: false,
              qualityIssues: ['ไม่สามารถวิเคราะห์พิกเซลของภาพได้'],
            };
            let normalizedDataUrl = dataUrl;
            if (ctx) {
              ctx.drawImage(img, 0, 0);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              quality = analyzeRgbaImageQuality(imgData.data, canvas.width, canvas.height, roi);
              if (!/^data:image\/(png|jpeg|jpg);base64,/i.test(dataUrl)) {
                normalizedDataUrl = canvas.toDataURL('image/png');
              }
            }
            const frame: CapturedFrame = {
              dataUrl: normalizedDataUrl,
              width: img.naturalWidth,
              height: img.naturalHeight,
              source: 'upload',
              capturedAt: new Date().toISOString(),
              quality,
            };
            setCapturedFrame(frame);
            setErrorMessage(null);
            resolve(frame);
          };
          img.src = dataUrl;
        };
        reader.readAsDataURL(file);
      });
    },
    []
  );

  useEffect(() => {
    refreshDevices();
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
      const handleDeviceChange = () => {
        refreshDevices();
      };
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
        stopCamera();
      };
    }
    return () => stopCamera();
  }, [refreshDevices, stopCamera]);

  return {
    videoRef,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    status,
    errorMessage,
    setErrorMessage,
    streamResolution,
    capturedFrame,
    setCapturedFrame,
    requestPermissionAndRefresh,
    startCamera,
    stopCamera,
    captureSnapshot,
    loadImageFile,
    refreshDevices,
  };
}
