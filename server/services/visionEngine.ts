import type {
  AIModelConfig,
  DetectionBox,
  ImageQualityMetrics,
  InspectionResultPayload,
  ModuleConfig,
  ModuleSlug,
} from '../../src/types/vision';
import {
  evaluatePalletCount,
  evaluateTubePositions,
  validateCalibration,
} from '../../src/utils/inspectionLogic';
import { getAIModels, getModuleConfig } from '../db';
import { runOpenCVWasmInspection } from './opencvWasmEngine';

export interface InspectionRequestInput {
  moduleSlug: ModuleSlug;
  imageDataUrl: string;
  imageWidth: number;
  imageHeight: number;
  partNumber: string;
  lineId: string;
  modelId?: string | null;
  configOverride?: Partial<ModuleConfig>;
  clientQuality?: ImageQualityMetrics;
}

const VALID_INSPECTION_STATUSES = new Set(['OK', 'NG', 'REVIEW', 'ERROR', 'HOLD']);

function isBlockedInternalOrMetadataHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host.startsWith('fe80:') ||
    host.startsWith('::ffff:169.254.') ||
    host === '::ffff:0.0.0.0' ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return true;
  }
  return false;
}

/**
 * Validates outbound AI service URLs to prevent SSRF against cloud metadata endpoints
 * while allowing explicitly allowlisted local/internal Vision AI servers.
 */
