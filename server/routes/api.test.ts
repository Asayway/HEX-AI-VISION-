import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-vision-audit-'));
process.env.SQLITE_DB_PATH = path.join(tmpDir, 'test.db');

import { PNG } from 'pngjs';

const { initDatabase, db } = await import('../db');
const { apiRouter } = await import('./api');
const { validateVisionEndpointUrl } = await import('../services/visionEngine');
const { createDefaultChecklistItems, escapeCsvCell } = await import('../../src/utils/checklistLogic');

let server: http.Server;
let baseUrl = '';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAFklEQVR42mNgGAWjYBSMglEwCkYBPQAAEAQAAZ9p6lYAAAAASUVORK5CYII=';

function encodePngRgba(width: number, height: number, draw: (x: number, y: number) => number): string {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = Math.max(0, Math.min(255, Math.round(draw(x, y))));
      const idx = (y * width + x) * 4;
      png.data[idx] = v;
      png.data[idx + 1] = v;
      png.data[idx + 2] = v;
      png.data[idx + 3] = 255;
    }
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
}

const FIN_OK_PNG = encodePngRgba(240, 240, (_x, y) => (y % 10 < 3 ? 40 : 230));
const FIN_NG_PNG = encodePngRgba(240, 240, (x, y) => {
  // Top-left ROI quadrant has vertical bent fins; bottom-right has missing fins
  if (x >= 24 && x <= 78 && y >= 24 && y <= 78) {
    return x % 6 < 2 ? 30 : 230;
  }
  if (x >= 165 && x <= 216 && y >= 165 && y <= 216) {
    return 230;
  }
  return y % 10 < 3 ? 40 : 230;
});

const TUBE_END_OK_PNG = encodePngRgba(240, 240, (x, y) => {
  const d = Math.hypot(x - 120, y - 120);
  return d <= 56 ? 30 : 238;
});

const TUBE_END_DENT_PNG = encodePngRgba(240, 240, (x, y) => {
  const dx = x - 120;
  const dy = y - 120;
  // Elliptical squashed opening with deep dent on the right edge
  const inEllipse = (dx * dx) / (74 * 74) + (dy * dy) / (34 * 34) <= 1;
  const inDent = x > 145 && Math.abs(dy) < 18;
  return inEllipse && !inDent ? 30 : 238;
});

const TUBE_POS_PNG = encodePngRgba(240, 240, (x, y) => {
  const d1 = Math.hypot(x - 84, y - 120);
  const d2 = Math.hypot(x - 156, y - 120);
  return d1 <= 18 || d2 <= 18 ? 30 : 238;
});

const RETURN_BEND_REF_PNG = encodePngRgba(240, 240, (x, y) => {
  const b1 = x >= 60 && x <= 110 && y >= 60 && y <= 95;
  const b2 = x >= 60 && x <= 110 && y >= 145 && y <= 180;
  return b1 || b2 ? 35 : 235;
});

const RETURN_BEND_NG_PNG = encodePngRgba(240, 240, (x, y) => {
  const b1 = x >= 60 && x <= 110 && y >= 60 && y <= 95;
  const bShifted = x >= 140 && x <= 190 && y >= 145 && y <= 180;
  return b1 || bShifted ? 35 : 235;
});

const PALLET_4_PNG = encodePngRgba(240, 240, (x, y) => {
  const centers = [
    [60, 60],
    [180, 60],
    [60, 180],
    [180, 180],
  ];
  for (const [cx, cy] of centers) {
    if (Math.abs(x - cx) <= 22 && Math.abs(y - cy) <= 22) return 30;
  }
  return 238;
});

before(async () => {
  initDatabase();
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', apiRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('SSRF validation blocks cloud metadata, wildcard bind, credentials, and external hosts while allowing local and builtin OpenCV', () => {
  assert.equal(validateVisionEndpointUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateVisionEndpointUrl('http://[::ffff:169.254.169.254]/').valid, false);
  assert.equal(validateVisionEndpointUrl('http://0.0.0.0:8000/health').valid, false);
  assert.equal(validateVisionEndpointUrl('http://admin:secret@127.0.0.1:8000/health').valid, false);
  assert.equal(validateVisionEndpointUrl('https://evil.example.com/inspect').valid, false);
  assert.equal(validateVisionEndpointUrl('http://127.0.0.1:8000/api/v1/inspect/fin-damage').valid, true);
  assert.equal(validateVisionEndpointUrl('http://localhost:8000/health').valid, true);
  assert.equal(validateVisionEndpointUrl('builtin://opencv-wasm').valid, true);
});

