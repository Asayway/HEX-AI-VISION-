import type {
  ChecklistCategoryCode,
  ChecklistItemRecord,
  ChecklistItemStatus,
  ReadinessSummaryStatus,
  TrialChecklist,
} from '../types/vision';

export const CHECKLIST_CATEGORY_LABELS: Record<ChecklistCategoryCode, string> = {
  A: 'A. ซอฟต์แวร์และเว็บแอปพลิเคชัน (Software & Web Application)',
  B: 'B. กล้องและแสงสว่าง (Camera & Lighting)',
  C: 'C. โมเดล AI และตรรกะการตรวจสอบ (AI Model & Inspection Logic)',
  D: 'D. การตรวจสอบความเสียหายของครีบ (Fin Damage Inspection)',
  E: 'E. การตรวจสอบตำแหน่งท่อ (Tube Position Inspection)',
  F: 'F. การตรวจสอบตำแหน่ง Return Bend (Return Bend Inspection)',
  G: 'G. การตรวจสอบรอยบุบปลายท่อ (Tube End Dent Inspection)',
  H: 'H. การนับชิ้นงานบนพาเลท (Pallet Counting)',
  I: 'I. ฐานข้อมูลและการตรวจสอบย้อนกลับ (Database & Traceability)',
  J: 'J. ความปลอดภัยและ Fail-Safe (Safety & Fail-Safe)',
};

