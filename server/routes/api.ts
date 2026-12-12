import express from 'express';
import type {
  AIModelConfig,
  CameraConfiguration,
  ChecklistItemStatus,
  ModuleConfig,
  ModuleSlug,
  TrialChecklist,
  VisionRuntimeStatus,
} from '../../src/types/vision';
import { calculateChecklistSummary, exportChecklistToCsv } from '../../src/utils/checklistLogic';
import {
  autoConnectOpenCVModels,
  db,
  getAIModels,
  getAuditLogs,
  getCameraConfigurations,
  getDashboardSummary,
  getInspectionRecords,
  getModuleConfig,
  getPalletRecords,
  getPartNumbers,
  getProductionLines,
  getTrialChecklists,
  saveModuleConfig,
  writeAuditLog,
} from '../db';
import { getOpenCVWasmInfo } from '../services/opencvWasmEngine';
import { getPythonAutoSpawnStatus, probePythonHealth } from '../services/pythonProcessManager';
import {
  inspectFinDamage,
  inspectPalletCount,
  inspectReturnBend,
  inspectTubeEndDent,
  inspectTubePosition,
  validateVisionEndpointUrl,
} from '../services/visionEngine';

export const apiRouter = express.Router();

const VALID_MODULES: ModuleSlug[] = [
  'fin-damage',
  'tube-position',
  'return-bend',
  'tube-end-dent',
  'pallet-counting',
];

const VALID_RESULT_STATUSES = new Set(['OK', 'NG', 'REVIEW', 'ERROR', 'HOLD']);
const VALID_COUNTING_STATUSES = new Set(['MATCH', 'SHORTAGE', 'EXCESS', 'REVIEW']);
const VALID_CAMERA_TYPES = new Set(['usb_webcam', 'ip_rtsp', 'industrial_gige']);
const VALID_CAMERA_STATUSES = new Set(['untested', 'ready', 'disconnected', 'requires_bridge']);
const VALID_FRAMEWORKS = new Set(['yolo_v8', 'yolo_v11', 'opencv_custom', 'onnx_runtime', 'pytorch_fastapi']);
const VALID_MODEL_STATUSES = new Set(['not_configured', 'active', 'offline', 'validation_required']);
const VALID_CHECKLIST_STATUSES = new Set<ChecklistItemStatus>(['PASS', 'FAIL', 'PENDING', 'N/A']);
const ALLOWED_SETTINGS_KEYS = new Set(['python_ai_base_url', 'default_operator', 'plant_name']);
const DATA_URL_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|bmp|gif);base64,[A-Za-z0-9+/=]+$/i;

function isModuleSlug(val: string): val is ModuleSlug {
  return VALID_MODULES.includes(val as ModuleSlug);
}

function productionLineExists(lineId: string): boolean {
  const row = db.prepare('SELECT id FROM ProductionLines WHERE id = ?').get(lineId) as { id: string } | undefined;
  return Boolean(row);
}

function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

async function getVisionRuntimeStatus(): Promise<VisionRuntimeStatus> {
  const pythonUrl = (process.env.PYTHON_AI_ENGINE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const [py, wasm, spawnInfo] = await Promise.all([
    probePythonHealth(pythonUrl),
    getOpenCVWasmInfo(),
    Promise.resolve(getPythonAutoSpawnStatus()),
  ]);
  return {
    pythonFastApiConnected: py.connected,
    pythonUrl,
    pythonOpenCvVersion: py.opencvVersion,
    pythonAutoSpawnAttempted: spawnInfo.attempted,
    pythonAutoSpawnNote: spawnInfo.note,
    wasmReady: wasm.ready,
    wasmOpenCvVersion: wasm.version,
    activeMode: py.connected ? 'python-opencv-fastapi' : 'builtin-opencv-wasm',
  };
}

apiRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'HE AI VISION INSPECTION PRO API',
    timestamp: new Date().toISOString(),
    plcIntegration: 'DISABLED_RESERVED',
  });
});

