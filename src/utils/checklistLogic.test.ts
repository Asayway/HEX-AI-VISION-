import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateChecklistSummary,
  createDefaultChecklistItems,
  exportChecklistToCsv,
} from './checklistLogic';
import type { ChecklistItemRecord, TrialChecklist } from '../types/vision';

test('critical safety item failure blocks READY FOR TRIAL and Offline/Shadow gate', () => {
  const items: ChecklistItemRecord[] = createDefaultChecklistItems().map((item) => ({
    ...item,
    status: 'PASS',
  }));

  // Fail a critical safety item (J1: fail-safe on camera disconnect)
  const j1Index = items.findIndex((i) => i.code === 'J1');
  items[j1Index] = { ...items[j1Index], status: 'FAIL' };

  const summary = calculateChecklistSummary({
    items,
    testerName: 'Somchai K.',
    lineId: 'HE1',
    partNumber: 'HE-4020-A',
    offlineShadowTrialApproved: true,
    productionAiApproved: true,
  });

  assert.equal(summary.readinessStatus, 'NOT READY');
  assert.equal(summary.offlineShadowTrialReady, false);
  assert.equal(summary.productionAiGateReady, false);
  assert.equal(summary.criticalFailedItems.length, 1);
  assert.equal(summary.criticalFailedItems[0].code, 'J1');
});

test('checklist completion alone never auto-approves Production AI Gate', () => {
  const items = createDefaultChecklistItems().map((item) => ({
    ...item,
    status: 'PASS' as const,
  }));

  const summary = calculateChecklistSummary({
    items,
    testerName: 'Wipa S.',
    lineId: 'HE2',
    partNumber: 'HE-5100-B',
    offlineShadowTrialApproved: false,
    productionAiApproved: false,
  });

  assert.equal(summary.completionPercentage, 100);
  assert.equal(summary.readinessStatus, 'READY FOR TRIAL');
  assert.equal(summary.offlineShadowTrialReady, true);
  assert.equal(summary.productionAiGateReady, false);
});

test('CSV export includes UTF-8 BOM, headers, and neutralizes formula prefixes', () => {
  const items = createDefaultChecklistItems();
  items[0] = { ...items[0], status: 'PASS', comment: '=cmd|calc' };

  const checklist: TrialChecklist = {
    id: 'chk-1',
    title: 'HE1 Pre-Trial Check',
    testDate: '2026-12-08',
    lineId: 'HE1',
    partNumber: 'HE-4020-A',
    cameraModel: 'USB Cam 1080p',
    aiModelVersion: 'NONE',
    testerName: 'Somchai',
    reviewerName: 'Anan',
    comments: '',
    evidenceAttachment: '',
    offlineShadowTrialApproved: false,
    productionAiApproved: false,
    productionApprovalNotes: '',
    items,
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: '2026-12-08T00:00:00Z',
  };

  const csv = exportChecklistToCsv(checklist);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=cmd|calc"));
  assert.ok(csv.includes('A1'));
  assert.ok(csv.includes('J3'));
});
