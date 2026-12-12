import type {
  AIModelConfig,
  AuditLogEntry,
  CameraConfiguration,
  DashboardSummary,
  ImageQualityMetrics,
  InspectionRecord,
  InspectionResultPayload,
  ModuleConfig,
  ModuleSlug,
  PalletCountingRecord,
  PartNumber,
  ProductionLine,
  TrialChecklist,
  VisionRuntimeStatus,
} from '../types/vision';

export interface BootstrapPayload {
  productionLines: ProductionLine[];
  partNumbers: PartNumber[];
  cameras: CameraConfiguration[];
  aiModels: AIModelConfig[];
  moduleConfigs: Record<ModuleSlug, ModuleConfig>;
  settings: Record<string, string>;
  visionRuntime?: VisionRuntimeStatus;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      errMsg = data.error || data.message || errMsg;
    } catch {
      // ignore parse error
    }
    throw new Error(errMsg);
  }
  return (await res.json()) as T;
}

export const apiClient = {
  getBootstrap: () => requestJson<BootstrapPayload>('/api/bootstrap'),

  getDashboard: (filters: {
    dateFrom?: string;
    dateTo?: string;
    lineId?: string;
    partNumber?: string;
    moduleSlug?: string;
    status?: string;
  }) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    return requestJson<DashboardSummary>(`/api/dashboard?${params.toString()}`);
  },

  runInspection: (
    moduleSlug: ModuleSlug,
    payload: {
      imageDataUrl: string;
      imageWidth: number;
      imageHeight: number;
      partNumber: string;
      lineId: string;
      modelId?: string | null;
      configOverride?: Partial<ModuleConfig>;
      clientQuality?: ImageQualityMetrics;
    }
  ) =>
    requestJson<InspectionResultPayload>(`/api/inspect/${moduleSlug}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveModuleConfig: (moduleSlug: ModuleSlug, config: ModuleConfig) =>
    requestJson<ModuleConfig>(`/api/module-configs/${moduleSlug}`, {
      method: 'PUT',
      body: JSON.stringify(config),
    }),

  getRecords: (filters: {
    lineId?: string;
    moduleSlug?: string;
    status?: string;
    search?: string;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== '') params.set(k, String(v));
    });
    return requestJson<InspectionRecord[]>(`/api/records?${params.toString()}`);
  },

  getRecordImage: (id: string) =>
    requestJson<{ imageDataUrl: string; width: number; height: number }>(`/api/records/${id}/image`),

  saveRecord: (payload: {
    moduleSlug: ModuleSlug;
    lineId: string;
    partNumber: string;
    result: string;
    defectType: string;
    confidence: number | null;
    aiModelVersion: string;
    operatorName: string;
    processingTimeMs: number;
    notes: string;
    imageDataUrl?: string | null;
    imageWidth?: number;
    imageHeight?: number;
    metadata?: Record<string, unknown>;
    palletSummary?: Record<string, unknown>;
  }) =>
    requestJson<{ id: string; inspectionCode: string; createdAt: string }>('/api/records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteRecord: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/records/${id}`, { method: 'DELETE' }),

  getPalletRecords: () => requestJson<PalletCountingRecord[]>('/api/pallet-records'),

  createPartNumber: (payload: Partial<PartNumber>) =>
    requestJson<PartNumber[]>('/api/part-numbers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deletePartNumber: (id: string) =>
    requestJson<PartNumber[]>(`/api/part-numbers/${id}`, { method: 'DELETE' }),

  createCamera: (payload: Partial<CameraConfiguration>) =>
    requestJson<CameraConfiguration[]>('/api/cameras', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCamera: (id: string, payload: Partial<CameraConfiguration>) =>
    requestJson<CameraConfiguration[]>(`/api/cameras/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  checkRtspCamera: (payload: { rtspUrl: string; bridgeStreamUrl?: string }) =>
    requestJson<{
      reachable: boolean;
      browserPlayable: boolean;
      requiresServerMediaBridge: boolean;
      message: string;
    }>('/api/cameras/rtsp-check', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAIModel: (id: string, payload: Partial<AIModelConfig>) =>
    requestJson<AIModelConfig[]>(`/api/ai-models/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testAIModel: (id: string) =>
    requestJson<{
      connected: boolean;
      status: string;
      message: string;
      models: AIModelConfig[];
    }>(`/api/ai-models/${id}/test`, { method: 'POST' }),

  getVisionRuntime: () => requestJson<VisionRuntimeStatus>('/api/vision-runtime'),

  autoConnectOpenCV: (mode: 'hybrid' | 'wasm' = 'hybrid') =>
    requestJson<{
      ok: boolean;
      mode: 'hybrid' | 'wasm';
      models: AIModelConfig[];
      visionRuntime: VisionRuntimeStatus;
    }>('/api/ai-models/auto-connect-opencv', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),

  getChecklists: () => requestJson<TrialChecklist[]>('/api/checklists'),

  saveChecklist: (checklist: TrialChecklist) =>
    requestJson<TrialChecklist[]>('/api/checklists', {
      method: 'POST',
      body: JSON.stringify(checklist),
    }),

  getAuditLogs: () => requestJson<AuditLogEntry[]>('/api/audit-logs'),

  updateSettings: (settings: Record<string, string>) =>
    requestJson<{ ok: boolean }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
};