test('fresh DB auto-registers OpenCV across all 5 modules and runs real automatic OpenCV inspection', async () => {
  const runtimeRes = await fetch(`${baseUrl}/api/vision-runtime`);
  assert.equal(runtimeRes.status, 200);
  const runtime = (await runtimeRes.json()) as { wasmReady: boolean; activeMode: string };
  assert.equal(runtime.wasmReady, true);

  // 1. Fin Damage: OK vs NG
  const finOkRes = await fetch(`${baseUrl}/api/inspect/fin-damage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: FIN_OK_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE1',
    }),
  });
  const finOk = (await finOkRes.json()) as { status: string; modelConfigured: boolean; engineRuntime: string };
  assert.equal(finOk.modelConfigured, true);
  assert.equal(finOk.status, 'OK');
  assert.ok(finOk.engineRuntime === 'builtin-opencv-wasm' || finOk.engineRuntime === 'python-opencv-fastapi');

  const finNgRes = await fetch(`${baseUrl}/api/inspect/fin-damage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: FIN_NG_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE1',
    }),
  });
  const finNg = (await finNgRes.json()) as { status: string; detections: unknown[] };
  assert.equal(finNg.status, 'NG');
  assert.ok(finNg.detections.length > 0);

  // 2. Tube Position: 2 reference tubes matched inside ROI
  const tubePosRes = await fetch(`${baseUrl}/api/inspect/tube-position`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: TUBE_POS_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE1',
      configOverride: {
        roi: { x: 0, y: 0, width: 1, height: 1 },
        calibration: { isCalibrated: true, referencePixels: 100, referenceMm: 25, pixelsPerMm: 4 },
        referenceTubes: [
          { id: 'T1', row: 1, col: 1, x: 0.35, y: 0.5 },
          { id: 'T2', row: 1, col: 2, x: 0.65, y: 0.5 },
        ],
        tubePositionTolerancePx: 15,
      },
    }),
  });
  const tubePos = (await tubePosRes.json()) as { status: string; modelConfigured: boolean; detections: unknown[] };
  assert.equal(tubePos.modelConfigured, true);
  assert.equal(tubePos.status, 'OK');
  assert.ok(tubePos.detections.length >= 2);

  // 3. Return Bend: Master match (OK) vs Shifted Bend (NG)
  const rbOkRes = await fetch(`${baseUrl}/api/inspect/return-bend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: RETURN_BEND_REF_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE4',
      configOverride: { referenceImageDataUrl: RETURN_BEND_REF_PNG },
    }),
  });
  const rbOk = (await rbOkRes.json()) as { status: string; modelConfigured: boolean };
  assert.equal(rbOk.modelConfigured, true);
  assert.equal(rbOk.status, 'OK');

  const rbNgRes = await fetch(`${baseUrl}/api/inspect/return-bend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: RETURN_BEND_NG_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE4',
      configOverride: { referenceImageDataUrl: RETURN_BEND_REF_PNG },
    }),
  });
  const rbNg = (await rbNgRes.json()) as { status: string; detections: unknown[] };
  assert.equal(rbNg.status, 'NG');
  assert.ok(rbNg.detections.length > 0);

  // 4. Tube End Dent: Circular (OK) vs Dented Ellipse (NG)
  const dentOkRes = await fetch(`${baseUrl}/api/inspect/tube-end-dent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: TUBE_END_OK_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE1',
    }),
  });
  const dentOk = (await dentOkRes.json()) as { status: string; modelConfigured: boolean };
  assert.equal(dentOk.modelConfigured, true);
  assert.equal(dentOk.status, 'OK');

  const dentNgRes = await fetch(`${baseUrl}/api/inspect/tube-end-dent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: TUBE_END_DENT_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE1',
    }),
  });
  const dentNg = (await dentNgRes.json()) as { status: string; defectClassification: string[] };
  assert.equal(dentNg.status, 'NG');
  assert.ok(dentNg.defectClassification.length > 0);

  // 5. Pallet Counting: 4 workpieces in 2x2 grid => MATCH / OK
  const palRes = await fetch(`${baseUrl}/api/inspect/pallet-counting`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: PALLET_4_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE5',
      configOverride: {
        roi: { x: 0, y: 0, width: 1, height: 1 },
        palletLayout: { rows: 2, cols: 2, targetQuantity: 4, overlapIouThreshold: 0.45, allowDuplicateIds: false },
      },
    }),
  });
  const pal = (await palRes.json()) as {
    status: string;
    palletSummary: { actualQuantity: number; countingStatus: string };
  };
  assert.equal(pal.status, 'OK');
  assert.equal(pal.palletSummary.actualQuantity, 4);
  assert.equal(pal.palletSummary.countingStatus, 'MATCH');
});