export function validateVisionEndpointUrl(rawUrl: string): { valid: boolean; reason?: string } {
  if (!rawUrl || !rawUrl.trim()) {
    return { valid: false, reason: 'URL ว่างเปล่า' };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.toLowerCase() === 'builtin://opencv-wasm') {
    return { valid: true };
  }
  if (trimmed.length > 2048) {
    return { valid: false, reason: 'URL ยาวเกินกำหนด' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'รูปแบบ URL ไม่ถูกต้อง' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'รองรับเฉพาะโปรโตคอล http: หรือ https:' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'ไม่อนุญาตให้ฝังข้อมูลรับรอง (username/password) ใน URL' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isBlockedInternalOrMetadataHost(host)) {
    return { valid: false, reason: 'ไม่อนุญาตให้เรียก link-local / metadata / wildcard address' };
  }

  const allowlistRaw = process.env.INTERNAL_AI_ALLOWLIST || '127.0.0.1,localhost';
  const allowedHosts = allowlistRaw
    .split(',')
    .map((h) => h.trim().toLowerCase().replace(/^\[|\]$/g, ''))
    .filter(Boolean);

  if (!allowedHosts.includes('*') && !allowedHosts.includes(host)) {
    return {
      valid: false,
      reason: `Host "${host}" ไม่อยู่ใน INTERNAL_AI_ALLOWLIST (${allowedHosts.join(', ')})`,
    };
  }
  return { valid: true };
}

function resolveModuleModel(moduleSlug: ModuleSlug, requestedModelId?: string | null): AIModelConfig | null {
  const models = getAIModels().filter((m) => m.moduleSlug === moduleSlug);
  if (requestedModelId) {
    const exact = models.find((m) => m.id === requestedModelId);
    if (exact) return exact;
  }
  return models[0] || null;
}

function buildNotConfiguredResult(
  moduleSlug: ModuleSlug,
  model: AIModelConfig | null,
  startedAt: number,
  extra?: Partial<InspectionResultPayload>
): InspectionResultPayload {
  return {
    moduleSlug,
    status: 'REVIEW',
    errorCode: 'AI_MODEL_NOT_CONFIGURED',
    message:
      'AI MODEL NOT CONFIGURED — ยังไม่ได้เชื่อมต่อโมเดล AI ที่ผ่านการฝึกสอน ระบบไม่อนุมัติผล OK อัตโนมัติ',
    defectClassification: ['AI_MODEL_NOT_CONFIGURED'],
    detections: [],
    confidence: null,
    modelVersion: model ? model.version : 'NONE',
    modelConfigured: false,
    processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
    errorDetails:
      'กรุณาเชื่อมต่อ Python FastAPI/YOLO/OpenCV Service ในหน้า "จัดการโมเดล AI" หรือบันทึกผลโดยการตรวจประเมินจากผู้ปฏิบัติงาน (Operator Review)',
    ...extra,
  };
}

async function callExternalVisionService(
  model: AIModelConfig,
  input: InspectionRequestInput,
  mergedConfig: ModuleConfig
): Promise<{
  ok: boolean;
  engineRuntime?: InspectionResultPayload['engineRuntime'];
  data?: {
    status: InspectionResultPayload['status'];
    defectClassification?: string[];
    detections?: DetectionBox[];
    confidence?: number | null;
    detectedTubeCenters?: Array<{ id: string; x: number; y: number }>;
    errorDetails?: string;
  };
  error?: string;
}> {
  const endpoint = model.endpointUrl.trim();
  const urlCheck = validateVisionEndpointUrl(endpoint);
  if (!urlCheck.valid) {
    return { ok: false, error: `Endpoint ถูกปฏิเสธ: ${urlCheck.reason}` };
  }

  const isOpenCvModel = model.framework === 'opencv_custom';

  if (endpoint.toLowerCase() === 'builtin://opencv-wasm') {
    if (!isOpenCvModel) {
      return {
        ok: false,
        error: 'Built-in OpenCV WASM รองรับเฉพาะ Framework แบบ OpenCV (opencv_custom)',
      };
    }
    try {
      const wasmRes = await runOpenCVWasmInspection(
        input.moduleSlug,
        input.imageDataUrl,
        input.partNumber,
        mergedConfig
      );
      return {
        ok: true,
        engineRuntime: 'builtin-opencv-wasm',
        data: {
          status: wasmRes.status,
          defectClassification: wasmRes.defectClassification,
          detections: wasmRes.detections,
          confidence: wasmRes.confidence,
          detectedTubeCenters: wasmRes.detectedTubeCenters,
          errorDetails: wasmRes.errorDetails,
        },
      };
    } catch (err) {
      return {
        ok: false,
        error: `OpenCV WASM ประมวลผลไม่สำเร็จ: ${err instanceof Error ? err.message : 'Unknown error'}`,
      };
    }
  }

  const controller = new AbortController();
  const timeoutMs = isOpenCvModel ? 2500 : 8000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let remoteError = 'AI Service Unreachable';

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'manual',
      signal: controller.signal,
      body: JSON.stringify({
        module_slug: input.moduleSlug,
        part_number: input.partNumber,
        line_id: input.lineId,
        image_data_url: input.imageDataUrl,
        image_width: input.imageWidth,
        image_height: input.imageHeight,
        config: mergedConfig,
      }),
    });
    if (response.status >= 300 && response.status < 400) {
      remoteError = 'AI Service พยายาม Redirect ออกนอกเส้นทางที่อนุญาต (ถูกบล็อก)';
    } else if (!response.ok) {
      remoteError = `AI Service ตอบกลับ HTTP ${response.status}`;
    } else {
      const json = (await response.json()) as Record<string, unknown>;
      const rawStatus = typeof json.status === 'string' ? json.status : 'REVIEW';
      const safeStatus: InspectionResultPayload['status'] = VALID_INSPECTION_STATUSES.has(rawStatus)
        ? (rawStatus as InspectionResultPayload['status'])
        : 'REVIEW';
      const rawConf = typeof json.confidence === 'number' && Number.isFinite(json.confidence) ? json.confidence : null;
      const clampedConf = rawConf !== null ? Math.min(1, Math.max(0, rawConf)) : null;

      return {
        ok: true,
        engineRuntime:
          json.engine === 'python-opencv-fastapi' || isOpenCvModel
            ? 'python-opencv-fastapi'
            : 'external-ai-service',
        data: {
          status: safeStatus,
          defectClassification: Array.isArray(json.defect_classification)
            ? json.defect_classification.filter((x): x is string => typeof x === 'string')
            : [],
          detections: Array.isArray(json.detections) ? (json.detections as DetectionBox[]) : [],
          confidence: clampedConf,
          detectedTubeCenters: Array.isArray(json.detected_tube_centers)
            ? (json.detected_tube_centers as Array<{ id: string; x: number; y: number }>)
            : undefined,
          errorDetails: typeof json.error_details === 'string' ? json.error_details : undefined,
        },
      };
    }
  } catch (err) {
    remoteError =
      err instanceof Error ? `ไม่สามารถติดต่อ AI Service: ${err.message}` : 'AI Service Unreachable';
  } finally {
    clearTimeout(timeout);
  }

  if (isOpenCvModel) {
    try {
      const wasmRes = await runOpenCVWasmInspection(
        input.moduleSlug,
        input.imageDataUrl,
        input.partNumber,
        mergedConfig
      );
      return {
        ok: true,
        engineRuntime: 'builtin-opencv-wasm',
        data: {
          status: wasmRes.status,
          defectClassification: wasmRes.defectClassification,
          detections: wasmRes.detections,
          confidence: wasmRes.confidence,
          detectedTubeCenters: wasmRes.detectedTubeCenters,
          errorDetails: wasmRes.errorDetails,
        },
      };
    } catch (wasmErr) {
      return {
        ok: false,
        error: `${remoteError} | OpenCV WASM Fallback Error: ${wasmErr instanceof Error ? wasmErr.message : 'Unknown error'}`,
      };
    }
  }

  return { ok: false, error: remoteError };
}

