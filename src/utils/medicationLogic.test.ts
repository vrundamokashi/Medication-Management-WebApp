import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBatchStatus,
  computeUsableInventoryStock,
  evaluateStockAndSuggestReorder,
  classifyPrescriptionReview,
  summarizeScheduleMetrics,
  deduplicateOfflineQueue,
  validateCsvBatchImport,
  calculateGeofenceDistanceMeters,
  compareMedicationReconciliation,
  normalizeSpreadsheetId,
  analyzeResidentAdherencePatterns,
  buildResidentOverviewChartData,
  parseGoogleSheetCsv,
  shouldAutoPushSheet,
} from './medicationLogic';

test('computeUsableInventoryStock excludes expired batches and counts expiring soon batches', () => {
  const referenceDate = '2026-11-14';
  const batches = [
    { medicine_id: 'MED-001', batch_number: 'B-101', quantity: 50, expiry_date: '2027-06-01' },
    { medicine_id: 'MED-001', batch_number: 'B-102', quantity: 30, expiry_date: '2026-11-25' },
    { medicine_id: 'MED-001', batch_number: 'B-099', quantity: 40, expiry_date: '2026-10-01' },
  ];

  const summary = computeUsableInventoryStock(batches, referenceDate);
  assert.equal(summary.usableQuantity, 80);
  assert.equal(summary.expiredQuantity, 40);
  assert.equal(summary.expiringSoonCount, 1);
  assert.equal(summary.expiredBatchCount, 1);
});

test('computeBatchStatus accurately identifies expired, expiring soon, and valid dates', () => {
  const ref = '2026-11-14';
  assert.equal(computeBatchStatus('2026-11-01', ref).status, 'EXPIRED');
  assert.equal(computeBatchStatus('2026-11-28', ref).status, 'EXPIRING_SOON');
  assert.equal(computeBatchStatus('2027-03-15', ref).status, 'VALID');
});

test('evaluateStockAndSuggestReorder calculates low stock, suggested quantity, and run-out forecast', () => {
  const lowResult = evaluateStockAndSuggestReorder(18, 25, 3, 30);
  assert.equal(lowResult.isLowStock, true);
  assert.equal(lowResult.suggestedQuantity % 10, 0);
  assert.equal(lowResult.estimatedDaysRemaining, 6);
  assert.equal(lowResult.predictedRunOutDate, '2026-11-20');
});

test('classifyPrescriptionReview identifies overdue and upcoming reviews accurately', () => {
  const ref = '2026-11-14';
  assert.equal(classifyPrescriptionReview('2026-11-10', '2026-12-30', ref).status, 'OVERDUE');
  assert.equal(classifyPrescriptionReview('2026-11-18', '2026-12-30', ref).status, 'REVIEW_REQUIRED');
  assert.equal(classifyPrescriptionReview('2026-12-15', '2026-11-19', ref).status, 'COURSE_ENDING_SOON');
  assert.equal(classifyPrescriptionReview('2026-12-20', '2027-01-20', ref).status, 'ACTIVE');
});

test('summarizeScheduleMetrics counts statuses and returns 0% when empty', () => {
  assert.equal(summarizeScheduleMetrics([]).adherencePercent, 0);
  const schedules = [
    { status: 'GIVEN' },
    { status: 'GIVEN' },
    { status: 'GIVEN' },
    { status: 'MISSED' },
    { status: 'PENDING' },
  ];
  const res = summarizeScheduleMetrics(schedules);
  assert.equal(res.total, 5);
  assert.equal(res.given, 3);
  assert.equal(res.missed, 1);
  assert.equal(res.pending, 1);
  assert.equal(res.adherencePercent, 75);
});

test('deduplicateOfflineQueue prevents duplicate client_sync_id submissions', () => {
  const existing = new Set(['sync-1', 'sync-2']);
  const incoming = [
    { client_sync_id: 'sync-1', schedule_id: 10 },
    { client_sync_id: 'sync-3', schedule_id: 11 },
    { client_sync_id: 'sync-3', schedule_id: 11 },
    { client_sync_id: 'sync-4', schedule_id: 12 },
  ];
  const deduped = deduplicateOfflineQueue(incoming, existing);
  assert.equal(deduped.length, 2);
});

