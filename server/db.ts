import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AIModelConfig,
  AuditLogEntry,
  CameraConfiguration,
  ChecklistItemRecord,
  DashboardSummary,
  InspectionRecord,
  ModuleConfig,
  ModuleSlug,
  PalletCountingRecord,
  PartNumber,
  ProductionLine,
  TrialChecklist,
} from '../src/types/vision';

const dbFilePath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || './data/he_vision.db');
fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });

export const db = new DatabaseSync(dbFilePath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS Users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      line_access TEXT NOT NULL DEFAULT 'HE1,HE2,HE3,HE4,HE5',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ProductionLines (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS PartNumbers (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      model_series TEXT NOT NULL,
      tube_rows INTEGER NOT NULL DEFAULT 2,
      tube_cols INTEGER NOT NULL DEFAULT 12,
      tube_type TEXT NOT NULL DEFAULT 'Copper 9.52mm',
      fin_pitch_mm REAL NOT NULL DEFAULT 1.8,
      pallet_target_qty INTEGER NOT NULL DEFAULT 24,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS InspectionModules (
      slug TEXT PRIMARY KEY,
      name_th TEXT NOT NULL,
      name_en TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS CameraConfigurations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      device_id TEXT NOT NULL DEFAULT '',
      rtsp_url TEXT NOT NULL DEFAULT '',
      bridge_stream_url TEXT NOT NULL DEFAULT '',
      resolution_width INTEGER NOT NULL DEFAULT 1280,
      resolution_height INTEGER NOT NULL DEFAULT 720,
      fps INTEGER NOT NULL DEFAULT 30,
      assigned_module TEXT NOT NULL DEFAULT 'shared',
      line_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'untested',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (line_id) REFERENCES ProductionLines(id)
    );

    CREATE TABLE IF NOT EXISTS AIModels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      module_slug TEXT NOT NULL,
      framework TEXT NOT NULL,
      version TEXT NOT NULL,
      endpoint_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      min_confidence REAL NOT NULL DEFAULT 0.75,
      validated_samples INTEGER NOT NULL DEFAULT 0,
      validated_accuracy REAL NULL,
      last_health_check TEXT NULL,
      last_health_message TEXT NULL,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (module_slug) REFERENCES InspectionModules(slug)
    );

    CREATE TABLE IF NOT EXISTS ModuleConfigurations (
      module_slug TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (module_slug) REFERENCES InspectionModules(slug)
    );

    CREATE TABLE IF NOT EXISTS InspectionRecords (
      id TEXT PRIMARY KEY,
      inspection_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      line_id TEXT NOT NULL,
      part_number TEXT NOT NULL,
      module_slug TEXT NOT NULL,
      result TEXT NOT NULL,
      defect_type TEXT NOT NULL DEFAULT 'None',
      confidence REAL NULL,
      ai_model_version TEXT NOT NULL DEFAULT 'NONE',
      image_ref TEXT NULL,
      operator_name TEXT NOT NULL,
      processing_time_ms REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      FOREIGN KEY (line_id) REFERENCES ProductionLines(id),
      FOREIGN KEY (module_slug) REFERENCES InspectionModules(slug)
    );

    CREATE TABLE IF NOT EXISTS InspectionImages (
      id TEXT PRIMARY KEY,
      inspection_id TEXT NOT NULL,
      image_data_url TEXT NOT NULL,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (inspection_id) REFERENCES InspectionRecords(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS PalletCountingRecords (
      id TEXT PRIMARY KEY,
      inspection_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      line_id TEXT NOT NULL,
      part_number TEXT NOT NULL,
      target_quantity INTEGER NOT NULL,
      actual_quantity INTEGER NOT NULL,
      difference INTEGER NOT NULL,
      counting_status TEXT NOT NULL,
      layout_rows INTEGER NOT NULL,
      layout_cols INTEGER NOT NULL,
      missing_positions_json TEXT NOT NULL DEFAULT '[]',
      operator_name TEXT NOT NULL,
      FOREIGN KEY (inspection_id) REFERENCES InspectionRecords(id) ON DELETE CASCADE,
      FOREIGN KEY (line_id) REFERENCES ProductionLines(id)
    );

    CREATE TABLE IF NOT EXISTS TrialChecklists (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      test_date TEXT NOT NULL,
      line_id TEXT NOT NULL,
      part_number TEXT NOT NULL,
      camera_model TEXT NOT NULL DEFAULT '',
      ai_model_version TEXT NOT NULL DEFAULT 'NONE',
      tester_name TEXT NOT NULL,
      reviewer_name TEXT NOT NULL DEFAULT '',
      comments TEXT NOT NULL DEFAULT '',
      evidence_attachment TEXT NOT NULL DEFAULT '',
      offline_shadow_trial_approved INTEGER NOT NULL DEFAULT 0,
      production_ai_approved INTEGER NOT NULL DEFAULT 0,
      production_approval_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (line_id) REFERENCES ProductionLines(id)
    );

    CREATE TABLE IF NOT EXISTS ChecklistItems (
      id TEXT PRIMARY KEY,
      checklist_id TEXT NOT NULL,
      category TEXT NOT NULL,
      category_title TEXT NOT NULL,
      code TEXT NOT NULL,
      title_th TEXT NOT NULL,
      title_en TEXT NOT NULL,
      critical_safety INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      evidence_note TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (checklist_id) REFERENCES TrialChecklists(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ChecklistEvidence (
      id TEXT PRIMARY KEY,
      checklist_id TEXT NOT NULL,
      item_code TEXT NOT NULL,
      file_name TEXT NOT NULL,
      attachment_ref TEXT NOT NULL,
      uploaded_at TEXT NOT NULL,
      FOREIGN KEY (checklist_id) REFERENCES TrialChecklists(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS SystemAuditLogs (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS SystemSettings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  seedMasterData();
}

function seedMasterData(): void {
  const now = new Date().toISOString();

  // 1. Users
  const userCount = db.prepare('SELECT COUNT(*) as c FROM Users').get() as { c: number };
  if (userCount.c === 0) {
    const insertUser = db.prepare(
      'INSERT INTO Users (id, username, full_name, role, line_access, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insertUser.run('usr-qa-lead', 'qa_engineer', 'วิศวกรคุณภาพ (QA Vision Engineer)', 'engineer', 'HE1,HE2,HE3,HE4,HE5', 1, now);
    insertUser.run('usr-op-01', 'operator_he1', 'พนักงานตรวจสอบสายผลิต (Line Operator)', 'operator', 'HE1,HE2,HE3,HE4,HE5', 1, now);
  }

  // 2. Production Lines HE1-HE5
  const lineCount = db.prepare('SELECT COUNT(*) as c FROM ProductionLines').get() as { c: number };
  if (lineCount.c === 0) {
    const insertLine = db.prepare(
      'INSERT INTO ProductionLines (id, name, description, active) VALUES (?, ?, ?, ?)'
    );
    insertLine.run('HE1', 'สายการผลิต HE1', 'Condenser Coil Assembly Line 1', 1);
    insertLine.run('HE2', 'สายการผลิต HE2', 'Evaporator Fin-Tube Line 2', 1);
    insertLine.run('HE3', 'สายการผลิต HE3', 'High-Capacity Chiller Coil Line 3', 1);
    insertLine.run('HE4', 'สายการผลิต HE4', 'Return Bend & Brazing Line 4', 1);
    insertLine.run('HE5', 'สายการผลิต HE5', 'Final Inspection & Palletizing Line 5', 1);
  }

  // 3. Inspection Modules
  const modCount = db.prepare('SELECT COUNT(*) as c FROM InspectionModules').get() as { c: number };
  if (modCount.c === 0) {
    const insertMod = db.prepare(
      'INSERT INTO InspectionModules (slug, name_th, name_en, description, enabled) VALUES (?, ?, ?, ?, ?)'
    );
    insertMod.run('fin-damage', 'ตรวจสอบความเสียหายของครีบ', 'Fin Damage Inspection', 'ตรวจจับครีบล้ม ครีบยับ ครีบฉีก ครีบผิดรูป และครีบหาย', 1);
    insertMod.run('tube-position', 'ตรวจสอบตำแหน่งท่อ', 'Tube Position Inspection', 'ตรวจสอบตำแหน่งท่อ ท่อหาย ค่าเบี่ยงเบน และระยะห่างเทียบ Reference', 1);
    insertMod.run('return-bend', 'ตรวจสอบตำแหน่ง Return Bend', 'Return Bend Inspection', 'ตรวจสอบการสวม Return Bend ผิดตำแหน่ง หาย ผิดท่อ หรือกลับด้าน', 1);
    insertMod.run('tube-end-dent', 'ตรวจสอบรอยบุบปลายท่อ', 'Tube End Dent Inspection', 'ตรวจสอบรอยบุบ รอยบี้ ความกลม (Circularity) และขอบปลายท่อ', 1);
    insertMod.run('pallet-counting', 'นับชิ้นงานบนพาเลท', 'Pallet Workpiece Counting', 'นับจำนวนชิ้นงานเทียบ Target พร้อมตรวจจับตำแหน่งว่างและซ้อนทับ', 1);
  }

  // 4. Master Part Numbers (reference product definitions, NOT fake inspection results)
  const pnCount = db.prepare('SELECT COUNT(*) as c FROM PartNumbers').get() as { c: number };
  if (pnCount.c === 0) {
    const insertPn = db.prepare(
      `INSERT INTO PartNumbers (id, code, name, model_series, tube_rows, tube_cols, tube_type, fin_pitch_mm, pallet_target_qty, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertPn.run('pn-1', 'HE-4020-A', 'Condenser Coil 2R-12C (9.52mm)', 'Series 4000', 2, 12, 'Copper 9.52mm', 1.8, 24, now);
    insertPn.run('pn-2', 'HE-5100-B', 'Evaporator Coil 3R-16C (7.0mm)', 'Series 5100', 3, 16, 'Copper 7.0mm', 1.5, 20, now);
    insertPn.run('pn-3', 'HE-6300-C', 'Micro-Fin Chiller Coil 4R-20C', 'Series 6300', 4, 20, 'Aluminum 5.0mm', 1.4, 16, now);
  }

  // 5. Default Camera Configurations
  const camCount = db.prepare('SELECT COUNT(*) as c FROM CameraConfigurations').get() as { c: number };
  if (camCount.c === 0) {
    const insertCam = db.prepare(
      `INSERT INTO CameraConfigurations (id, name, type, device_id, rtsp_url, bridge_stream_url, resolution_width, resolution_height, fps, assigned_module, line_id, status, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertCam.run(
      'cam-usb-default',
      'กล้อง USB Webcam หลัก (Browser MediaDevices)',
      'usb_webcam',
      '',
      '',
      '',
      1280,
      720,
      30,
      'shared',
      'HE1',
      'untested',
      'เลือกอุปกรณ์กล้อง USB ผ่าน Browser MediaDevices API ในแต่ละโมดูล',
      now
    );
    insertCam.run(
      'cam-rtsp-he4',
      'กล้อง IP/RTSP สายผลิต HE4 (ต้องใช้ Media Bridge)',
      'ip_rtsp',
      '',
      'rtsp://192.168.10.51:554/stream1',
      '',
      1920,
      1080,
      25,
      'return-bend',
      'HE4',
      'requires_bridge',
      'เบราว์เซอร์ไม่สามารถเปิด RTSP โดยตรงได้ ต้องแปลงผ่าน MediaMTX/WebRTC/HLS Bridge บนเซิร์ฟเวอร์ภายใน',
      now
    );
  }

  // 6. Default OpenCV Models (auto-connected across all 5 modules for immediate free use)
  const pythonBase = (process.env.PYTHON_AI_ENGINE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const defaultOpenCVModels: Array<{ id: string; name: string; slug: ModuleSlug; notes: string }> = [
    {
      id: 'mdl-fin-damage',
      name: 'Fin Damage Analyzer (OpenCV 4.x Auto)',
      slug: 'fin-damage',
      notes: 'ตรวจแนวครีบด้วย OpenCV Sobel Orientation & Canny Edge Density (ใช้งานได้ทันทีฟรี)',
    },
    {
      id: 'mdl-tube-pos',
      name: 'Tube Position Detector (OpenCV Hough/Contour)',
      slug: 'tube-position',
      notes: 'หาจุดศูนย์กลางท่อด้วย OpenCV HoughCircles & Contour Geometry (รองรับ Calibration mm)',
    },
    {
      id: 'mdl-return-bend',
      name: 'Return Bend Inspector (OpenCV Reference Diff)',
      slug: 'return-bend',
      notes: 'เปรียบเทียบตำแหน่ง Return Bend กับ Master Reference ด้วย OpenCV Structural Diff',
    },
    {
      id: 'mdl-tube-dent',
      name: 'Tube End Dent & Contour Analyzer (OpenCV)',
      slug: 'tube-end-dent',
      notes: 'วัด Circularity, Eccentricity และ Convex Hull Dent Ratio ด้วย OpenCV Contour',
    },
    {
      id: 'mdl-pallet-cnt',
      name: 'Pallet Workpiece Counter (OpenCV Segmentation)',
      slug: 'pallet-counting',
      notes: 'แยกชิ้นงานบนพาเลทด้วย OpenCV Otsu & Morphology พร้อมจับคู่ผังกริดอัตโนมัติ',
    },
  ];

  const aiCount = db.prepare('SELECT COUNT(*) as c FROM AIModels').get() as { c: number };
  if (aiCount.c === 0) {
    const insertModel = db.prepare(
      `INSERT INTO AIModels (id, name, module_slug, framework, version, endpoint_url, status, min_confidence, validated_samples, validated_accuracy, last_health_check, last_health_message, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const m of defaultOpenCVModels) {
      insertModel.run(
        m.id,
        m.name,
        m.slug,
        'opencv_custom',
        'OpenCV-4.x-Auto',
        `${pythonBase}/api/v1/inspect/${m.slug}`,
        'active',
        0.75,
        0,
        null,
        now,
        'เชื่อมต่อ OpenCV อัตโนมัติพร้อมใช้งาน (Python FastAPI + Built-in OpenCV WASM)',
        m.notes,
        now
      );
    }
  } else {
    const upgradeStmt = db.prepare(
      `UPDATE AIModels
       SET name = ?,
           framework = 'opencv_custom',
           version = 'OpenCV-4.x-Auto',
           endpoint_url = ?,
           status = 'active',
           last_health_check = ?,
           last_health_message = 'อัปเกรดเป็น OpenCV อัตโนมัติพร้อมใช้งานทั้ง 5 โมดูล (Python FastAPI + Built-in WASM)',
           notes = ?,
           updated_at = ?
       WHERE id = ? AND version = 'UNCONFIGURED' AND endpoint_url = '' AND status = 'not_configured'`
    );
    for (const m of defaultOpenCVModels) {
      upgradeStmt.run(m.name, `${pythonBase}/api/v1/inspect/${m.slug}`, now, m.notes, now, m.id);
    }
  }

  // 7. Independent Module Configurations for all 5 modules
  const modCfgCount = db.prepare('SELECT COUNT(*) as c FROM ModuleConfigurations').get() as { c: number };
  if (modCfgCount.c === 0) {
    const insertCfg = db.prepare(
      'INSERT INTO ModuleConfigurations (module_slug, config_json, updated_at) VALUES (?, ?, ?)'
    );
    const slugs: ModuleSlug[] = ['fin-damage', 'tube-position', 'return-bend', 'tube-end-dent', 'pallet-counting'];
    for (const slug of slugs) {
      const cfg: ModuleConfig = {
        moduleSlug: slug,
        selectedCameraId: 'cam-usb-default',
        selectedLineId: slug === 'pallet-counting' ? 'HE5' : slug === 'return-bend' ? 'HE4' : 'HE1',
        selectedPartNumber: 'HE-4020-A',
        roi: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
        calibration: {
          isCalibrated: false,
          referencePixels: 0,
          referenceMm: 0,
          pixelsPerMm: 0,
          calibratedAt: null,
          calibratedBy: null,
          notes: '',
        },
        referenceTubes: [],
        referenceImageDataUrl: null,
        referenceImagesByPart: {},
        palletLayout: {
          rows: 4,
          cols: 6,
          targetQuantity: 24,
          overlapIouThreshold: 0.45,
          allowDuplicateIds: false,
        },
        finStandards: {
          bentThreshold: 0.65,
          crushedThreshold: 0.7,
          tornThreshold: 0.75,
          missingFinAllowed: false,
          minConfidence: 0.75,
        },
        tubeEndStandards: {
          tubeType: 'Copper 9.52mm',
          minCircularity: 0.82,
          maxEccentricity: 0.25,
          maxDentRatio: 0.12,
          edgeSensitivity: 45,
        },
        returnBendStandards: {
          maxOffsetPx: 18,
          checkOrientation: true,
          checkWrongConnection: true,
          checkExcessBend: true,
        },
        tubePositionTolerancePx: 15,
        aiModelId: null,
        updatedAt: now,
      };
      insertCfg.run(slug, JSON.stringify(cfg), now);
    }
  }

  // 8. System Settings
  const setCount = db.prepare('SELECT COUNT(*) as c FROM SystemSettings').get() as { c: number };
  if (setCount.c === 0) {
    const insertSet = db.prepare('INSERT INTO SystemSettings (key, value, updated_at) VALUES (?, ?, ?)');
    insertSet.run('plc_integration_enabled', 'false', now);
    insertSet.run('plc_mode', 'RESERVED_DISABLED_NO_AUTO_REJECT', now);
    insertSet.run('python_ai_base_url', process.env.PYTHON_AI_ENGINE_URL || 'http://127.0.0.1:8000', now);
    insertSet.run('default_operator', 'QA Inspector', now);
    insertSet.run('plant_name', 'Heat Exchanger Manufacturing Plant (Lines HE1–HE5)', now);
  }
}

export function writeAuditLog(
  actor: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string
): void {
  const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  db.prepare(
    'INSERT INTO SystemAuditLogs (id, created_at, actor, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, new Date().toISOString(), actor, action, entityType, entityId, details);
}

export function getProductionLines(): ProductionLine[] {
  const rows = db.prepare('SELECT id, name, description, active FROM ProductionLines ORDER BY id ASC').all() as Array<{
    id: string;
    name: string;
    description: string;
    active: number;
  }>;
  return rows.map((r) => ({ ...r, active: Boolean(r.active) }));
}

export function getPartNumbers(): PartNumber[] {
  const rows = db.prepare('SELECT * FROM PartNumbers ORDER BY code ASC').all() as Array<{
    id: string;
    code: string;
    name: string;
    model_series: string;
    tube_rows: number;
    tube_cols: number;
    tube_type: string;
    fin_pitch_mm: number;
    pallet_target_qty: number;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    modelSeries: r.model_series,
    tubeRows: r.tube_rows,
    tubeCols: r.tube_cols,
    tubeType: r.tube_type,
    finPitchMm: r.fin_pitch_mm,
    palletTargetQty: r.pallet_target_qty,
    createdAt: r.created_at,
  }));
}

export function getCameraConfigurations(): CameraConfiguration[] {
  const rows = db.prepare('SELECT * FROM CameraConfigurations ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    type: r.type as CameraConfiguration['type'],
    deviceId: String(r.device_id || ''),
    rtspUrl: String(r.rtsp_url || ''),
    bridgeStreamUrl: String(r.bridge_stream_url || ''),
    resolutionWidth: Number(r.resolution_width),
    resolutionHeight: Number(r.resolution_height),
    fps: Number(r.fps),
    assignedModule: r.assigned_module as CameraConfiguration['assignedModule'],
    lineId: String(r.line_id),
    status: r.status as CameraConfiguration['status'],
    notes: String(r.notes || ''),
    updatedAt: String(r.updated_at),
  }));
}

export function getAIModels(): AIModelConfig[] {
  const rows = db.prepare('SELECT * FROM AIModels ORDER BY module_slug ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    moduleSlug: r.module_slug as ModuleSlug,
    framework: r.framework as AIModelConfig['framework'],
    version: String(r.version),
    endpointUrl: String(r.endpoint_url || ''),
    status: r.status as AIModelConfig['status'],
    minConfidence: Number(r.min_confidence),
    validatedSamples: Number(r.validated_samples),
    validatedAccuracy: r.validated_accuracy === null ? null : Number(r.validated_accuracy),
    lastHealthCheck: r.last_health_check ? String(r.last_health_check) : null,
    lastHealthMessage: r.last_health_message ? String(r.last_health_message) : null,
    notes: String(r.notes || ''),
    updatedAt: String(r.updated_at),
  }));
}

export function autoConnectOpenCVModels(mode: 'hybrid' | 'wasm' = 'hybrid'): AIModelConfig[] {
  const now = new Date().toISOString();
  const pythonBase = (process.env.PYTHON_AI_ENGINE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const specs: Array<{ id: string; name: string; slug: ModuleSlug }> = [
    { id: 'mdl-fin-damage', name: 'Fin Damage Analyzer (OpenCV 4.x Auto)', slug: 'fin-damage' },
    { id: 'mdl-tube-pos', name: 'Tube Position Detector (OpenCV Hough/Contour)', slug: 'tube-position' },
    { id: 'mdl-return-bend', name: 'Return Bend Inspector (OpenCV Reference Diff)', slug: 'return-bend' },
    { id: 'mdl-tube-dent', name: 'Tube End Dent & Contour Analyzer (OpenCV)', slug: 'tube-end-dent' },
    { id: 'mdl-pallet-cnt', name: 'Pallet Workpiece Counter (OpenCV Segmentation)', slug: 'pallet-counting' },
  ];

  const stmt = db.prepare(
    `UPDATE AIModels
     SET name = ?,
         framework = 'opencv_custom',
         version = 'OpenCV-4.x-Auto',
         endpoint_url = ?,
         status = 'active',
         last_health_check = ?,
         last_health_message = ?,
         updated_at = ?
     WHERE module_slug = ?`
  );

  for (const s of specs) {
    const endpoint =
      mode === 'wasm' ? 'builtin://opencv-wasm' : `${pythonBase}/api/v1/inspect/${s.slug}`;
    const msg =
      mode === 'wasm'
        ? 'เชื่อมต่อ Built-in OpenCV WASM อัตโนมัติ (ทำงานในเซิร์ฟเวอร์ทันที)'
        : 'เชื่อมต่อ OpenCV อัตโนมัติพร้อมใช้งาน (Python FastAPI + Built-in OpenCV WASM)';
    stmt.run(s.name, endpoint, now, msg, now, s.slug);
  }
  writeAuditLog('qa_engineer', 'AUTO_CONNECT_OPENCV_ALL', 'AIModel', 'all-5-modules', `Mode: ${mode}`);
  return getAIModels();
}

export function getModuleConfig(moduleSlug: ModuleSlug): ModuleConfig | null {
  const row = db
    .prepare('SELECT config_json FROM ModuleConfigurations WHERE module_slug = ?')
    .get(moduleSlug) as { config_json: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.config_json) as ModuleConfig;
}

export function saveModuleConfig(moduleSlug: ModuleSlug, config: ModuleConfig): void {
  const updated = { ...config, moduleSlug, updatedAt: new Date().toISOString() };
  db.prepare(
    'INSERT INTO ModuleConfigurations (module_slug, config_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(module_slug) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at'
  ).run(moduleSlug, JSON.stringify(updated), updated.updatedAt);
}

export function getDashboardSummary(filters: {
  dateFrom?: string;
  dateTo?: string;
  lineId?: string;
  partNumber?: string;
  moduleSlug?: string;
  status?: string;
}): DashboardSummary {
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters.dateFrom) {
    clauses.push('substr(created_at, 1, 10) >= ?');
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    clauses.push('substr(created_at, 1, 10) <= ?');
    params.push(filters.dateTo);
  }
  if (filters.lineId && filters.lineId !== 'ALL') {
    clauses.push('line_id = ?');
    params.push(filters.lineId);
  }
  if (filters.partNumber && filters.partNumber !== 'ALL') {
    clauses.push('part_number = ?');
    params.push(filters.partNumber);
  }
  if (filters.moduleSlug && filters.moduleSlug !== 'ALL') {
    clauses.push('module_slug = ?');
    params.push(filters.moduleSlug);
  }
  if (filters.status && filters.status !== 'ALL') {
    clauses.push('result = ?');
    params.push(filters.status);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const records = db
    .prepare(`SELECT * FROM InspectionRecords ${whereSql} ORDER BY created_at ASC`)
    .all(...params) as Array<Record<string, unknown>>;

  const totalInspections = records.length;
  let okCount = 0;
  let ngCount = 0;
  let reviewCount = 0;
  let errorHoldCount = 0;
  let totalTime = 0;

  const dailyMap = new Map<string, { ok: number; ng: number; review: number }>();
  const defectMap = new Map<string, number>();
  const lineMap = new Map<string, { ok: number; ng: number; review: number; total: number }>();
  const modMap = new Map<ModuleSlug, { ok: number; ng: number; review: number; total: number }>();

  for (const r of records) {
    const res = String(r.result);
    const day = String(r.created_at).slice(0, 10);
    const lineId = String(r.line_id);
    const mod = String(r.module_slug) as ModuleSlug;
    const defectType = String(r.defect_type || 'None');
    totalTime += Number(r.processing_time_ms || 0);

    if (res === 'OK') okCount++;
    else if (res === 'NG') ngCount++;
    else if (res === 'REVIEW') reviewCount++;
    else errorHoldCount++;

    const dEntry = dailyMap.get(day) || { ok: 0, ng: 0, review: 0 };
    if (res === 'OK') dEntry.ok++;
    else if (res === 'NG') dEntry.ng++;
    else dEntry.review++;
    dailyMap.set(day, dEntry);

    if (res === 'NG' || (defectType && defectType !== 'None' && defectType !== 'AI_MODEL_NOT_CONFIGURED')) {
      defectMap.set(defectType, (defectMap.get(defectType) || 0) + 1);
    }

    const lEntry = lineMap.get(lineId) || { ok: 0, ng: 0, review: 0, total: 0 };
    if (res === 'OK') lEntry.ok++;
    else if (res === 'NG') lEntry.ng++;
    else lEntry.review++;
    lEntry.total++;
    lineMap.set(lineId, lEntry);

    const mEntry = modMap.get(mod) || { ok: 0, ng: 0, review: 0, total: 0 };
    if (res === 'OK') mEntry.ok++;
    else if (res === 'NG') mEntry.ng++;
    else mEntry.review++;
    mEntry.total++;
    modMap.set(mod, mEntry);
  }

  const judgedCount = okCount + ngCount;
  return {
    totalInspections,
    okCount,
    ngCount,
    reviewCount,
    errorHoldCount,
    yieldPercentage: judgedCount > 0 ? Number(((okCount / judgedCount) * 100).toFixed(1)) : null,
    defectRate: judgedCount > 0 ? Number(((ngCount / judgedCount) * 100).toFixed(1)) : null,
    avgProcessingTimeMs: totalInspections > 0 ? Number((totalTime / totalInspections).toFixed(1)) : null,
    dailyTrend: Array.from(dailyMap.entries()).map(([date, counts]) => ({ date, ...counts })),
    defectClassification: Array.from(defectMap.entries())
      .map(([defectType, count]) => ({ defectType, count }))
      .sort((a, b) => b.count - a.count),
    byLine: Array.from(lineMap.entries()).map(([lineId, counts]) => ({ lineId, ...counts })),
    byModule: Array.from(modMap.entries()).map(([moduleSlug, counts]) => ({ moduleSlug, ...counts })),
  };
}

export function getInspectionRecords(filters: {
  lineId?: string;
  moduleSlug?: string;
  status?: string;
  search?: string;
  limit?: number;
}): InspectionRecord[] {
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters.lineId && filters.lineId !== 'ALL') {
    clauses.push('r.line_id = ?');
    params.push(filters.lineId);
  }
  if (filters.moduleSlug && filters.moduleSlug !== 'ALL') {
    clauses.push('r.module_slug = ?');
    params.push(filters.moduleSlug);
  }
  if (filters.status && filters.status !== 'ALL') {
    clauses.push('r.result = ?');
    params.push(filters.status);
  }
  if (filters.search) {
    clauses.push('(r.part_number LIKE ? OR r.inspection_code LIKE ? OR r.defect_type LIKE ? OR r.operator_name LIKE ?)');
    const like = `%${filters.search}%`;
    params.push(like, like, like, like);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(filters.limit || 100, 1), 500);
  params.push(limit);

  const rows = db
    .prepare(`SELECT r.* FROM InspectionRecords r ${whereSql} ORDER BY r.created_at DESC LIMIT ?`)
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    inspectionCode: String(r.inspection_code),
    createdAt: String(r.created_at),
    lineId: String(r.line_id),
    partNumber: String(r.part_number),
    moduleSlug: r.module_slug as ModuleSlug,
    result: r.result as InspectionRecord['result'],
    defectType: String(r.defect_type),
    confidence: r.confidence === null ? null : Number(r.confidence),
    aiModelVersion: String(r.ai_model_version),
    imageRef: r.image_ref ? String(r.image_ref) : null,
    operatorName: String(r.operator_name),
    processingTimeMs: Number(r.processing_time_ms),
    notes: String(r.notes || ''),
    metadataJson: String(r.metadata_json || '{}'),
  }));
}

export function getPalletRecords(limit = 50): PalletCountingRecord[] {
  const rows = db
    .prepare('SELECT * FROM PalletCountingRecords ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    inspectionId: String(r.inspection_id),
    createdAt: String(r.created_at),
    lineId: String(r.line_id),
    partNumber: String(r.part_number),
    targetQuantity: Number(r.target_quantity),
    actualQuantity: Number(r.actual_quantity),
    difference: Number(r.difference),
    countingStatus: r.counting_status as PalletCountingRecord['countingStatus'],
    layoutRows: Number(r.layout_rows),
    layoutCols: Number(r.layout_cols),
    missingPositionsJson: String(r.missing_positions_json || '[]'),
    operatorName: String(r.operator_name),
  }));
}

export function getTrialChecklists(): TrialChecklist[] {
  const lists = db.prepare('SELECT * FROM TrialChecklists ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
  const itemStmt = db.prepare('SELECT * FROM ChecklistItems WHERE checklist_id = ? ORDER BY code ASC');

  return lists.map((c) => {
    const itemsRows = itemStmt.all(String(c.id)) as Array<Record<string, unknown>>;
    const items: ChecklistItemRecord[] = itemsRows.map((i) => ({
      id: String(i.id),
      category: i.category as ChecklistItemRecord['category'],
      categoryTitle: String(i.category_title),
      code: String(i.code),
      titleTh: String(i.title_th),
      titleEn: String(i.title_en),
      criticalSafety: Boolean(i.critical_safety),
      status: i.status as ChecklistItemRecord['status'],
      comment: String(i.comment || ''),
      evidenceNote: String(i.evidence_note || ''),
    }));

    return {
      id: String(c.id),
      title: String(c.title),
      testDate: String(c.test_date),
      lineId: String(c.line_id),
      partNumber: String(c.part_number),
      cameraModel: String(c.camera_model || ''),
      aiModelVersion: String(c.ai_model_version || 'NONE'),
      testerName: String(c.tester_name),
      reviewerName: String(c.reviewer_name || ''),
      comments: String(c.comments || ''),
      evidenceAttachment: String(c.evidence_attachment || ''),
      offlineShadowTrialApproved: Boolean(c.offline_shadow_trial_approved),
      productionAiApproved: Boolean(c.production_ai_approved),
      productionApprovalNotes: String(c.production_approval_notes || ''),
      items,
      createdAt: String(c.created_at),
      updatedAt: String(c.updated_at),
    };
  });
}

export function getAuditLogs(limit = 100): AuditLogEntry[] {
  const rows = db
    .prepare('SELECT * FROM SystemAuditLogs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    createdAt: String(r.created_at),
    actor: String(r.actor),
    action: String(r.action),
    entityType: String(r.entity_type),
    entityId: String(r.entity_id),
    details: String(r.details || ''),
  }));
}