function getMergedConfig(moduleSlug: ModuleSlug, override?: Partial<ModuleConfig>): ModuleConfig {
  const stored = getModuleConfig(moduleSlug);
  const base: ModuleConfig = stored || {
    moduleSlug,
    selectedCameraId: 'cam-usb-default',
    selectedLineId: 'HE1',
    selectedPartNumber: 'HE-4020-A',
    roi: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
    calibration: { isCalibrated: false, referencePixels: 0, referenceMm: 0, pixelsPerMm: 0 },
    referenceTubes: [],
    referenceImageDataUrl: null,
    referenceImagesByPart: {},
    palletLayout: { rows: 4, cols: 6, targetQuantity: 24, overlapIouThreshold: 0.45, allowDuplicateIds: false },
    finStandards: { bentThreshold: 0.65, crushedThreshold: 0.7, tornThreshold: 0.75, missingFinAllowed: false, minConfidence: 0.75 },
    tubeEndStandards: { tubeType: 'Copper 9.52mm', minCircularity: 0.82, maxEccentricity: 0.25, maxDentRatio: 0.12, edgeSensitivity: 45 },
    returnBendStandards: { maxOffsetPx: 18, checkOrientation: true, checkWrongConnection: true, checkExcessBend: true },
    tubePositionTolerancePx: 15,
    aiModelId: null,
    updatedAt: new Date().toISOString(),
  };
  return { ...base, ...override };
}

function validateCommonImageInput(input: InspectionRequestInput): string | null {
  if (!input.imageDataUrl || !input.imageDataUrl.startsWith('data:image/')) {
    return 'ไม่พบข้อมูลภาพสำหรับตรวจสอบ หรือไฟล์ภาพไม่ถูกต้อง';
  }
  if (input.imageWidth < 32 || input.imageHeight < 32) {
    return 'ความละเอียดภาพต่ำเกินไปสำหรับการตรวจสอบ';
  }
  if (input.clientQuality && !input.clientQuality.qualityOk) {
    return `คุณภาพภาพไม่ผ่านเกณฑ์: ${input.clientQuality.qualityIssues.join(', ')}`;
  }
  return null;
}

