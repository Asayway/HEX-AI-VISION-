export type ModuleSlug =
  | 'fin-damage'
  | 'tube-position'
  | 'return-bend'
  | 'tube-end-dent'
  | 'pallet-counting';

export type NavPageId =
  | 'dashboard'
  | ModuleSlug
  | 'pre-trial-checklist'
  | 'inspection-history'
  | 'ai-models'
  | 'camera-config'
  | 'system-settings';

export type InspectionStatus = 'OK' | 'NG' | 'REVIEW' | 'ERROR' | 'HOLD';

export type CountingStatus = 'MATCH' | 'SHORTAGE' | 'EXCESS' | 'REVIEW';

export type ChecklistItemStatus = 'PASS' | 'FAIL' | 'PENDING' | 'N/A';

export type ReadinessSummaryStatus = 'READY FOR TRIAL' | 'NOT READY' | 'REQUIRES REVIEW';

export interface ProductionLine {
  id: string; // HE1..HE5
  name: string;
  description: string;
  active: boolean;
}

export interface PartNumber {
  id: string;
  code: string;
  name: string;
  modelSeries: string;
  tubeRows: number;
  tubeCols: number;
  tubeType: string;
  finPitchMm: number;
  palletTargetQty: number;
  createdAt: string;
}

export interface RoiBox {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
}

export interface CalibrationConfig {
  isCalibrated: boolean;
  referencePixels: number;
  referenceMm: number;
  pixelsPerMm: number;
  calibratedAt?: string | null;
  calibratedBy?: string | null;
  notes?: string;
}