apiRouter.get('/vision-runtime', async (_req, res, next) => {
  try {
    res.json(await getVisionRuntimeStatus());
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/bootstrap', async (_req, res, next) => {
  try {
    const settingsRows = db.prepare('SELECT key, value FROM SystemSettings').all() as Array<{
      key: string;
      value: string;
    }>;
    const settings: Record<string, string> = {};
    for (const row of settingsRows) settings[row.key] = row.value;

    const moduleConfigs: Record<string, ModuleConfig | null> = {};
    for (const slug of VALID_MODULES) {
      moduleConfigs[slug] = getModuleConfig(slug);
    }

    res.json({
      productionLines: getProductionLines(),
      partNumbers: getPartNumbers(),
      cameras: getCameraConfigurations(),
      aiModels: getAIModels(),
      moduleConfigs,
      settings,
      visionRuntime: await getVisionRuntimeStatus(),
    });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/dashboard', (req, res) => {
  const summary = getDashboardSummary({
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    lineId: typeof req.query.lineId === 'string' ? req.query.lineId : undefined,
    partNumber: typeof req.query.partNumber === 'string' ? req.query.partNumber : undefined,
    moduleSlug: typeof req.query.moduleSlug === 'string' ? req.query.moduleSlug : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
  });
  res.json(summary);
});

apiRouter.post('/inspect/:moduleSlug', async (req, res, next) => {
  try {
    const { moduleSlug } = req.params;
    if (!isModuleSlug(moduleSlug)) {
      res.status(400).json({ error: 'Invalid module slug' });
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }

    const body = req.body;
    const lineId = typeof body.lineId === 'string' ? body.lineId : 'HE1';
    if (!productionLineExists(lineId)) {
      res.status(400).json({ error: `Invalid production line: ${lineId}` });
      return;
    }

    const input = {
      moduleSlug,
      imageDataUrl: typeof body.imageDataUrl === 'string' ? body.imageDataUrl : '',
      imageWidth: Number(body.imageWidth || 0),
      imageHeight: Number(body.imageHeight || 0),
      partNumber: typeof body.partNumber === 'string' ? body.partNumber : 'HE-4020-A',
      lineId,
      modelId: typeof body.modelId === 'string' ? body.modelId : null,
      configOverride: isPlainObject(body.configOverride) ? (body.configOverride as Partial<ModuleConfig>) : undefined,
      clientQuality: body.clientQuality as never,
    };

    let result;
    if (moduleSlug === 'fin-damage') result = await inspectFinDamage(input);
    else if (moduleSlug === 'tube-position') result = await inspectTubePosition(input);
    else if (moduleSlug === 'return-bend') result = await inspectReturnBend(input);
    else if (moduleSlug === 'tube-end-dent') result = await inspectTubeEndDent(input);
    else result = await inspectPalletCount(input);

    res.json(result);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/module-configs/:moduleSlug', (req, res) => {
  const { moduleSlug } = req.params;
  if (!isModuleSlug(moduleSlug)) {
    res.status(400).json({ error: 'Invalid module slug' });
    return;
  }
  res.json(getModuleConfig(moduleSlug));
});

apiRouter.put('/module-configs/:moduleSlug', (req, res) => {
  const { moduleSlug } = req.params;
  if (!isModuleSlug(moduleSlug)) {
    res.status(400).json({ error: 'Invalid module slug' });
    return;
  }
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid configuration object' });
    return;
  }
  const existing = getModuleConfig(moduleSlug);
  const incoming = req.body as Partial<ModuleConfig>;
  const targetLineId = typeof incoming.selectedLineId === 'string' ? incoming.selectedLineId : existing?.selectedLineId || 'HE1';
  if (!productionLineExists(targetLineId)) {
    res.status(400).json({ error: `Invalid production line: ${targetLineId}` });
    return;
  }

  const merged: ModuleConfig = {
    ...(existing as ModuleConfig),
    ...incoming,
    moduleSlug,
    selectedLineId: targetLineId,
    selectedPartNumber:
      typeof incoming.selectedPartNumber === 'string' && incoming.selectedPartNumber.trim()
        ? incoming.selectedPartNumber.trim()
        : existing?.selectedPartNumber || 'HE-4020-A',
    selectedCameraId:
      typeof incoming.selectedCameraId === 'string'
        ? incoming.selectedCameraId
        : existing?.selectedCameraId || '',
    updatedAt: new Date().toISOString(),
  };

  runInTransaction(() => {
    saveModuleConfig(moduleSlug, merged);
    writeAuditLog('operator', 'UPDATE_MODULE_CONFIG', 'ModuleConfiguration', moduleSlug, `Part: ${merged.selectedPartNumber}`);
  });
  res.json(getModuleConfig(moduleSlug));
});

apiRouter.get('/records', (req, res) => {
  const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
  const safeLimit = Number.isFinite(rawLimit) ? rawLimit : 100;
  const records = getInspectionRecords({
    lineId: typeof req.query.lineId === 'string' ? req.query.lineId : undefined,
    moduleSlug: typeof req.query.moduleSlug === 'string' ? req.query.moduleSlug : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    limit: safeLimit,
  });
  res.json(records);
});

apiRouter.get('/records/:id/image', (req, res) => {
  const row = db
    .prepare('SELECT image_data_url, width, height FROM InspectionImages WHERE inspection_id = ?')
    .get(req.params.id) as { image_data_url: string; width: number; height: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Image not found' });
    return;
  }
  res.json({ imageDataUrl: row.image_data_url, width: row.width, height: row.height });
});

apiRouter.post('/records', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const body = req.body;
  const moduleSlug = String(body.moduleSlug || '');
  if (!isModuleSlug(moduleSlug)) {
    res.status(400).json({ error: 'Invalid moduleSlug' });
    return;
  }

  const lineId = String(body.lineId || 'HE1').trim();
  if (!productionLineExists(lineId)) {
    res.status(400).json({ error: `สายการผลิตไม่ถูกต้อง: ${lineId}` });
    return;
  }

  const partNumber = String(body.partNumber || '').trim();
  const result = String(body.result || 'REVIEW');
  const operatorName = String(body.operatorName || '').trim();

  if (!partNumber || !operatorName) {
    res.status(400).json({ error: 'กรุณาระบุ Part Number และชื่อผู้ปฏิบัติงาน (Operator)' });
    return;
  }
  if (partNumber.length > 80 || operatorName.length > 120) {
    res.status(400).json({ error: 'ความยาว Part Number หรือชื่อผู้ปฏิบัติงานเกินกำหนด' });
    return;
  }

  if (!VALID_RESULT_STATUSES.has(result)) {
    res.status(400).json({ error: 'Invalid inspection result status' });
    return;
  }

  let confidence: number | null = null;
  if (body.confidence !== null && body.confidence !== undefined) {
    if (typeof body.confidence !== 'number' || !Number.isFinite(body.confidence) || body.confidence < 0 || body.confidence > 1) {
      res.status(400).json({ error: 'Confidence must be a finite number between 0 and 1' });
      return;
    }
    confidence = body.confidence;
  }

  const processingTimeMs = Number(body.processingTimeMs ?? 0);
  if (!Number.isFinite(processingTimeMs) || processingTimeMs < 0) {
    res.status(400).json({ error: 'processingTimeMs must be a non-negative finite number' });
    return;
  }

  let validImageDataUrl: string | null = null;
  if (body.imageDataUrl !== undefined && body.imageDataUrl !== null && body.imageDataUrl !== '') {
    if (typeof body.imageDataUrl !== 'string' || body.imageDataUrl.length > 15_000_000 || !DATA_URL_IMAGE_RE.test(body.imageDataUrl)) {
      res.status(400).json({ error: 'รูปแบบข้อมูลภาพไม่ถูกต้องหรือมีขนาดใหญ่เกินกำหนด' });
      return;
    }
    validImageDataUrl = body.imageDataUrl;
  }

  const now = new Date().toISOString();
  const id = `insp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const code = `INSP-${now.slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const imageId = validImageDataUrl ? `img-${id}` : null;

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO InspectionRecords
       (id, inspection_code, created_at, line_id, part_number, module_slug, result, defect_type, confidence, ai_model_version, image_ref, operator_name, processing_time_ms, notes, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      code,
      now,
      lineId,
      partNumber,
      moduleSlug,
      result,
      String(body.defectType || 'None').slice(0, 200),
      confidence,
      String(body.aiModelVersion || 'NONE').slice(0, 80),
      imageId,
      operatorName,
      processingTimeMs,
      String(body.notes || '').slice(0, 1000),
      JSON.stringify(isPlainObject(body.metadata) ? body.metadata : {})
    );

    if (validImageDataUrl && imageId) {
      const imgW = Number(body.imageWidth || 0);
      const imgH = Number(body.imageHeight || 0);
      db.prepare(
        'INSERT INTO InspectionImages (id, inspection_id, image_data_url, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        imageId,
        id,
        validImageDataUrl,
        Number.isFinite(imgW) && imgW >= 0 ? Math.floor(imgW) : 0,
        Number.isFinite(imgH) && imgH >= 0 ? Math.floor(imgH) : 0,
        now
      );
    }

    if (moduleSlug === 'pallet-counting' && isPlainObject(body.palletSummary)) {
      const ps = body.palletSummary;
      const pId = `pal-${id}`;
      const cStatus = String(ps.countingStatus || 'REVIEW');
      db.prepare(
        `INSERT INTO PalletCountingRecords
         (id, inspection_id, created_at, line_id, part_number, target_quantity, actual_quantity, difference, counting_status, layout_rows, layout_cols, missing_positions_json, operator_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        pId,
        id,
        now,
        lineId,
        partNumber,
        Math.max(0, Math.floor(Number(ps.targetQuantity || 0))),
        Math.max(0, Math.floor(Number(ps.actualQuantity || 0))),
        Math.trunc(Number(ps.difference || 0)),
        VALID_COUNTING_STATUSES.has(cStatus) ? cStatus : 'REVIEW',
        Math.max(1, Math.floor(Number(ps.layoutRows || 1))),
        Math.max(1, Math.floor(Number(ps.layoutCols || 1))),
        JSON.stringify(Array.isArray(ps.missingPositions) ? ps.missingPositions : []),
        operatorName
      );
    }

    writeAuditLog(operatorName, 'SAVE_INSPECTION_RECORD', 'InspectionRecord', id, `${moduleSlug} | ${lineId} | ${partNumber} | ${result}`);
  });

  res.status(201).json({ id, inspectionCode: code, createdAt: now });
});

apiRouter.delete('/records/:id', (req, res) => {
  const existing = db.prepare('SELECT id, inspection_code FROM InspectionRecords WHERE id = ?').get(req.params.id) as
    | { id: string; inspection_code: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Record not found' });
    return;
  }
  runInTransaction(() => {
    db.prepare('DELETE FROM InspectionRecords WHERE id = ?').run(req.params.id);
    writeAuditLog('qa_engineer', 'DELETE_INSPECTION_RECORD', 'InspectionRecord', req.params.id, existing.inspection_code);
  });
  res.json({ deleted: true });
});

apiRouter.get('/pallet-records', (_req, res) => {
  res.json(getPalletRecords());
});

apiRouter.get('/part-numbers', (_req, res) => {
  res.json(getPartNumbers());
});

apiRouter.post('/part-numbers', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const b = req.body;
  const code = String(b.code || '').trim();
  const name = String(b.name || '').trim();
  if (!code || !name) {
    res.status(400).json({ error: 'กรุณาระบุรหัส Part Number และชื่อรุ่น' });
    return;
  }
  const tubeRows = Number(b.tubeRows ?? 2);
  const tubeCols = Number(b.tubeCols ?? 12);
  const finPitchMm = Number(b.finPitchMm ?? 1.8);
  const palletTargetQty = Number(b.palletTargetQty ?? 24);
  if (
    !Number.isFinite(tubeRows) || tubeRows < 1 || tubeRows > 100 ||
    !Number.isFinite(tubeCols) || tubeCols < 1 || tubeCols > 200 ||
    !Number.isFinite(finPitchMm) || finPitchMm <= 0 || finPitchMm > 50 ||
    !Number.isFinite(palletTargetQty) || palletTargetQty < 1 || palletTargetQty > 1000
  ) {
    res.status(400).json({ error: 'ค่าพารามิเตอร์ขนาดท่อ/ระยะครีบ/จำนวนพาเลทไม่ถูกต้อง' });
    return;
  }

  const id = `pn-${Date.now()}`;
  const now = new Date().toISOString();
  try {
    runInTransaction(() => {
      db.prepare(
        `INSERT INTO PartNumbers (id, code, name, model_series, tube_rows, tube_cols, tube_type, fin_pitch_mm, pallet_target_qty, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        code,
        name,
        String(b.modelSeries || 'Standard'),
        Math.floor(tubeRows),
        Math.floor(tubeCols),
        String(b.tubeType || 'Copper 9.52mm'),
        finPitchMm,
        Math.floor(palletTargetQty),
        now
      );
      writeAuditLog('qa_engineer', 'CREATE_PART_NUMBER', 'PartNumber', id, code);
    });
    res.status(201).json(getPartNumbers());
  } catch (err) {
    res.status(409).json({ error: err instanceof Error && err.message.includes('UNIQUE') ? `รหัส Part Number "${code}" มีอยู่แล้วในระบบ` : 'ไม่สามารถบันทึก Part Number ได้' });
  }
});

apiRouter.delete('/part-numbers/:id', (req, res) => {
  const existing = db.prepare('SELECT id, code FROM PartNumbers WHERE id = ?').get(req.params.id) as
    | { id: string; code: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Part Number not found' });
    return;
  }
  runInTransaction(() => {
    db.prepare('DELETE FROM PartNumbers WHERE id = ?').run(req.params.id);
    writeAuditLog('qa_engineer', 'DELETE_PART_NUMBER', 'PartNumber', req.params.id, existing.code);
  });
  res.json(getPartNumbers());
});

apiRouter.get('/cameras', (_req, res) => {
  res.json(getCameraConfigurations());
});

apiRouter.post('/cameras', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const b = req.body as Partial<CameraConfiguration>;
  if (!b.name?.trim()) {
    res.status(400).json({ error: 'กรุณาระบุชื่อกล้อง' });
    return;
  }
  const camType = b.type || 'usb_webcam';
  if (!VALID_CAMERA_TYPES.has(camType)) {
    res.status(400).json({ error: 'ประเภทกล้องไม่ถูกต้อง' });
    return;
  }
  const lineId = b.lineId || 'HE1';
  if (!productionLineExists(lineId)) {
    res.status(400).json({ error: `สายการผลิตไม่ถูกต้อง: ${lineId}` });
    return;
  }
  const assignedModule = b.assignedModule || 'shared';
  if (assignedModule !== 'shared' && !isModuleSlug(assignedModule)) {
    res.status(400).json({ error: 'โมดูลที่ผูกกับกล้องไม่ถูกต้อง' });
    return;
  }

  const rtspUrl = (b.rtspUrl || '').trim();
  const bridgeStreamUrl = (b.bridgeStreamUrl || '').trim();
  if (camType !== 'usb_webcam' && rtspUrl) {
    try {
      const parsedRtsp = new URL(rtspUrl);
      if (parsedRtsp.protocol !== 'rtsp:' && parsedRtsp.protocol !== 'rtsps:') {
        res.status(400).json({ error: 'RTSP URL ต้องใช้โปรโตคอล rtsp:// หรือ rtsps://' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'รูปแบบ RTSP URL ไม่ถูกต้อง' });
      return;
    }
  }
  if (bridgeStreamUrl) {
    try {
      const parsedBridge = new URL(bridgeStreamUrl);
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsedBridge.protocol)) {
        res.status(400).json({ error: 'Bridge Stream URL รองรับเฉพาะ http/https/ws/wss' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'รูปแบบ Bridge Stream URL ไม่ถูกต้อง' });
      return;
    }
  }

  const resW = Number(b.resolutionWidth || 1280);
  const resH = Number(b.resolutionHeight || 720);
  const fps = Number(b.fps || 30);
  if (!Number.isFinite(resW) || resW < 64 || !Number.isFinite(resH) || resH < 64 || !Number.isFinite(fps) || fps < 1 || fps > 240) {
    res.status(400).json({ error: 'ค่าความละเอียดหรือ FPS ไม่ถูกต้อง' });
    return;
  }

  const id = `cam-${Date.now()}`;
  const now = new Date().toISOString();
  runInTransaction(() => {
    db.prepare(
      `INSERT INTO CameraConfigurations (id, name, type, device_id, rtsp_url, bridge_stream_url, resolution_width, resolution_height, fps, assigned_module, line_id, status, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      b.name!.trim(),
      camType,
      b.deviceId || '',
      rtspUrl,
      bridgeStreamUrl,
      Math.floor(resW),
      Math.floor(resH),
      Math.floor(fps),
      assignedModule,
      lineId,
      camType === 'ip_rtsp' && !bridgeStreamUrl ? 'requires_bridge' : 'untested',
      b.notes || '',
      now
    );
    writeAuditLog('qa_engineer', 'CREATE_CAMERA', 'CameraConfiguration', id, b.name!.trim());
  });
  res.status(201).json(getCameraConfigurations());
});

apiRouter.put('/cameras/:id', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const existing = getCameraConfigurations().find((c) => c.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Camera not found' });
    return;
  }

  const b = req.body as Partial<CameraConfiguration>;
  if (b.type !== undefined && !VALID_CAMERA_TYPES.has(b.type)) {
    res.status(400).json({ error: 'ประเภทกล้องไม่ถูกต้อง' });
    return;
  }
  if (b.status !== undefined && !VALID_CAMERA_STATUSES.has(b.status)) {
    res.status(400).json({ error: 'สถานะกล้องไม่ถูกต้อง' });
    return;
  }
  if (b.lineId !== undefined && !productionLineExists(b.lineId)) {
    res.status(400).json({ error: `สายการผลิตไม่ถูกต้อง: ${b.lineId}` });
    return;
  }
  if (b.assignedModule !== undefined && b.assignedModule !== 'shared' && !isModuleSlug(b.assignedModule)) {
    res.status(400).json({ error: 'โมดูลที่ผูกกับกล้องไม่ถูกต้อง' });
    return;
  }

  const now = new Date().toISOString();
  runInTransaction(() => {
    db.prepare(
      `UPDATE CameraConfigurations
       SET name = COALESCE(?, name),
           type = COALESCE(?, type),
           device_id = COALESCE(?, device_id),
           rtsp_url = COALESCE(?, rtsp_url),
           bridge_stream_url = COALESCE(?, bridge_stream_url),
           resolution_width = COALESCE(?, resolution_width),
           resolution_height = COALESCE(?, resolution_height),
           fps = COALESCE(?, fps),
           assigned_module = COALESCE(?, assigned_module),
           line_id = COALESCE(?, line_id),
           status = COALESCE(?, status),
           notes = COALESCE(?, notes),
           updated_at = ?
       WHERE id = ?`
    ).run(
      b.name?.trim() ?? null,
      b.type ?? null,
      b.deviceId ?? null,
      b.rtspUrl ?? null,
      b.bridgeStreamUrl ?? null,
      b.resolutionWidth ?? null,
      b.resolutionHeight ?? null,
      b.fps ?? null,
      b.assignedModule ?? null,
      b.lineId ?? null,
      b.status ?? null,
      b.notes ?? null,
      now,
      req.params.id
    );
    writeAuditLog('qa_engineer', 'UPDATE_CAMERA', 'CameraConfiguration', req.params.id, existing.name);
  });
  res.json(getCameraConfigurations());
});

apiRouter.post('/cameras/rtsp-check', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const { rtspUrl, bridgeStreamUrl } = req.body as { rtspUrl?: string; bridgeStreamUrl?: string };
  if (!rtspUrl || !rtspUrl.trim()) {
    res.status(400).json({
      reachable: false,
      browserPlayable: false,
      message: 'กรุณาระบุ RTSP URL (เช่น rtsp://192.168.10.51:554/stream1)',
    });
    return;
  }

  let parsedRtsp: URL;
  try {
    parsedRtsp = new URL(rtspUrl.trim());
  } catch {
    res.status(400).json({
      reachable: false,
      browserPlayable: false,
      message: 'รูปแบบ RTSP URL ไม่ถูกต้อง (ต้องเป็น rtsp://<host>:<port>/<path>)',
    });
    return;
  }

  if ((parsedRtsp.protocol !== 'rtsp:' && parsedRtsp.protocol !== 'rtsps:') || !parsedRtsp.hostname) {
    res.status(400).json({
      reachable: false,
      browserPlayable: false,
      message: 'URL ต้องใช้โปรโตคอล rtsp:// หรือ rtsps:// และระบุโฮสต์ให้ครบถ้วน',
    });
    return;
  }

  let bridgeValid = false;
  if (bridgeStreamUrl && bridgeStreamUrl.trim()) {
    try {
      const parsedBridge = new URL(bridgeStreamUrl.trim());
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsedBridge.protocol)) {
        res.status(400).json({
          reachable: false,
          browserPlayable: false,
          message: 'Bridge Stream URL ต้องใช้โปรโตคอล http/https/ws/wss',
        });
        return;
      }
      bridgeValid = true;
    } catch {
      res.status(400).json({
        reachable: false,
        browserPlayable: false,
        message: 'รูปแบบ Bridge Stream URL ไม่ถูกต้อง',
      });
      return;
    }
  }

  res.json({
    reachable: false,
    browserPlayable: bridgeValid,
    requiresServerMediaBridge: true,
    message: bridgeValid
      ? 'ตรวจสอบรูปแบบ Bridge URL (WebRTC/HLS/MJPEG) ถูกต้อง — กรุณาทดสอบภาพบนเครือข่ายภายในโรงงาน'
      : 'เบราว์เซอร์ไม่สามารถเปิด RTSP โดยตรงได้ ต้องติดตั้ง Media Bridge (เช่น MediaMTX หรือ FFmpeg RTSP-to-MJPEG) บนเซิร์ฟเวอร์ภายใน',
  });
});

apiRouter.get('/ai-models', (_req, res) => {
  res.json(getAIModels());
});

apiRouter.put('/ai-models/:id', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const existing = getAIModels().find((m) => m.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Model not found' });
    return;
  }

  const b = req.body as Partial<AIModelConfig>;
  const now = new Date().toISOString();

  if (b.framework !== undefined && !VALID_FRAMEWORKS.has(b.framework)) {
    res.status(400).json({ error: 'Framework ของโมเดลไม่ถูกต้อง' });
    return;
  }
  if (b.status !== undefined && !VALID_MODEL_STATUSES.has(b.status)) {
    res.status(400).json({ error: 'สถานะโมเดลไม่ถูกต้อง' });
    return;
  }
  if (b.minConfidence !== undefined && (!Number.isFinite(b.minConfidence) || b.minConfidence < 0 || b.minConfidence > 1)) {
    res.status(400).json({ error: 'minConfidence ต้องอยู่ระหว่าง 0 ถึง 1' });
    return;
  }
  if (b.validatedSamples !== undefined && (!Number.isFinite(b.validatedSamples) || b.validatedSamples < 0)) {
    res.status(400).json({ error: 'validatedSamples ต้องไม่ติดลบ' });
    return;
  }
  if (
    b.validatedAccuracy !== undefined &&
    b.validatedAccuracy !== null &&
    (!Number.isFinite(b.validatedAccuracy) || b.validatedAccuracy < 0 || b.validatedAccuracy > 100)
  ) {
    res.status(400).json({ error: 'validatedAccuracy ต้องอยู่ระหว่าง 0 ถึง 100 หรือ null' });
    return;
  }

  const nextEndpointUrl = b.endpointUrl !== undefined ? b.endpointUrl.trim() : existing.endpointUrl.trim();
  const nextStatus = b.status ?? existing.status;

  if (nextEndpointUrl) {
    const check = validateVisionEndpointUrl(nextEndpointUrl);
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }
  } else if (nextStatus === 'active') {
    res.status(400).json({
      error: 'ไม่สามารถตั้งสถานะ ACTIVE ได้หากยังไม่มี Endpoint URL ของบริการ AI',
    });
    return;
  }

  runInTransaction(() => {
    db.prepare(
      `UPDATE AIModels
       SET name = COALESCE(?, name),
           framework = COALESCE(?, framework),
           version = COALESCE(?, version),
           endpoint_url = ?,
           status = ?,
           min_confidence = COALESCE(?, min_confidence),
           validated_samples = COALESCE(?, validated_samples),
           validated_accuracy = ?,
           notes = COALESCE(?, notes),
           updated_at = ?
       WHERE id = ?`
    ).run(
      b.name?.trim() ?? null,
      b.framework ?? null,
      b.version?.trim() ?? null,
      nextEndpointUrl,
      nextStatus,
      b.minConfidence ?? null,
      b.validatedSamples !== undefined ? Math.floor(b.validatedSamples) : null,
      b.validatedAccuracy === undefined ? existing.validatedAccuracy : b.validatedAccuracy,
      b.notes ?? null,
      now,
      req.params.id
    );
    writeAuditLog('qa_engineer', 'UPDATE_AI_MODEL', 'AIModel', req.params.id, `Status: ${nextStatus}`);
  });
  res.json(getAIModels());
});

apiRouter.post('/ai-models/auto-connect-opencv', async (req, res, next) => {
  try {
    const rawMode = isPlainObject(req.body) && req.body.mode === 'wasm' ? 'wasm' : 'hybrid';
    const models = runInTransaction(() => autoConnectOpenCVModels(rawMode));
    const visionRuntime = await getVisionRuntimeStatus();
    res.json({
      ok: true,
      mode: rawMode,
      models,
      visionRuntime,
    });
  } catch (err) {
    next(err);
  }
});

apiRouter.post('/ai-models/:id/test', async (req, res, next) => {
  try {
    const model = getAIModels().find((m) => m.id === req.params.id);
    if (!model) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }

    const now = new Date().toISOString();
    const trimmedUrl = model.endpointUrl.trim();
    if (!trimmedUrl) {
      db.prepare(
        'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
      ).run('not_configured', now, 'ยังไม่ได้กรอก Endpoint URL', now, model.id);
      res.json({
        connected: false,
        status: 'not_configured',
        message: 'ยังไม่ได้กำหนด Endpoint URL ของบริการ Python AI',
        models: getAIModels(),
      });
      return;
    }

    const urlCheck = validateVisionEndpointUrl(trimmedUrl);
    if (!urlCheck.valid) {
      res.status(400).json({ connected: false, message: urlCheck.reason });
      return;
    }

    if (trimmedUrl.toLowerCase() === 'builtin://opencv-wasm') {
      const wasm = await getOpenCVWasmInfo();
      if (wasm.ready && model.framework === 'opencv_custom') {
        const msg = `เชื่อมต่อ Built-in OpenCV WASM (${wasm.version}) สำเร็จ — พร้อมตรวจงานอัตโนมัติ`;
        db.prepare(
          'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
        ).run('active', now, msg, now, model.id);
        res.json({ connected: true, status: 'active', message: msg, models: getAIModels() });
      } else {
        const msg =
          model.framework !== 'opencv_custom'
            ? 'builtin://opencv-wasm ใช้ได้เฉพาะ Framework แบบ OpenCV (opencv_custom)'
            : 'Built-in OpenCV WASM ไม่พร้อมใช้งาน';
        db.prepare(
          'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
        ).run('offline', now, msg, now, model.id);
        res.json({ connected: false, status: 'offline', message: msg, models: getAIModels() });
      }
      return;
    }

    let healthUrl = trimmedUrl;
    try {
      const u = new URL(trimmedUrl);
      healthUrl = `${u.origin}/health`;
    } catch {
      // keep original
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const resp = await fetch(healthUrl, { signal: controller.signal, redirect: 'manual' });
      if (resp.status >= 300 && resp.status < 400) {
        const msg = 'Endpoint พยายาม Redirect ออกนอกเส้นทางที่อนุญาต (ถูกบล็อก)';
        db.prepare(
          'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
        ).run('offline', now, msg, now, model.id);
        res.json({ connected: false, status: 'offline', message: msg, models: getAIModels() });
        return;
      }
      if (!resp.ok) {
        if (model.framework === 'opencv_custom') {
          const wasm = await getOpenCVWasmInfo();
          if (wasm.ready) {
            const msg = `Python Endpoint ตอบ HTTP ${resp.status} — สลับใช้ Built-in OpenCV WASM (${wasm.version}) อัตโนมัติ`;
            db.prepare(
              'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
            ).run('active', now, msg, now, model.id);
            res.json({ connected: true, status: 'active', message: msg, models: getAIModels() });
            return;
          }
        }
        const msg = `Endpoint ตอบกลับ HTTP ${resp.status}`;
        db.prepare(
          'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
        ).run('offline', now, msg, now, model.id);
        res.json({ connected: false, status: 'offline', message: msg, models: getAIModels() });
        return;
      }
      let healthJson: Record<string, unknown> = {};
      try {
        healthJson = (await resp.json()) as Record<string, unknown>;
      } catch {
        healthJson = {};
      }
      const isVisionHealth =
        healthJson.engine === 'python-opencv-fastapi' ||
        (typeof healthJson.opencv_version === 'string' && healthJson.opencv_version.trim().length > 0) ||
        typeof healthJson.models_loaded === 'boolean';

      if (!isVisionHealth) {
        if (model.framework === 'opencv_custom') {
          const wasm = await getOpenCVWasmInfo();
          if (wasm.ready) {
            const msg = `ยังไม่พบ Python OpenCV Service ที่พอร์ตนี้ — ใช้ Built-in OpenCV WASM (${wasm.version}) อัตโนมัติ`;
            db.prepare(
              'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
            ).run('active', now, msg, now, model.id);
            res.json({ connected: true, status: 'active', message: msg, models: getAIModels() });
            return;
          }
        }
        const msg = 'พบบริการ HTTP ที่ /health แต่ไม่ใช่ Python Vision AI Engine';
        db.prepare(
          'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
        ).run('offline', now, msg, now, model.id);
        res.json({ connected: false, status: 'offline', message: msg, models: getAIModels() });
        return;
      }

      const msg =
        model.framework === 'opencv_custom'
          ? 'เชื่อมต่อ Python OpenCV FastAPI (/health) สำเร็จ — พร้อมตรวจงานอัตโนมัติ'
          : 'เชื่อมต่อ Python AI Engine (/health) สำเร็จ — พร้อมสำหรับการทดสอบ Golden Samples';
      db.prepare(
        'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
      ).run('active', now, msg, now, model.id);
      res.json({ connected: true, status: 'active', message: msg, models: getAIModels() });
    } catch (err) {
      if (model.framework === 'opencv_custom') {
        const wasm = await getOpenCVWasmInfo();
        if (wasm.ready) {
          const msg = `Python FastAPI ยังไม่เปิดทำงาน — ใช้ Built-in OpenCV WASM (${wasm.version}) ประมวลผลอัตโนมัติแทนแล้ว`;
          db.prepare(
            'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
          ).run('active', now, msg, now, model.id);
          res.json({ connected: true, status: 'active', message: msg, models: getAIModels() });
          return;
        }
      }
      const msg = `ไม่สามารถเชื่อมต่อ Python AI Service (${err instanceof Error ? err.message : 'Connection refused'})`;
      db.prepare(
        'UPDATE AIModels SET status = ?, last_health_check = ?, last_health_message = ?, updated_at = ? WHERE id = ?'
      ).run('offline', now, msg, now, model.id);
      res.json({ connected: false, status: 'offline', message: msg, models: getAIModels() });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/checklists', (_req, res) => {
  res.json(getTrialChecklists());
});

apiRouter.post('/checklists', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const c = req.body as unknown as TrialChecklist;
  if (!c.title?.trim() || !c.testerName?.trim()) {
    res.status(400).json({ error: 'กรุณาระบุชื่อรายการตรวจสอบและชื่อผู้ทดสอบ (Tester Name)' });
    return;
  }

  const lineId = (c.lineId || 'HE1').trim();
  if (!productionLineExists(lineId)) {
    res.status(400).json({ error: `สายการผลิตไม่ถูกต้อง: ${lineId}` });
    return;
  }

  if (!Array.isArray(c.items) || c.items.length === 0) {
    res.status(400).json({ error: 'รายการตรวจสอบ (items) ต้องไม่ว่างเปล่า' });
    return;
  }
  for (const item of c.items) {
    if (!item || !item.code || !VALID_CHECKLIST_STATUSES.has(item.status)) {
      res.status(400).json({ error: `สถานะรายการตรวจสอบไม่ถูกต้อง (${item?.code || 'unknown'})` });
      return;
    }
  }

  // Server-side safety gate enforcement: never trust client-asserted approval flags
  // when critical safety checks fail or pending items block readiness.
  const serverSummary = calculateChecklistSummary({
    items: c.items,
    testerName: c.testerName.trim(),
    lineId,
    partNumber: c.partNumber || 'HE-4020-A',
    offlineShadowTrialApproved: Boolean(c.offlineShadowTrialApproved),
    productionAiApproved: Boolean(c.productionAiApproved),
  });

  if (c.offlineShadowTrialApproved && !serverSummary.offlineShadowTrialReady) {
    res.status(400).json({
      error: 'ไม่สามารถอนุมัติ Offline / Shadow Trial ได้เนื่องจากยังมีรายการไม่ผ่านหรือรายการ Critical Safety ค้างตรวจสอบ',
    });
    return;
  }
  if (c.productionAiApproved && (serverSummary.readinessStatus !== 'READY FOR TRIAL' || serverSummary.pendingCount > 0)) {
    res.status(400).json({
      error: 'ไม่สามารถอนุมัติ Production AI ได้จนกว่ารายการตรวจสอบทั้งหมดจะพร้อม (READY FOR TRIAL)',
    });
    return;
  }

  const safeOfflineApproved = serverSummary.offlineShadowTrialReady && Boolean(c.offlineShadowTrialApproved);
  const safeProdApproved =
    serverSummary.readinessStatus === 'READY FOR TRIAL' &&
    serverSummary.pendingCount === 0 &&
    Boolean(c.productionAiApproved);

  const id = c.id || `chk-${Date.now()}`;
  const now = new Date().toISOString();

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO TrialChecklists
       (id, title, test_date, line_id, part_number, camera_model, ai_model_version, tester_name, reviewer_name, comments, evidence_attachment, offline_shadow_trial_approved, production_ai_approved, production_approval_notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         test_date = excluded.test_date,
         line_id = excluded.line_id,
         part_number = excluded.part_number,
         camera_model = excluded.camera_model,
         ai_model_version = excluded.ai_model_version,
         tester_name = excluded.tester_name,
         reviewer_name = excluded.reviewer_name,
         comments = excluded.comments,
         evidence_attachment = excluded.evidence_attachment,
         offline_shadow_trial_approved = excluded.offline_shadow_trial_approved,
         production_ai_approved = excluded.production_ai_approved,
         production_approval_notes = excluded.production_approval_notes,
         updated_at = excluded.updated_at`
    ).run(
      id,
      c.title.trim(),
      c.testDate || now.slice(0, 10),
      lineId,
      c.partNumber || 'HE-4020-A',
      c.cameraModel || '',
      c.aiModelVersion || 'NONE',
      c.testerName.trim(),
      c.reviewerName || '',
      c.comments || '',
      c.evidenceAttachment || '',
      safeOfflineApproved ? 1 : 0,
      safeProdApproved ? 1 : 0,
      c.productionApprovalNotes || '',
      c.createdAt || now,
      now
    );

    db.prepare('DELETE FROM ChecklistItems WHERE checklist_id = ?').run(id);
    const insertItem = db.prepare(
      `INSERT INTO ChecklistItems (id, checklist_id, category, category_title, code, title_th, title_en, critical_safety, status, comment, evidence_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const item of c.items) {
      insertItem.run(
        `${id}-${item.code}`,
        id,
        item.category,
        item.categoryTitle,
        item.code,
        item.titleTh,
        item.titleEn,
        item.criticalSafety ? 1 : 0,
        item.status,
        item.comment || '',
        item.evidenceNote || ''
      );
    }

    writeAuditLog(c.testerName.trim(), 'SAVE_TRIAL_CHECKLIST', 'TrialChecklist', id, `${lineId} | ${c.partNumber}`);
  });

  res.status(201).json(getTrialChecklists());
});

apiRouter.get('/checklists/:id/csv', (req, res) => {
  const found = getTrialChecklists().find((c) => c.id === req.params.id);
  if (!found) {
    res.status(404).json({ error: 'Checklist not found' });
    return;
  }
  const csv = exportChecklistToCsv(found);
  const safeLine = found.lineId.replace(/[^A-Za-z0-9_-]/g, '');
  const safeDate = found.testDate.replace(/[^0-9-]/g, '');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="checklist-${safeLine}-${safeDate}.csv"`);
  res.send(csv);
});

apiRouter.get('/audit-logs', (_req, res) => {
  res.json(getAuditLogs(150));
});

apiRouter.get('/settings', (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM SystemSettings ORDER BY key ASC').all() as Array<{
    key: string;
    value: string;
  }>;
  const settings: Record<string, string> = {};
  for (const r of rows) settings[r.key] = r.value;
  res.json(settings);
});

apiRouter.put('/settings', (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }
  const updates = req.body as Record<string, unknown>;
  if (
    ('plc_integration_enabled' in updates && String(updates.plc_integration_enabled) !== 'false') ||
    'plc_mode' in updates
  ) {
    res.status(403).json({
      error: 'PLC Automatic Reject ถูกล็อกปิดถาวรเพื่อความปลอดภัย ไม่สามารถเปิดใช้งานผ่าน Settings API ได้',
    });
    return;
  }

  const validKeys = Object.keys(updates).filter((k) => ALLOWED_SETTINGS_KEYS.has(k));
  if (validKeys.length === 0) {
    res.status(400).json({ error: 'ไม่พบคีย์การตั้งค่าที่อนุญาตให้แก้ไข' });
    return;
  }

  if (updates.python_ai_base_url !== undefined) {
    const urlCheck = validateVisionEndpointUrl(String(updates.python_ai_base_url));
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }
  }

  const now = new Date().toISOString();
  runInTransaction(() => {
    const stmt = db.prepare(
      'INSERT INTO SystemSettings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );
    for (const k of validKeys) {
      stmt.run(k, String(updates[k] ?? ''), now);
    }
    writeAuditLog('qa_engineer', 'UPDATE_SYSTEM_SETTINGS', 'SystemSettings', 'global', validKeys.join(', '));
  });

  res.json({ ok: true, updatedKeys: validKeys });
});