test('fail-safe refuses OK when a module is explicitly unconfigured or external YOLO endpoint is offline, then auto-connect restores OpenCV', async () => {
  // Explicitly set fin-damage to not_configured
  const unconf = await fetch(`${baseUrl}/api/ai-models/mdl-fin-damage`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'not_configured', endpointUrl: '' }),
  });
  assert.equal(unconf.status, 200);

  const resReview = await fetch(`${baseUrl}/api/inspect/fin-damage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: FIN_OK_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE1',
    }),
  });
  const reviewData = (await resReview.json()) as { status: string; modelConfigured: boolean; errorCode: string };
  assert.equal(reviewData.status, 'REVIEW');
  assert.equal(reviewData.modelConfigured, false);
  assert.equal(reviewData.errorCode, 'AI_MODEL_NOT_CONFIGURED');

  // Non-OpenCV framework (yolo_v8) pointing to closed port must fail-safe instead of falling back
  const yoloPut = await fetch(`${baseUrl}/api/ai-models/mdl-fin-damage`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      framework: 'yolo_v8',
      status: 'active',
      endpointUrl: 'http://127.0.0.1:59999/api/v1/inspect/fin-damage',
    }),
  });
  assert.equal(yoloPut.status, 200);

  const yoloRes = await fetch(`${baseUrl}/api/inspect/fin-damage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl: FIN_OK_PNG,
      imageWidth: 240,
      imageHeight: 240,
      partNumber: 'HE-4020-A',
      lineId: 'HE1',
    }),
  });
  const yoloErr = (await yoloRes.json()) as { status: string; errorCode: string };
  assert.equal(yoloErr.status, 'ERROR');
  assert.equal(yoloErr.errorCode, 'AI_SERVICE_UNREACHABLE');

  // Auto-connect restores all 5 modules to active OpenCV
  const reconnectRes = await fetch(`${baseUrl}/api/ai-models/auto-connect-opencv`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'hybrid' }),
  });
  assert.equal(reconnectRes.status, 200);
  const reconnect = (await reconnectRes.json()) as {
    ok: boolean;
    models: Array<{ framework: string; status: string }>;
  };
  assert.equal(reconnect.ok, true);
  assert.equal(reconnect.models.length, 5);
  for (const m of reconnect.models) {
    assert.equal(m.framework, 'opencv_custom');
    assert.equal(m.status, 'active');
  }
});

test('AI model endpoint rejects active status without endpointUrl and rejects SSRF URL', async () => {
  const resEmpty = await fetch(`${baseUrl}/api/ai-models/mdl-fin-damage`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'active', endpointUrl: '' }),
  });
  assert.equal(resEmpty.status, 400);

  const resSsrf = await fetch(`${baseUrl}/api/ai-models/mdl-fin-damage`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'active', endpointUrl: 'http://169.254.169.254/latest' }),
  });
  assert.equal(resSsrf.status, 400);
});

