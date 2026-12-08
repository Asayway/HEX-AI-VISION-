# Camera & Optical Setup Guide — HE AI VISION INSPECTION PRO

## 1. Browser Camera Permissions & Secure Context

1. **HTTPS Requirement**: Browser `navigator.mediaDevices.getUserMedia()` only functions on `https://` or `http://localhost` / `http://127.0.0.1`. Deploying over plain `http://192.168.x.x` on a factory LAN will cause browsers to block camera access unless wrapped behind an internal HTTPS reverse proxy (see `IT_DEPLOYMENT_GUIDE.md`).
2. **Server & App Permissions**:
   - `server.ts` sets `Permissions-Policy: camera=(self)`.
   - `metadata.json` declares `"requestFramePermissions": ["camera"]`.
3. **Permission & Disconnect Handling (`src/hooks/useCamera.ts`)**:
   - `NotAllowedError` / `PermissionDeniedError` -> `permission_denied` status with Thai troubleshooting guidance.
   - `NotFoundError` / `OverconstrainedError` -> `unavailable` status (placeholder `'cam-usb-default'` is normalized so real browsers fall back cleanly to enumerated hardware IDs).
   - `NotReadableError` -> warns that another process holds the camera lock.
   - Track `onended` (USB unplug) -> transitions immediately to `disconnected` and holds inspection instead of issuing `OK`.

---

## 2. USB Webcam Setup (Operational Today)

1. Connect the USB camera to the inspection station PC/tablet.
2. Open the target inspection module page (`Fin Damage`, `Tube Position`, `Return Bend`, `Tube End Dent`, or `Pallet Counting`).
3. Click **"ขอสิทธิ์ / รีเฟรชกล้อง"** to grant browser camera access and enumerate `videoinput` devices.
4. Select the desired camera from the dropdown (`localConfig.selectedCameraId` updates per module), click **"เปิดกล้อง (Start Camera)"**, and verify `1280 × 720` (or higher) live preview.
5. Drag across the viewport to define an independent **ROI (Region of Interest)** for that station, then click **"บันทึกค่าโมดูล"**.

---

## 3. IP / RTSP & Industrial GigE Cameras (Bridge Required)

Browsers **cannot** natively decode `rtsp://` or `rtsps://` streams.

- **Current Implemented State**:
  - `Camera Configuration` (`/api/cameras` and `POST /api/cameras/rtsp-check`) registers IP/RTSP profiles, validates `rtsp://` and `bridgeStreamUrl` (`http`/`https`/`ws`/`wss`), and enforces `requires_bridge` status when no bridge URL is provided.
  - `CameraWorkspace` currently renders MediaDevices `<video>` streams and uploaded image frames (`<img>`). Live RTSP-to-WebRTC/HLS/MJPEG playback inside `CameraWorkspace` must be wired when deploying an internal **MediaMTX** or **FFmpeg** bridge on the plant LAN.
- **Recommended Internal Bridge Pattern**:
  - Run **MediaMTX** on the factory server to pull `rtsp://<camera-ip>:554/stream1` on the OT VLAN and expose HTTPS WebRTC/HLS/MJPEG to the browser on the IT/station VLAN.

---

## 4. Station Optical, Lighting & Calibration Guidelines

- **Mounting & Lighting**: Use diffused industrial LED bar/ring lighting perpendicular to copper/aluminum fins to minimize specular glare. Avoid pitch-dark (`meanBrightness < 15`) or clipped white frames (`> 245`), which `analyzeRgbaImageQuality()` automatically rejects.
- **Tube Position Calibration (`mm`)**:
  - Click **"โหมด Calibrate"** on the `Tube Position` page, click two points across a known physical gauge or tube pitch (`C1` -> `C2`), enter the exact distance in millimeters (`Reference Distance mm`), and click **"คำนวณและตั้งค่า Scale"**.
  - Until `isCalibrated = true` with valid positive pixel/mm values, millimeter deviations are strictly hidden.
- **Return Bend Reference Registration**:
  - Capture or upload an approved Golden Coil for each `Part Number` and save it as the Master Reference before starting comparisons.
- **Tube End Dent Close-up**:
  - Use a macro/close-up lens angled straight onto tube ends and tune `Edge Sensitivity` while inspecting the real-time **Sobel Edge Overlay** before running AI circularity analysis.