export interface ReferenceTubePoint {
  id: string;
  row: number;
  col: number;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface PalletLayoutConfig {
  rows: number;
  cols: number;
  targetQuantity: number;
  overlapIouThreshold: number;
  allowDuplicateIds: boolean;
}

export interface FinDamageStandards {
  bentThreshold: number;
  crushedThreshold: number;
  tornThreshold: number;
  missingFinAllowed: boolean;
  minConfidence: number;
}

export interface TubeEndStandards {
  tubeType: string;
  minCircularity: number;
  maxEccentricity: number;
  maxDentRatio: number;
  edgeSensitivity: number;
}

export interface ReturnBendStandards {
  maxOffsetPx: number;
  checkOrientation: boolean;
  checkWrongConnection: boolean;
  checkExcessBend: boolean;
}

export interface ModuleConfig {
  moduleSlug: ModuleSlug;
  selectedCameraId: string;
  selectedLineId: string;
  selectedPartNumber: string;
  roi: RoiBox | null;
  calibration: CalibrationConfig;
  referenceTubes: ReferenceTubePoint[];
  referenceImageDataUrl: string | null;
  referenceImagesByPart: Record<string, string>;
  palletLayout: PalletLayoutConfig;
  finStandards: FinDamageStandards;
  tubeEndStandards: TubeEndStandards;
  returnBendStandards: ReturnBendStandards;
  tubePositionTolerancePx: number;
  aiModelId: string | null;
  updatedAt: string;
}

export interface DetectionBox {
  id: string;
  label: string;
  confidence: number | null;
  bbox: [number, number, number, number]; // normalized [x, y, w, h]
  severity?: 'low' | 'medium' | 'high';
  ambiguousOverlap?: boolean;
}

export interface TubeDeviationResult {
  referenceId: string;
  detectedId: string | null;
  refX: number;
  refY: number;
  actualX: number | null;
  actualY: number | null;
  deviationPx: number | null;
  deviationMm: number | null;
  missing: boolean;
  outOfTolerance: boolean;
}

export interface ImageQualityMetrics {
  meanBrightness: number;
  contrastStdDev: number;
  edgeDensity: number;
  estimatedCircularity: number | null;
  qualityOk: boolean;
  qualityIssues: string[];
}

export interface InspectionResultPayload {
  moduleSlug: ModuleSlug;
  status: InspectionStatus;
  errorCode: string | null;
  message: string;
  defectClassification: string[];
  detections: DetectionBox[];
  confidence: number | null;
  modelVersion: string;
  modelConfigured: boolean;
  processingTimeMs: number;
  errorDetails: string | null;
  imageQuality?: ImageQualityMetrics;
  tubeDeviations?: TubeDeviationResult[];
  palletSummary?: {
    targetQuantity: number;
    actualQuantity: number;
    difference: number;
    countingStatus: CountingStatus;
    missingPositions: Array<{ row: number; col: number; label: string }>;
    duplicateIds: string[];
    overlapDetected: boolean;
  };
  calibrationValid?: boolean;
  isOperatorReviewed?: boolean;
  engineRuntime?: 'python-opencv-fastapi' | 'builtin-opencv-wasm' | 'external-ai-service' | null;
}

export interface VisionRuntimeStatus {
  pythonFastApiConnected: boolean;
  pythonUrl: string;
  pythonOpenCvVersion: string | null;
  pythonAutoSpawnAttempted: boolean;
  pythonAutoSpawnNote: string;
  wasmReady: boolean;
  wasmOpenCvVersion: string;
  activeMode: 'python-opencv-fastapi' | 'builtin-opencv-wasm';
}

export interface CameraConfiguration {
  id: string;
  name: string;
  type: 'usb_webcam' | 'ip_rtsp' | 'industrial_gige';
  deviceId: string;
  rtspUrl: string;
  bridgeStreamUrl: string;
  resolutionWidth: number;
  resolutionHeight: number;
  fps: number;
  assignedModule: ModuleSlug | 'shared';
  lineId: string;
  status: 'untested' | 'ready' | 'disconnected' | 'requires_bridge';
  notes: string;
  updatedAt: string;
}

export interface AIModelConfig {
  id: string;
  name: string;
  moduleSlug: ModuleSlug;
  framework: 'yolo_v8' | 'yolo_v11' | 'opencv_custom' | 'onnx_runtime' | 'pytorch_fastapi';
  version: string;
  endpointUrl: string;
  status: 'not_configured' | 'active' | 'offline' | 'validation_required';
  minConfidence: number;
  validatedSamples: number;
  validatedAccuracy: number | null; // null until validated with real samples
  lastHealthCheck: string | null;
  lastHealthMessage: string | null;
  notes: string;
  updatedAt: string;
}

export interface InspectionRecord {
  id: string;
  inspectionCode: string;
  createdAt: string;
  lineId: string;
  partNumber: string;
  moduleSlug: ModuleSlug;
  result: InspectionStatus;
  defectType: string;
  confidence: number | null;
  aiModelVersion: string;
  imageRef: string | null;
  operatorName: string;
  processingTimeMs: number;
  notes: string;
  metadataJson: string;
}

export interface PalletCountingRecord {
  id: string;
  inspectionId: string;
  createdAt: string;
  lineId: string;
  partNumber: string;
  targetQuantity: number;
  actualQuantity: number;
  difference: number;
  countingStatus: CountingStatus;
  layoutRows: number;
  layoutCols: number;
  missingPositionsJson: string;
  operatorName: string;
}

export type ChecklistCategoryCode =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'H'
  | 'I'
  | 'J';

export interface ChecklistItemRecord {
  id: string;
  category: ChecklistCategoryCode;
  categoryTitle: string;
  code: string;
  titleTh: string;
  titleEn: string;
  criticalSafety: boolean;
  status: ChecklistItemStatus;
  comment: string;
  evidenceNote: string;
}

export interface TrialChecklist {
  id: string;
  title: string;
  testDate: string;
  lineId: string;
  partNumber: string;
  cameraModel: string;
  aiModelVersion: string;
  testerName: string;
  reviewerName: string;
  comments: string;
  evidenceAttachment: string;
  offlineShadowTrialApproved: boolean;
  productionAiApproved: boolean;
  productionApprovalNotes: string;
  items: ChecklistItemRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  createdAt: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}

export interface DashboardSummary {
  totalInspections: number;
  okCount: number;
  ngCount: number;
  reviewCount: number;
  errorHoldCount: number;
  yieldPercentage: number | null;
  defectRate: number | null;
  avgProcessingTimeMs: number | null;
  dailyTrend: Array<{ date: string; ok: number; ng: number; review: number }>;
  defectClassification: Array<{ defectType: string; count: number }>;
  byLine: Array<{ lineId: string; ok: number; ng: number; review: number; total: number }>;
  byModule: Array<{ moduleSlug: ModuleSlug; ok: number; ng: number; review: number; total: number }>;
}