export function createDefaultChecklistItems(): ChecklistItemRecord[] {
  const specs: Array<{
    category: ChecklistCategoryCode;
    code: string;
    titleTh: string;
    titleEn: string;
    criticalSafety: boolean;
  }> = [
    // A
    {
      category: 'A',
      code: 'A1',
      titleTh: 'ระบบเว็บแอปพลิเคชันทำงานบนเซิร์ฟเวอร์และเบราว์เซอร์ได้เสถียร',
      titleEn: 'Web application loads cleanly without runtime errors',
      criticalSafety: false,
    },
    {
      category: 'A',
      code: 'A2',
      titleTh: 'หน้าโมดูลทั้ง 5 ส่วนแยกการทำงานเป็นอิสระและบันทึกค่าแยกกันได้',
      titleEn: 'All 5 inspection modules maintain independent configurations',
      criticalSafety: false,
    },
    {
      category: 'A',
      code: 'A3',
      titleTh: 'ความเร็วในการตอบสนอง UI และ API อยู่ภายในเกณฑ์ปฏิบัติงาน',
      titleEn: 'UI and REST API response time verified on target workstation/tablet',
      criticalSafety: false,
    },
    // B
    {
      category: 'B',
      code: 'B1',
      titleTh: 'สิทธิ์เข้าถึงกล้องเว็บแคม/กล้องอุตสาหกรรมได้รับอนุญาตและแสดงภาพชัดเจน',
      titleEn: 'Camera permission granted and live preview verified at target resolution',
      criticalSafety: true,
    },
    {
      category: 'B',
      code: 'B2',
      titleTh: 'ความสว่างและมุมแสงไม่เกิดแสงสะท้อน (Glare) บนผิวฟินและปลายท่อทองแดง',
      titleEn: 'Illumination uniform without specular glare on fins or tube ends',
      criticalSafety: false,
    },
    {
      category: 'B',
      code: 'B3',
      titleTh: 'ระยะโฟกัสและระยะยึดกล้องคงที่ ไม่สั่นไหวระหว่างสายการผลิตทำงาน',
      titleEn: 'Camera mount rigid and optical focus locked for production working distance',
      criticalSafety: false,
    },
    // C
    {
      category: 'C',
      code: 'C1',
      titleTh: 'เชื่อมต่อ AI Inference Service (Python FastAPI/YOLO/OpenCV) สำเร็จ',
      titleEn: 'External AI inference engine reachable and health check passed',
      criticalSafety: true,
    },
    {
      category: 'C',
      code: 'C2',
      titleTh: 'ผ่านการทดสอบความแม่นยำด้วยชิ้นงานจริง (OK/NG Golden Samples)',
      titleEn: 'Model validated with real golden OK/NG production samples',
      criticalSafety: true,
    },
    {
      category: 'C',
      code: 'C3',
      titleTh: 'ระบบไม่แสดงผล OK อัตโนมัติเมื่อไม่มีโมเดล AI หรือค่าความเชื่อมั่นต่ำ',
      titleEn: 'System blocks automatic OK when AI model is missing or confidence is low',
      criticalSafety: true,
    },
    // D
    {
      category: 'D',
      code: 'D1',
      titleTh: 'กำหนดพื้นที่ตรวจสอบ (ROI) และเกณฑ์ความเสียหายครีบตาม Part Number แล้ว',
      titleEn: 'Fin damage ROI and defect standards configured per Part Number',
      criticalSafety: false,
    },
    {
      category: 'D',
      code: 'D2',
      titleTh: 'ตรวจสอบการจับภาพครีบล้ม ครีบยับ ครีบฉีก และครีบหายได้ตามเงื่อนไขทดลอง',
      titleEn: 'Bent, crushed, torn, and missing fin test samples verified',
      criticalSafety: false,
    },
    // E
    {
      category: 'E',
      code: 'E1',
      titleTh: 'ทำการคาลิเบรต (Pixel-to-mm Calibration) ด้วยเกจมาตรฐานแล้ว',
      titleEn: 'Pixel-to-mm spatial calibration performed with physical reference gauge',
      criticalSafety: true,
    },
    {
      category: 'E',
      code: 'E2',
      titleTh: 'บันทึกตำแหน่งท่ออ้างอิง (Reference Template) ของ Part Number ถูกต้อง',
      titleEn: 'Reference tube position template verified against CAD/master sample',
      criticalSafety: false,
    },
    {
      category: 'E',
      code: 'E3',
      titleTh: 'ยืนยันว่าระบบไม่ออกค่าหน่วย mm เมื่อข้อมูลคาลิเบรตไม่สมบูรณ์',
      titleEn: 'Verified millimeter output is blocked when calibration is invalid',
      criticalSafety: true,
    },
    // F
    {
      category: 'F',
      code: 'F1',
      titleTh: 'บันทึกภาพต้นแบบ (Master Reference Image) สำหรับรุ่น Heat Exchanger แล้ว',
      titleEn: 'Master reference image captured and locked for Heat Exchanger model',
      criticalSafety: false,
    },
    {
      category: 'F',
      code: 'F2',
      titleTh: 'ทดสอบตรวจจับ Return Bend หาย สวมผิดท่อ และทิศทางผิดพลาด',
      titleEn: 'Missing, wrong connection, and misoriented return bend scenarios tested',
      criticalSafety: false,
    },
    // G
    {
      category: 'G',
      code: 'G1',
      titleTh: 'ภาพ Close-up ปลายท่อแสดงขอบวงกลมชัดเจนเพียงพอต่อการหา Contour/Circularity',
      titleEn: 'Close-up optics resolve tube-end edge contours and circularity clearly',
      criticalSafety: false,
    },
    {
      category: 'G',
      code: 'G2',
      titleTh: 'ตั้งค่าเกณฑ์ความกลม (Circularity) และระยะยุบตามชนิดท่อแล้ว',
      titleEn: 'Circularity and dent acceptance thresholds configured per tube type',
      criticalSafety: false,
    },
    // H
    {
      category: 'H',
      code: 'H1',
      titleTh: 'กำหนดจำนวนเป้าหมาย (Target Qty) และผังพาเลท (Rows x Cols) ถูกต้อง',
      titleEn: 'Pallet target quantity and grid layout configured accurately',
      criticalSafety: false,
    },
    {
      category: 'H',
      code: 'H2',
      titleTh: 'ยืนยันการป้องกันการนับซ้ำและส่ง REVIEW เมื่อชิ้นงานซ้อนทับกัน',
      titleEn: 'Duplicate ID guard and overlap REVIEW trigger verified',
      criticalSafety: true,
    },
    // I
    {
      category: 'I',
      code: 'I1',
      titleTh: 'บันทึกผลการตรวจสอบ ภาพถ่าย และ Audit Log ลงฐานข้อมูลได้ครบถ้วน',
      titleEn: 'Inspection records, images, and audit logs persist to database',
      criticalSafety: false,
    },
    {
      category: 'I',
      code: 'I2',
      titleTh: 'แดชบอร์ดแสดงสถิติจากฐานข้อมูลจริงโดยไม่มีข้อมูลจำลอง',
      titleEn: 'Dashboard KPIs and charts reflect real database records accurately',
      criticalSafety: false,
    },
    // J
    {
      category: 'J',
      code: 'J1',
      titleTh: 'ทดสอบการตัดสายกล้อง (Camera Disconnect) แล้วระบบขึ้น HOLD/REVIEW ไม่ค้าง OK',
      titleEn: 'Fail-safe on camera disconnect transitions to HOLD/REVIEW (never OK)',
      criticalSafety: true,
    },
    {
      category: 'J',
      code: 'J2',
      titleTh: 'ยืนยันว่าไม่มีคำสั่งคัดแยกชิ้นงานอัตโนมัติไปยัง PLC (PLC Reject Disabled)',
      titleEn: 'Confirmed automatic PLC reject outputs are disabled / reserved',
      criticalSafety: true,
    },
    {
      category: 'J',
      code: 'J3',
      titleTh: 'ผู้ปฏิบัติงานและวิศวกรคุณภาพรับทราบขั้นตอนการตรวจซ้ำเมื่อขึ้นสถานะ REVIEW',
      titleEn: 'Operators trained on manual REVIEW escalation workflow',
      criticalSafety: true,
    },
  ];

  return specs.map((s) => ({
    id: s.code,
    category: s.category,
    categoryTitle: CHECKLIST_CATEGORY_LABELS[s.category],
    code: s.code,
    titleTh: s.titleTh,
    titleEn: s.titleEn,
    criticalSafety: s.criticalSafety,
    status: 'PENDING' as ChecklistItemStatus,
    comment: '',
    evidenceNote: '',
  }));
}