export async function inspectFinDamage(input: InspectionRequestInput): Promise<InspectionResultPayload> {
  const startedAt = performance.now();
  const imgErr = validateCommonImageInput(input);
  const cfg = getMergedConfig('fin-damage', input.configOverride);
  const model = resolveModuleModel('fin-damage', input.modelId ?? cfg.aiModelId);

  if (imgErr) {
    return {
      moduleSlug: 'fin-damage',
      status: 'REVIEW',
      errorCode: 'IMAGE_QUALITY_INSUFFICIENT',
      message: imgErr,
      defectClassification: ['ImageQualityInsufficient'],
      detections: [],
      confidence: null,
      modelVersion: model?.version || 'NONE',
      modelConfigured: Boolean(model && model.status === 'active' && model.endpointUrl),
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: imgErr,
      imageQuality: input.clientQuality,
    };
  }

  if (!model || model.status !== 'active' || !model.endpointUrl.trim()) {
    return buildNotConfiguredResult('fin-damage', model, startedAt, {
      imageQuality: input.clientQuality,
    });
  }

  const remote = await callExternalVisionService(model, input, cfg);
  if (!remote.ok || !remote.data) {
    return {
      moduleSlug: 'fin-damage',
      status: 'ERROR',
      errorCode: 'AI_SERVICE_UNREACHABLE',
      message: 'ไม่สามารถเชื่อมต่อบริการ AI ตรวจสอบครีบ (Fin Damage) ได้ — เข้าสู่โหมด Fail-Safe',
      defectClassification: ['ServiceUnavailable'],
      detections: [],
      confidence: null,
      modelVersion: model.version,
      modelConfigured: true,
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: remote.error || 'Unknown AI service error',
    };
  }

  const conf = remote.data.confidence ?? null;
  const lowConf = conf !== null && conf < cfg.finStandards.minConfidence;
  const runtimeLabel =
    remote.engineRuntime === 'builtin-opencv-wasm'
      ? 'OpenCV WASM (Built-in)'
      : remote.engineRuntime === 'python-opencv-fastapi'
      ? 'Python OpenCV FastAPI'
      : 'AI Service';

  return {
    moduleSlug: 'fin-damage',
    status: lowConf ? 'REVIEW' : remote.data.status,
    errorCode: lowConf ? 'LOW_CONFIDENCE' : null,
    message:
      lowConf && conf !== null
        ? `ค่าความเชื่อมั่นต่ำกว่าเกณฑ์ (${(conf * 100).toFixed(1)}%) — ส่ง REVIEW`
        : `ประมวลผล Fin Damage ด้วย ${runtimeLabel} สำเร็จ`,
    defectClassification: remote.data.defectClassification || [],
    detections: remote.data.detections || [],
    confidence: conf ?? null,
    modelVersion: model.version,
    modelConfigured: true,
    processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
    errorDetails: remote.data.errorDetails || null,
    engineRuntime: remote.engineRuntime ?? null,
  };
}