test('validateCsvBatchImport detects valid, duplicate, and invalid CSV stock rows', () => {
  const existing = new Set(['BATCH-100']);
  const rows = [
    {
      rowNumber: 1,
      medicine_code: 'MED-001',
      medicine_name: 'Metformin 500mg',
      batch_number: 'BATCH-200',
      quantity: 120,
      manufacturing_date: '2026-06-01',
      expiry_date: '2027-06-01',
      supplier_name: 'KLE Pharmacy',
    },
    {
      rowNumber: 2,
      medicine_code: 'MED-002',
      medicine_name: 'Amlodipine 5mg',
      batch_number: 'BATCH-100',
      quantity: 60,
      manufacturing_date: '2026-05-01',
      expiry_date: '2027-05-01',
      supplier_name: 'KLE Pharmacy',
    },
    {
      rowNumber: 3,
      medicine_code: 'MED-003',
      medicine_name: '',
      batch_number: 'BATCH-300',
      quantity: -10,
      manufacturing_date: '2026-05-01',
      expiry_date: '2026-01-01',
      supplier_name: 'KLE Pharmacy',
    },
  ];

  const validation = validateCsvBatchImport(rows, existing, '2026-11-14');
  assert.equal(validation.summary.total, 3);
  assert.equal(validation.summary.valid, 1);
  assert.equal(validation.summary.duplicate, 1);
  assert.equal(validation.summary.invalid, 1);
});

test('calculateGeofenceDistanceMeters computes accurate distance for geofence boundary checks', () => {
  // Same point = 0m
  assert.equal(calculateGeofenceDistanceMeters(15.8497, 74.4977, 15.8497, 74.4977), 0);
  // ~550m away in Belagavi
  const dist = calculateGeofenceDistanceMeters(15.8497, 74.4977, 15.8547, 74.4977);
  assert.equal(dist > 500 && dist < 600, true);
});

test('compareMedicationReconciliation flags added, modified, and removed prescriptions', () => {
  const current = [
    { medicine_name: 'Metformin 500mg', dosage: '1 Tablet', frequency: 'Twice Daily', route: 'Oral' },
    { medicine_name: 'Amlodipine 5mg', dosage: '1 Tablet', frequency: 'Once Daily', route: 'Oral' },
  ];
  const updated = [
    { medicine_name: 'Metformin 500mg', dosage: '2 Tablets', frequency: 'Twice Daily', route: 'Oral' },
    { medicine_name: 'Atorvastatin 10mg', dosage: '1 Tablet', frequency: 'Night', route: 'Oral' },
  ];
  const diffs = compareMedicationReconciliation(current, updated);
  assert.equal(diffs.find((d) => d.medicine_name === 'Metformin 500mg')?.changeType, 'MODIFIED');
  assert.equal(diffs.find((d) => d.medicine_name === 'Atorvastatin 10mg')?.changeType, 'ADDED');
  assert.equal(diffs.find((d) => d.medicine_name === 'Amlodipine 5mg')?.changeType, 'REMOVED');
});

test('normalizeSpreadsheetId strips trailing slashes and extracts ID from full Google Sheets URLs', () => {
  assert.equal(
    normalizeSpreadsheetId('1IxDcKnlV3jrpU4XRVm4bMUBTbcA4zrV6ap7VfRVBsIY/'),
    '1IxDcKnlV3jrpU4XRVm4bMUBTbcA4zrV6ap7VfRVBsIY'
  );
  assert.equal(
    normalizeSpreadsheetId('https://docs.google.com/spreadsheets/d/1IxDcKnlV3jrpU4XRVm4bMUBTbcA4zrV6ap7VfRVBsIY/edit#gid=0'),
    '1IxDcKnlV3jrpU4XRVm4bMUBTbcA4zrV6ap7VfRVBsIY'
  );
});