export interface ChecklistSummary {
  totalApplicable: number;
  passedCount: number;
  failedCount: number;
  pendingCount: number;
  naCount: number;
  completionPercentage: number;
  criticalFailedItems: ChecklistItemRecord[];
  criticalPendingItems: ChecklistItemRecord[];
  readinessStatus: ReadinessSummaryStatus;
  offlineShadowTrialReady: boolean;
  productionAiGateReady: boolean;
  gateReasons: string[];
}

export function calculateChecklistSummary(checklist: Pick<
  TrialChecklist,
  'items' | 'testerName' | 'lineId' | 'partNumber' | 'offlineShadowTrialApproved' | 'productionAiApproved'
>): ChecklistSummary {
  let passedCount = 0;
  let failedCount = 0;
  let pendingCount = 0;
  let naCount = 0;
  const criticalFailedItems: ChecklistItemRecord[] = [];
  const criticalPendingItems: ChecklistItemRecord[] = [];

  for (const item of checklist.items) {
    if (item.status === 'PASS') passedCount++;
    else if (item.status === 'FAIL') {
      failedCount++;
      if (item.criticalSafety) criticalFailedItems.push(item);
    } else if (item.status === 'PENDING') {
      pendingCount++;
      if (item.criticalSafety) criticalPendingItems.push(item);
    } else if (item.status === 'N/A') {
      naCount++;
    }
  }

  const totalApplicable = checklist.items.length - naCount;
  const completed = passedCount + failedCount;
  const completionPercentage =
    totalApplicable > 0 ? Math.round((completed / totalApplicable) * 100) : 0;

  const gateReasons: string[] = [];

  if (!checklist.testerName.trim()) {
    gateReasons.push('กรุณาระบุชื่อผู้ทดสอบ (Tester Name)');
  }
  if (criticalFailedItems.length > 0) {
    gateReasons.push(
      `มีรายการความปลอดภัยสำคัญ (Critical Safety) ไม่ผ่าน ${criticalFailedItems.length} รายการ: ${criticalFailedItems.map((i) => i.code).join(', ')}`
    );
  }
  if (failedCount > 0 && criticalFailedItems.length === 0) {
    gateReasons.push(`มีรายการที่ไม่ผ่านเกณฑ์ (FAIL) จำนวน ${failedCount} รายการ`);
  }
  if (criticalPendingItems.length > 0) {
    gateReasons.push(
      `ยังมีรายการความปลอดภัยสำคัญค้างตรวจสอบ ${criticalPendingItems.length} รายการ: ${criticalPendingItems.map((i) => i.code).join(', ')}`
    );
  }

  let readinessStatus: ReadinessSummaryStatus = 'READY FOR TRIAL';
  if (criticalFailedItems.length > 0 || failedCount > 0) {
    readinessStatus = 'NOT READY';
  } else if (pendingCount > 0 || !checklist.testerName.trim()) {
    readinessStatus = 'REQUIRES REVIEW';
  }

  // Gate 1: Offline / Shadow Trial — requires no critical safety failures, no critical safety pending, and tester assigned
  const offlineShadowTrialReady =
    criticalFailedItems.length === 0 &&
    criticalPendingItems.length === 0 &&
    failedCount === 0 &&
    Boolean(checklist.testerName.trim());

  // Gate 2: Production AI Approval — NEVER automatically approved solely from checklist completion;
  // requires readinessStatus === 'READY FOR TRIAL', no pending items, AND explicit engineering productionAiApproved flag
  const productionAiGateReady =
    readinessStatus === 'READY FOR TRIAL' &&
    pendingCount === 0 &&
    checklist.productionAiApproved === true;

  if (readinessStatus === 'READY FOR TRIAL' && !checklist.productionAiApproved) {
    gateReasons.push(
      'การใช้งาน Production AI ต้องได้รับการอนุมัติแยกต่างหากโดยวิศวกรหลังผ่านการทดสอบ Golden Samples (ระบบไม่อนุมัติอัตโนมัติ)'
    );
  }

  return {
    totalApplicable,
    passedCount,
    failedCount,
    pendingCount,
    naCount,
    completionPercentage,
    criticalFailedItems,
    criticalPendingItems,
    readinessStatus,
    offlineShadowTrialReady,
    productionAiGateReady,
    gateReasons,
  };
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value == null ? '' : String(value);
  // Protect against CSV formula injection in Excel
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportChecklistToCsv(checklist: TrialChecklist): string {
  const summary = calculateChecklistSummary(checklist);
  const lines: string[] = [];

  lines.push(['HE AI VISION INSPECTION PRO - PRE-TRIAL CHECKLIST'].map(escapeCsvCell).join(','));
  lines.push(['Title', checklist.title, 'Test Date', checklist.testDate].map(escapeCsvCell).join(','));
  lines.push(['Production Line', checklist.lineId, 'Part Number', checklist.partNumber].map(escapeCsvCell).join(','));
  lines.push(['Camera Model', checklist.cameraModel, 'AI Model Version', checklist.aiModelVersion].map(escapeCsvCell).join(','));
  lines.push(['Tester Name', checklist.testerName, 'Reviewer Name', checklist.reviewerName].map(escapeCsvCell).join(','));
  lines.push(['Readiness Summary', summary.readinessStatus, 'Completion %', `${summary.completionPercentage}%`].map(escapeCsvCell).join(','));
  lines.push(['Gate 1: Offline/Shadow Trial', summary.offlineShadowTrialReady ? 'ELIGIBLE' : 'BLOCKED', 'Gate 2: Production AI Approval', summary.productionAiGateReady ? 'APPROVED' : 'NOT APPROVED'].map(escapeCsvCell).join(','));
  lines.push('');

  const headers = [
    'Code',
    'Category',
    'Critical Safety',
    'Item (TH)',
    'Item (EN)',
    'Status',
    'Comment',
    'Evidence Note',
  ];
  lines.push(headers.map(escapeCsvCell).join(','));

  for (const item of checklist.items) {
    lines.push(
      [
        item.code,
        item.categoryTitle,
        item.criticalSafety ? 'CRITICAL' : 'STANDARD',
        item.titleTh,
        item.titleEn,
        item.status,
        item.comment,
        item.evidenceNote,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