export async function inspectTubePosition(input: InspectionRequestInput): Promise<InspectionResultPayload> {
  const startedAt = performance.now();
  const cfg = getMergedConfig('tube-position', input.configOverride);
  const calCheck = validateCalibration(cfg.calibration);
  const model = resolveModuleModel('tube-position', input.modelId ?? cfg.aiModelId);
  const imgErr = validateCommonImageInput(input);

  if (imgErr) {
    return {
      moduleSlug: 'tube-position',
      status: 'REVIEW',
      errorCode: 'IMAGE_QUALITY_INSUFFICIENT',
      message: imgErr,
      defectClassification: ['ImageQualityInsufficient'],
      detections: [],
      confidence: null,
      modelVersion: model?.version || 'NONE',
      modelConfigured: Boolean(model && model.status === 'active' && model.endpointUrl),
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: imgErr,
      calibrationValid: calCheck.valid,
    };
  }

  if (cfg.referenceTubes.length === 0) {
    return {
      moduleSlug: 'tube-position',
      status: 'REVIEW',
      errorCode: 'REFERENCE_MISSING',
      message: 'ยังไม่ได้กำหนดตำแหน่งท่ออ้างอิง (Reference Template) สำหรับ Part Number นี้',
      defectClassification: ['ReferenceMissing'],
      detections: [],
      confidence: null,
      modelVersion: model?.version || 'NONE',
      modelConfigured: Boolean(model && model.status === 'active' && model.endpointUrl),
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: 'กรุณาเพิ่ม Reference Tube Points บนภาพต้นแบบก่อนตรวจสอบ',
      calibrationValid: calCheck.valid,
    };
  }

  if (!model || model.status !== 'active' || !model.endpointUrl.trim()) {
    return buildNotConfiguredResult('tube-position', model, startedAt, {
      calibrationValid: calCheck.valid,
      errorDetails: calCheck.valid
        ? 'AI MODEL NOT CONFIGURED — ยังไม่ได้เชื่อมต่อโมเดลตรวจจับตำแหน่งท่อ'
        : `AI MODEL NOT CONFIGURED และ ${calCheck.reason}`,
    });
  }

  const remote = await callExternalVisionService(model, input, cfg);
  if (!remote.ok || !remote.data) {
    return {
      moduleSlug: 'tube-position',
      status: 'ERROR',
      errorCode: 'AI_SERVICE_UNREACHABLE',
      message: 'ไม่สามารถเชื่อมต่อบริการ AI ตรวจตำแหน่งท่อได้ — เข้าสู่โหมด Fail-Safe',
      defectClassification: ['ServiceUnavailable'],
      detections: [],
      confidence: null,
      modelVersion: model.version,
      modelConfigured: true,
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: remote.error || 'Unknown AI service error',
      calibrationValid: calCheck.valid,
    };
  }

  const centers =
    remote.data.detectedTubeCenters ||
    (remote.data.detections || []).map((d) => ({
      id: d.id,
      x: d.bbox[0] + d.bbox[2] / 2,
      y: d.bbox[1] + d.bbox[3] / 2,
    }));

  const evalRes = evaluateTubePositions(
    centers,
    cfg.referenceTubes,
    cfg.tubePositionTolerancePx,
    input.imageWidth,
    input.imageHeight,
    cfg.calibration
  );

  return {
    moduleSlug: 'tube-position',
    status: evalRes.status,
    errorCode: evalRes.calibrationValid ? null : 'CALIBRATION_INVALID',
    message: evalRes.reason,
    defectClassification: evalRes.missingCount > 0 ? ['MissingTube'] : evalRes.outOfToleranceCount > 0 ? ['PositionDeviation'] : [],
    detections: remote.data.detections || [],
    confidence: remote.data.confidence ?? null,
    modelVersion: model.version,
    modelConfigured: true,
    processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
    errorDetails: evalRes.calibrationValid ? remote.data.errorDetails || null : calCheck.reason,
    tubeDeviations: evalRes.deviations,
    calibrationValid: evalRes.calibrationValid,
    engineRuntime: remote.engineRuntime ?? null,
  };
}

export async function inspectReturnBend(input: InspectionRequestInput): Promise<InspectionResultPayload> {
  const startedAt = performance.now();
  const cfg = getMergedConfig('return-bend', input.configOverride);
  const model = resolveModuleModel('return-bend', input.modelId ?? cfg.aiModelId);
  const imgErr = validateCommonImageInput(input);

  if (imgErr) {
    return {
      moduleSlug: 'return-bend',
      status: 'REVIEW',
      errorCode: 'IMAGE_QUALITY_INSUFFICIENT',
      message: imgErr,
      defectClassification: ['ImageQualityInsufficient'],
      detections: [],
      confidence: null,
      modelVersion: model?.version || 'NONE',
      modelConfigured: Boolean(model && model.status === 'active' && model.endpointUrl),
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: imgErr,
    };
  }

  const hasRef = Boolean(cfg.referenceImagesByPart?.[input.partNumber] || cfg.referenceImageDataUrl);
  if (!hasRef) {
    return {
      moduleSlug: 'return-bend',
      status: 'REVIEW',
      errorCode: 'REFERENCE_MISSING',
      message: `ยังไม่มีภาพ Master Reference สำหรับรุ่น ${input.partNumber}`,
      defectClassification: ['MasterReferenceMissing'],
      detections: [],
      confidence: null,
      modelVersion: model?.version || 'NONE',
      modelConfigured: Boolean(model && model.status === 'active' && model.endpointUrl),
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: 'กรุณาอัปโหลดหรือบันทึกภาพ Master Reference ของรุ่นนี้ก่อนทำการเปรียบเทียบ',
    };
  }

  if (!model || model.status !== 'active' || !model.endpointUrl.trim()) {
    return buildNotConfiguredResult('return-bend', model, startedAt);
  }

  const remote = await callExternalVisionService(model, input, cfg);
  if (!remote.ok || !remote.data) {
    return {
      moduleSlug: 'return-bend',
      status: 'ERROR',
      errorCode: 'AI_SERVICE_UNREACHABLE',
      message: 'ไม่สามารถเชื่อมต่อบริการ AI ตรวจสอบ Return Bend ได้ — เข้าสู่โหมด Fail-Safe',
      defectClassification: ['ServiceUnavailable'],
      detections: [],
      confidence: null,
      modelVersion: model.version,
      modelConfigured: true,
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: remote.error || 'Unknown AI service error',
    };
  }

  const runtimeLabel =
    remote.engineRuntime === 'builtin-opencv-wasm'
      ? 'OpenCV WASM (Built-in)'
      : remote.engineRuntime === 'python-opencv-fastapi'
      ? 'Python OpenCV FastAPI'
      : 'AI Service';

  return {
    moduleSlug: 'return-bend',
    status: remote.data.status,
    errorCode: null,
    message: `ประมวลผล Return Bend ด้วย ${runtimeLabel} สำเร็จ`,
    defectClassification: remote.data.defectClassification || [],
    detections: remote.data.detections || [],
    confidence: remote.data.confidence ?? null,
    modelVersion: model.version,
    modelConfigured: true,
    processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
    errorDetails: remote.data.errorDetails || null,
    engineRuntime: remote.engineRuntime ?? null,
  };
}