test('analyzeResidentAdherencePatterns calculates scores and highlights missed/refused patterns', () => {
  const residents = [
    { resident_code: 'AY-RES-101', full_name: 'Smt. Kamalabai Deshpande', room_number: 'A-101' },
  ];
  const records = [
    { resident_code: 'AY-RES-101', medicine_name: 'Amlodipine 5mg', slot: 'Morning', scheduled_time: '08:00 AM', status: 'GIVEN', notes: '' },
    { resident_code: 'AY-RES-101', medicine_name: 'Metformin 500mg', slot: 'Night', scheduled_time: '08:00 PM', status: 'REFUSED', notes: 'Felt nauseous' },
    { resident_code: 'AY-RES-101', medicine_name: 'Atorvastatin 10mg', slot: 'Night', scheduled_time: '09:00 PM', status: 'MISSED', notes: 'Asleep' },
  ];

  const patterns = analyzeResidentAdherencePatterns(residents, records);
  assert.equal(patterns.length, 1);
  assert.equal(patterns[0].adherenceScore, 33);
  assert.equal(patterns[0].riskLevel, 'HIGH_RISK');
  assert.equal(patterns[0].missedOrRefusedEvents.length, 2);
  assert.equal(
    patterns[0].patternHighlights.some((p) => p.includes('Recurring Night non-adherence')),
    true
  );
});

test('buildResidentOverviewChartData builds Recharts rows and summary metrics across residents', () => {
  const residents = [
    {
      resident_code: 'AY-RES-101',
      full_name: 'Smt. Kamalabai Deshpande',
      room_number: 'A-101',
      active: 1,
    },
    {
      resident_code: 'AY-RES-102',
      full_name: 'Shri Raghavendra Joshi',
      room_number: 'B-104',
      active: 1,
    },
  ];
  const schedules = [
    { resident_code: 'AY-RES-101', status: 'GIVEN' },
    { resident_code: 'AY-RES-101', status: 'GIVEN' },
    { resident_code: 'AY-RES-102', status: 'GIVEN' },
    { resident_code: 'AY-RES-102', status: 'MISSED' },
  ];

  const overview = buildResidentOverviewChartData(residents, schedules);
  assert.equal(overview.chartRows.length, 2);
  assert.equal(overview.chartRows[0].adherenceRate, 100);
  assert.equal(overview.chartRows[0].statusTier, 'Optimal (≥85%)');
  assert.equal(overview.chartRows[1].adherenceRate, 50);
  assert.equal(overview.chartRows[1].statusTier, 'Attention (<65%)');
  assert.equal(overview.summary.averageAdherenceRate, 75);
  assert.equal(overview.summary.totalGiven, 3);
  assert.equal(overview.summary.totalMissed, 1);
});

test('parseGoogleSheetCsv parses quoted Google Sheets CSV export rows accurately', () => {
  const csv = `"Resident Code","QR Token","Full Name","Age","Gender","Room"\n"AY-RES-101","MC-QR-4D428264D95E","NARENDRA MODI","672","Female","A-101"`;
  const parsed = parseGoogleSheetCsv(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0][0], 'Resident Code');
  assert.equal(parsed[1][0], 'AY-RES-101');
  assert.equal(parsed[1][2], 'NARENDRA MODI');
  assert.equal(parsed[1][5], 'A-101');
});

test('shouldAutoPushSheet triggers only on mutating clinical data endpoints', () => {
  assert.equal(shouldAutoPushSheet('/api/residents', 'POST'), true);
  assert.equal(shouldAutoPushSheet('/api/residents/AY-RES-101', 'PUT'), true);
  assert.equal(shouldAutoPushSheet('/api/doses/record', 'POST'), true);
  assert.equal(shouldAutoPushSheet('/api/prescriptions', 'POST'), true);
  assert.equal(shouldAutoPushSheet('/api/inventory/csv-confirm', 'POST'), true);
  assert.equal(shouldAutoPushSheet('/api/reorders/1', 'PATCH'), true);

  assert.equal(shouldAutoPushSheet('/api/state?date=2026-11-14', 'GET'), false);
  assert.equal(shouldAutoPushSheet('/api/sheets/sync-push', 'POST'), false);
  assert.equal(shouldAutoPushSheet('/api/sheets/sync-pull', 'POST'), false);
  assert.equal(shouldAutoPushSheet('/api/auth/login', 'POST'), false);
  assert.equal(shouldAutoPushSheet('/api/gemini/assistant', 'POST'), false);
  assert.equal(shouldAutoPushSheet('/api/notifications/read-all', 'POST'), false);
  assert.equal(shouldAutoPushSheet('/api/inventory/csv-preview', 'POST'), false);
});
