import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRgbaImageQuality,
  computeFailSafeStatus,
  computePixelsPerMm,
  evaluatePalletCount,
  evaluateTubePositions,
  pixelsToMillimeters,
  validateCalibration,
} from './inspectionLogic';
import type { CalibrationConfig, DetectionBox, PalletLayoutConfig, ReferenceTubePoint } from '../types/vision';

test('calibration strictly blocks millimeter output when uncalibrated or invalid', () => {
  const uncalibrated: CalibrationConfig = {
    isCalibrated: false,
    referencePixels: 100,
    referenceMm: 10,
    pixelsPerMm: 10,
  };
  assert.equal(validateCalibration(uncalibrated).valid, false);
  assert.equal(pixelsToMillimeters(50, uncalibrated), null);

  const validCal: CalibrationConfig = {
    isCalibrated: true,
    referencePixels: 200,
    referenceMm: 20,
    pixelsPerMm: 10,
  };
  assert.equal(validateCalibration(validCal).valid, true);
  assert.equal(pixelsToMillimeters(50, validCal), 5);
  assert.equal(computePixelsPerMm(0, 20), null);
});

test('pallet counting returns REVIEW when AI model is not configured', () => {
  const layout: PalletLayoutConfig = {
    rows: 4,
    cols: 6,
    targetQuantity: 24,
    overlapIouThreshold: 0.45,
    allowDuplicateIds: false,
  };
  const result = evaluatePalletCount([], layout, false);
  assert.equal(result.countingStatus, 'REVIEW');
  assert.equal(result.inspectionStatus, 'REVIEW');
});

test('pallet counting compares target vs actual and handles shortage, excess, match, duplicate, and overlap', () => {
  const layout: PalletLayoutConfig = {
    rows: 2,
    cols: 2,
    targetQuantity: 4,
    overlapIouThreshold: 0.45,
    allowDuplicateIds: false,
  };

  const makeBox = (id: string, x: number, y: number): DetectionBox => ({
    id,
    label: 'HE-Workpiece',
    confidence: 0.96,
    bbox: [x, y, 0.2, 0.2],
  });

  // Match
  const matchRes = evaluatePalletCount(
    [makeBox('P1', 0.15, 0.15), makeBox('P2', 0.65, 0.15), makeBox('P3', 0.15, 0.65), makeBox('P4', 0.65, 0.65)],
    layout,
    true
  );
  assert.equal(matchRes.countingStatus, 'MATCH');
  assert.equal(matchRes.difference, 0);
  assert.equal(matchRes.missingPositions.length, 0);

  // Shortage
  const shortageRes = evaluatePalletCount(
    [makeBox('P1', 0.15, 0.15), makeBox('P2', 0.65, 0.15), makeBox('P3', 0.15, 0.65)],
    layout,
    true
  );
  assert.equal(shortageRes.countingStatus, 'SHORTAGE');
  assert.equal(shortageRes.difference, -1);
  assert.equal(shortageRes.missingPositions.length, 1);
  assert.equal(shortageRes.missingPositions[0].label, 'R2-C2');

  // Excess
  const excessRes = evaluatePalletCount(
    [
      makeBox('P1', 0.1, 0.1),
      makeBox('P2', 0.6, 0.1),
      makeBox('P3', 0.1, 0.6),
      makeBox('P4', 0.6, 0.6),
      makeBox('P5', 0.35, 0.35),
    ],
    layout,
    true
  );
  assert.equal(excessRes.countingStatus, 'EXCESS');
  assert.equal(excessRes.difference, 1);

  // Overlapping -> REVIEW instead of guessing
  const overlapRes = evaluatePalletCount(
    [makeBox('P1', 0.15, 0.15), makeBox('P2', 0.16, 0.16), makeBox('P3', 0.15, 0.65), makeBox('P4', 0.65, 0.65)],
    layout,
    true
  );
  assert.equal(overlapRes.countingStatus, 'REVIEW');
  assert.equal(overlapRes.overlapDetected, true);

  // Duplicate ID -> REVIEW
  const dupRes = evaluatePalletCount(
    [makeBox('P1', 0.15, 0.15), makeBox('P1', 0.65, 0.15)],
    layout,
    true
  );
  assert.equal(dupRes.countingStatus, 'REVIEW');
  assert.deepEqual(dupRes.duplicateIds, ['P1']);
});

test('tube position inspection hides mm deviation without valid calibration', () => {
  const refs: ReferenceTubePoint[] = [{ id: 'T1', row: 1, col: 1, x: 0.5, y: 0.5 }];
  const detected = [{ id: 'D1', x: 0.52, y: 0.5 }];

  const uncal = evaluateTubePositions(
    detected,
    refs,
    30,
    1000,
    1000,
    { isCalibrated: false, referencePixels: 0, referenceMm: 0, pixelsPerMm: 0 }
  );
  assert.equal(uncal.status, 'REVIEW');
  assert.equal(uncal.calibrationValid, false);
  assert.equal(uncal.deviations[0].deviationPx, 20);
  assert.equal(uncal.deviations[0].deviationMm, null);

  const cal = evaluateTubePositions(
    detected,
    refs,
    30,
    1000,
    1000,
    { isCalibrated: true, referencePixels: 100, referenceMm: 10, pixelsPerMm: 10 }
  );
  assert.equal(cal.status, 'OK');
  assert.equal(cal.calibrationValid, true);
  assert.equal(cal.deviations[0].deviationMm, 2);
});

test('fail-safe never returns OK when dependencies are missing or broken', () => {
  const base = {
    cameraConnected: true,
    modelConfigured: true,
    imageQualityOk: true,
    referenceRequired: false,
    referencePresent: true,
    calibrationRequired: false,
    calibrationValid: true,
    backendReachable: true,
  };

  assert.notEqual(computeFailSafeStatus({ ...base, cameraConnected: false }).status, 'OK');
  assert.notEqual(computeFailSafeStatus({ ...base, modelConfigured: false }).status, 'OK');
  assert.notEqual(computeFailSafeStatus({ ...base, imageQualityOk: false }).status, 'OK');
  assert.notEqual(computeFailSafeStatus({ ...base, backendReachable: false }).status, 'OK');
});

test('image quality check flags blank or pitch-dark buffers', () => {
  const darkBuf = new Uint8ClampedArray(20 * 20 * 4).fill(0);
  const res = analyzeRgbaImageQuality(darkBuf, 20, 20, null);
  assert.equal(res.qualityOk, false);
  assert.ok(res.qualityIssues.length > 0);
});