export async function inspectTubeEndDent(input: InspectionRequestInput): Promise<InspectionResultPayload> {
  const startedAt = performance.now();
  const cfg = getMergedConfig('tube-end-dent', input.configOverride);
  const model = resolveModuleModel('tube-end-dent', input.modelId ?? cfg.aiModelId);
  const imgErr = validateCommonImageInput(input);

  if (imgErr) {
    return {
      moduleSlug: 'tube-end-dent',
      status: 'REVIEW',
      errorCode: 'IMAGE_QUALITY_INSUFFICIENT',
      message: imgErr,
      defectClassification: ['ImageQualityInsufficient'],
      detections: [],
      confidence: null,
      modelVersion: model?.version || 'NONE',
      modelConfigured: Boolean(model && model.status === 'active' && model.endpointUrl),
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: imgErr,
      imageQuality: input.clientQuality,
    };
  }

  if (!model || model.status !== 'active' || !model.endpointUrl.trim()) {
    return buildNotConfiguredResult('tube-end-dent', model, startedAt, {
      imageQuality: input.clientQuality,
      errorDetails:
        'AI MODEL NOT CONFIGURED — แสดงเฉพาะผลการวิเคราะห์ Edge/Contour เบื้องต้นบนเบราว์เซอร์ (ยังไม่สามารถอนุมัติ OK อัตโนมัติได้)',
    });
  }

  const remote = await callExternalVisionService(model, input, cfg);
  if (!remote.ok || !remote.data) {
    return {
      moduleSlug: 'tube-end-dent',
      status: 'ERROR',
      errorCode: 'AI_SERVICE_UNREACHABLE',
      message: 'ไม่สามารถเชื่อมต่อบริการ AI ตรวจสอบรอยบุบปลายท่อได้ — เข้าสู่โหมด Fail-Safe',
      defectClassification: ['ServiceUnavailable'],
      detections: [],
      confidence: null,
      modelVersion: model.version,
      modelConfigured: true,
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: remote.error || 'Unknown AI service error',
      imageQuality: input.clientQuality,
    };
  }

  const runtimeLabel =
    remote.engineRuntime === 'builtin-opencv-wasm'
      ? 'OpenCV WASM (Built-in)'
      : remote.engineRuntime === 'python-opencv-fastapi'
      ? 'Python OpenCV FastAPI'
      : 'AI Service';

  return {
    moduleSlug: 'tube-end-dent',
    status: remote.data.status,
    errorCode: null,
    message: `ประมวลผล Tube End Dent ด้วย ${runtimeLabel} สำเร็จ`,
    defectClassification: remote.data.defectClassification || [],
    detections: remote.data.detections || [],
    confidence: remote.data.confidence ?? null,
    modelVersion: model.version,
    modelConfigured: true,
    processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
    errorDetails: remote.data.errorDetails || null,
    imageQuality: input.clientQuality,
    engineRuntime: remote.engineRuntime ?? null,
  };
}