test('inspection records persist atomically, validate inputs, compute real dashboard metrics, and delete cleanly', async () => {
  // Invalid lineId should return 400 rather than 500 FK crash
  const badLine = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      moduleSlug: 'fin-damage',
      lineId: 'HE99',
      partNumber: 'HE-4020-A',
      result: 'OK',
      operatorName: 'Tester',
    }),
  });
  assert.equal(badLine.status, 400);

  // Invalid image data URL should be rejected
  const badImg = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      moduleSlug: 'fin-damage',
      lineId: 'HE1',
      partNumber: 'HE-4020-A',
      result: 'OK',
      operatorName: 'Tester',
      imageDataUrl: 'javascript:alert(1)',
    }),
  });
  assert.equal(badImg.status, 400);

  // Save 1 OK and 1 NG record
  const okSave = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      moduleSlug: 'fin-damage',
      lineId: 'HE1',
      partNumber: 'HE-4020-A',
      result: 'OK',
      defectType: 'None',
      confidence: null,
      aiModelVersion: 'NONE',
      operatorName: 'Audit QA',
      processingTimeMs: 12,
      imageDataUrl: SAMPLE_PNG_DATA_URL,
      imageWidth: 32,
      imageHeight: 32,
    }),
  });
  assert.equal(okSave.status, 201);
  const okBody = (await okSave.json()) as { id: string };

  const ngSave = await fetch(`${baseUrl}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      moduleSlug: 'pallet-counting',
      lineId: 'HE5',
      partNumber: 'HE-4020-A',
      result: 'NG',
      defectType: 'SHORTAGE',
      confidence: 0.9,
      aiModelVersion: 'v1.0',
      operatorName: 'Audit QA',
      processingTimeMs: 28,
      palletSummary: {
        targetQuantity: 24,
        actualQuantity: 22,
        difference: -2,
        countingStatus: 'SHORTAGE',
        layoutRows: 4,
        layoutCols: 6,
        missingPositions: [{ row: 4, col: 5, label: 'R4-C5' }],
      },
    }),
  });
  assert.equal(ngSave.status, 201);
  const ngBody = (await ngSave.json()) as { id: string };

  // Dashboard metrics must reflect 2 records: 1 OK, 1 NG => 50% yield, 50% defectRate, avg 20ms
  const dashRes = await fetch(`${baseUrl}/api/dashboard`);
  assert.equal(dashRes.status, 200);
  const dash = (await dashRes.json()) as {
    totalInspections: number;
    okCount: number;
    ngCount: number;
    yieldPercentage: number;
    defectRate: number;
    avgProcessingTimeMs: number;
  };
  assert.equal(dash.totalInspections, 2);
  assert.equal(dash.okCount, 1);
  assert.equal(dash.ngCount, 1);
  assert.equal(dash.yieldPercentage, 50);
  assert.equal(dash.defectRate, 50);
  assert.equal(dash.avgProcessingTimeMs, 20);

  // Saved image retrieval
  const imgRes = await fetch(`${baseUrl}/api/records/${okBody.id}/image`);
  assert.equal(imgRes.status, 200);

  // Clean up records
  assert.equal((await fetch(`${baseUrl}/api/records/${okBody.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/records/${ngBody.id}`, { method: 'DELETE' })).status, 200);
});

test('checklist API blocks unauthorized trial approval flags when critical safety checks fail', async () => {
  const items = createDefaultChecklistItems();
  const bypassAttempt = await fetch(`${baseUrl}/api/checklists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Bypass Test',
      testDate: '2026-12-08',
      lineId: 'HE1',
      partNumber: 'HE-4020-A',
      testerName: 'Audit Engineer',
      offlineShadowTrialApproved: true,
      productionAiApproved: true,
      items,
    }),
  });
  assert.equal(bypassAttempt.status, 400);

  // Valid checklist save with PENDING items (unapproved) succeeds and exports CSV
  const validSave = await fetch(`${baseUrl}/api/checklists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Audit Valid Checklist',
      testDate: '2026-12-08',
      lineId: 'HE2',
      partNumber: 'HE-5100-B',
      testerName: 'Audit Engineer',
      offlineShadowTrialApproved: false,
      productionAiApproved: false,
      items,
    }),
  });
  assert.equal(validSave.status, 201);
  const lists = (await validSave.json()) as Array<{ id: string }>;
  const csvRes = await fetch(`${baseUrl}/api/checklists/${lists[0].id}/csv`);
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('Audit Valid Checklist'));
});

test('settings API blocks enabling PLC auto-reject and arbitrary keys', async () => {
  const plcAttempt = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plc_integration_enabled: 'true' }),
  });
  assert.equal(plcAttempt.status, 403);

  const badKey = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ arbitrary_injection_key: '123' }),
  });
  assert.equal(badKey.status, 400);

  const goodSet = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ default_operator: 'QA Supervisor' }),
  });
  assert.equal(goodSet.status, 200);
});

test('module configurations persist independently per module and escapeCsvCell neutralizes formulas', async () => {
  const putFin = await fetch(`${baseUrl}/api/module-configs/fin-damage`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      selectedLineId: 'HE3',
      selectedPartNumber: 'HE-6300-C',
    }),
  });
  assert.equal(putFin.status, 200);

  const getTube = await fetch(`${baseUrl}/api/module-configs/tube-position`);
  const tubeCfg = (await getTube.json()) as { selectedLineId: string; selectedPartNumber: string };
  assert.equal(tubeCfg.selectedLineId, 'HE1');
  assert.equal(tubeCfg.selectedPartNumber, 'HE-4020-A');

  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(escapeCsvCell('+cmd'), "'+cmd");
  assert.equal(escapeCsvCell('-cmd'), "'-cmd");
});
