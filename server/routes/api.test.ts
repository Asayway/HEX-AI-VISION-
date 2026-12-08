import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'he-vision-audit-'));
process.env.SQLITE_DB_PATH = path.join(tmpDir, 'test.db');

const { initDatabase, db } = await import('../db');
const { apiRouter } = await import('./api');
const { validateVisionEndpointUrl } = await import('../services/visionEngine');
const { createDefaultChecklistItems, escapeCsvCell } = await import('../../src/utils/checklistLogic');

let server: http.Server;
let baseUrl = '';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAFklEQVR42mNgGAWjYBSMglEwCkYBPQAAEAQAAZ9p6lYAAAAASUVORK5CYII=';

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

test('SSRF validation blocks cloud metadata, wildcard bind, credentials, and external hosts', () => {
  assert.equal(validateVisionEndpointUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateVisionEndpointUrl('http://[::ffff:169.254.169.254]/').valid, false);
  assert.equal(validateVisionEndpointUrl('http://0.0.0.0:8000/health').valid, false);
  assert.equal(validateVisionEndpointUrl('http://admin:secret@127.0.0.1:8000/health').valid, false);
  assert.equal(validateVisionEndpointUrl('https://evil.example.com/inspect').valid, false);
  assert.equal(validateVisionEndpointUrl('http://127.0.0.1:8000/api/v1/inspect/fin-damage').valid, true);
  assert.equal(validateVisionEndpointUrl('http://localhost:8000/health').valid, true);
});

test('all 5 inspection modules refuse to return OK when AI models are unconfigured', async () => {
  const modules = ['fin-damage', 'tube-position', 'return-bend', 'tube-end-dent', 'pallet-counting'] as const;
  for (const mod of modules) {
    const res = await fetch(`${baseUrl}/api/inspect/${mod}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl: SAMPLE_PNG_DATA_URL,
        imageWidth: 128,
        imageHeight: 128,
        partNumber: 'HE-4020-A',
        lineId: 'HE1',
        configOverride:
          mod === 'tube-position'
            ? { referenceTubes: [{ id: 'T1', row: 1, col: 1, x: 0.5, y: 0.5 }] }
            : mod === 'return-bend'
            ? { referenceImageDataUrl: SAMPLE_PNG_DATA_URL }
            : undefined,
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as { status: string; modelConfigured: boolean; errorCode: string };
    assert.equal(data.status, 'REVIEW');
    assert.equal(data.modelConfigured, false);
    assert.equal(data.errorCode, 'AI_MODEL_NOT_CONFIGURED');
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