export async function inspectPalletCount(input: InspectionRequestInput): Promise<InspectionResultPayload> {
  const startedAt = performance.now();
  const cfg = getMergedConfig('pallet-counting', input.configOverride);
  const model = resolveModuleModel('pallet-counting', input.modelId ?? cfg.aiModelId);
  const imgErr = validateCommonImageInput(input);

  if (imgErr) {
    return {
      moduleSlug: 'pallet-counting',
      status: 'REVIEW',
      errorCode: 'IMAGE_QUALITY_INSUFFICIENT',
      message: imgErr,
      defectClassification: ['ImageQualityInsufficient'],
      detections: [],
      confidence: null,
      modelVersion: model?.version || 'NONE',
      modelConfigured: false,
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: imgErr,
      palletSummary: {
        targetQuantity: cfg.palletLayout.targetQuantity,
        actualQuantity: 0,
        difference: -cfg.palletLayout.targetQuantity,
        countingStatus: 'REVIEW',
        missingPositions: [],
        duplicateIds: [],
        overlapDetected: false,
      },
    };
  }

  if (!model || model.status !== 'active' || !model.endpointUrl.trim()) {
    const fallbackEval = evaluatePalletCount([], cfg.palletLayout, false);
    return buildNotConfiguredResult('pallet-counting', model, startedAt, {
      palletSummary: {
        targetQuantity: fallbackEval.targetQuantity,
        actualQuantity: fallbackEval.actualQuantity,
        difference: fallbackEval.difference,
        countingStatus: fallbackEval.countingStatus,
        missingPositions: fallbackEval.missingPositions,
        duplicateIds: fallbackEval.duplicateIds,
        overlapDetected: fallbackEval.overlapDetected,
      },
    });
  }

  const remote = await callExternalVisionService(model, input, cfg);
  if (!remote.ok || !remote.data) {
    return {
      moduleSlug: 'pallet-counting',
      status: 'ERROR',
      errorCode: 'AI_SERVICE_UNREACHABLE',
      message: 'ไม่สามารถเชื่อมต่อบริการ AI นับชิ้นงานบนพาเลทได้ — เข้าสู่โหมด Fail-Safe',
      defectClassification: ['ServiceUnavailable'],
      detections: [],
      confidence: null,
      modelVersion: model.version,
      modelConfigured: true,
      processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
      errorDetails: remote.error || 'Unknown AI service error',
      palletSummary: {
        targetQuantity: cfg.palletLayout.targetQuantity,
        actualQuantity: 0,
        difference: -cfg.palletLayout.targetQuantity,
        countingStatus: 'REVIEW',
        missingPositions: [],
        duplicateIds: [],
        overlapDetected: false,
      },
    };
  }

  const evalRes = evaluatePalletCount(remote.data.detections || [], cfg.palletLayout, true);
  return {
    moduleSlug: 'pallet-counting',
    status: evalRes.inspectionStatus,
    errorCode: evalRes.countingStatus === 'REVIEW' ? 'COUNTING_AMBIGUITY' : null,
    message: evalRes.reason,
    defectClassification:
      evalRes.countingStatus === 'MATCH'
        ? []
        : [evalRes.countingStatus],
    detections: remote.data.detections || [],
    confidence: remote.data.confidence ?? null,
    modelVersion: model.version,
    modelConfigured: true,
    processingTimeMs: Number((performance.now() - startedAt).toFixed(1)),
    errorDetails: remote.data.errorDetails || null,
    palletSummary: {
      targetQuantity: evalRes.targetQuantity,
      actualQuantity: evalRes.actualQuantity,
      difference: evalRes.difference,
      countingStatus: evalRes.countingStatus,
      missingPositions: evalRes.missingPositions,
      duplicateIds: evalRes.duplicateIds,
      overlapDetected: evalRes.overlapDetected,
    },
    engineRuntime: remote.engineRuntime ?? null,
  };
}
