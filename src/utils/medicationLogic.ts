export type DoseStatus = 'PENDING' | 'GIVEN' | 'MISSED' | 'REFUSED';
export type BatchStatus = 'EXPIRED' | 'EXPIRING_SOON' | 'VALID';
export type ReviewStatus = 'OVERDUE' | 'REVIEW_REQUIRED' | 'COURSE_ENDING_SOON' | 'ACTIVE';

export interface BatchRecord {
  id?: number;
  medicine_id?: string;
  medicine_code?: string;
  batch_number: string;
  quantity: number;
  manufacturing_date?: string;
  expiry_date: string;
  supplier_name?: string;
}

export interface UsableStockSummary {
  usableQuantity: number;
  expiredQuantity: number;
  expiringSoonCount: number;
  expiredBatchCount: number;
}

export interface CsvBatchRowInput {
  rowNumber: number;
  medicine_code: string;
  medicine_name: string;
  batch_number: string;
  quantity: string | number;
  manufacturing_date: string;
  expiry_date: string;
  supplier_name: string;
}

export interface CsvBatchValidationResult {
  rowNumber: number;
  medicine_code: string;
  medicine_name: string;
  batch_number: string;
  quantity: number;
  manufacturing_date: string;
  expiry_date: string;
  supplier_name: string;
  status: 'VALID' | 'DUPLICATE' | 'INVALID';
  errors: string[];
}

export interface ReconciliationItem {
  medicine_name: string;
  dosage: string;
  frequency: string;
  route: string;
}

export interface ReconciliationDiff {
  medicine_name: string;
  changeType: 'ADDED' | 'MODIFIED' | 'REMOVED' | 'UNCHANGED';
  currentDetail: string;
  updatedDetail: string;
}

/**
 * Computes the number of calendar days from referenceDate (YYYY-MM-DD) to targetDate (YYYY-MM-DD).
 */
export function daysBetween(referenceDate: string, targetDate: string): number {
  const ref = new Date(`${referenceDate.slice(0, 10)}T00:00:00Z`).getTime();
  const tgt = new Date(`${targetDate.slice(0, 10)}T00:00:00Z`).getTime();
  if (isNaN(ref) || isNaN(tgt)) return 0;
  return Math.round((tgt - ref) / (1000 * 60 * 60 * 24));
}

/**
 * Classifies a medicine batch as EXPIRED, EXPIRING_SOON (<= 30 days), or VALID.
 */
export function computeBatchStatus(
  expiryDate: string,
  referenceDate: string,
  warningDays = 30
): { status: BatchStatus; daysUntilExpiry: number } {
  const daysUntilExpiry = daysBetween(referenceDate, expiryDate);
  if (daysUntilExpiry < 0) {
    return { status: 'EXPIRED', daysUntilExpiry };
  }
  if (daysUntilExpiry <= warningDays) {
    return { status: 'EXPIRING_SOON', daysUntilExpiry };
  }
  return { status: 'VALID', daysUntilExpiry };
}

/**
 * Calculates usable stock by strictly excluding expired batches.
 */
export function computeUsableInventoryStock(
  batches: BatchRecord[],
  referenceDate: string,
  warningDays = 30
): UsableStockSummary {
  let usableQuantity = 0;
  let expiredQuantity = 0;
  let expiringSoonCount = 0;
  let expiredBatchCount = 0;

  for (const batch of batches) {
    const qty = Math.max(0, Number(batch.quantity) || 0);
    if (qty === 0) continue;
    const { status } = computeBatchStatus(batch.expiry_date, referenceDate, warningDays);
    if (status === 'EXPIRED') {
      expiredQuantity += qty;
      expiredBatchCount += 1;
    } else {
      usableQuantity += qty;
      if (status === 'EXPIRING_SOON') {
        expiringSoonCount += 1;
      }
    }
  }

  return {
    usableQuantity,
    expiredQuantity,
    expiringSoonCount,
    expiredBatchCount,
  };
}

/**
 * Evaluates whether a medicine has reached or fallen below its minimum stock threshold
 * and computes a suggested reorder quantity.
 */
export function evaluateStockAndSuggestReorder(
  usableStock: number,
  minStockLevel: number,
  dailyConsumptionRate: number,
  forecastHorizonDays = 30
): {
  isLowStock: boolean;
  suggestedQuantity: number;
  targetStock: number;
  estimatedDaysRemaining: number;
  predictedRunOutDate: string;
} {
  const safeUsable = Math.max(0, usableStock);
  const safeMin = Math.max(1, minStockLevel);
  const safeDaily = Math.max(0.5, dailyConsumptionRate || 1);
  const horizon = Math.max(7, forecastHorizonDays);

  const isLowStock = safeUsable <= safeMin;
  const targetStock = Math.max(Math.ceil(safeMin * 2.5), Math.ceil(safeDaily * horizon + safeMin * 0.5));
  const rawShortfall = Math.max(safeMin, targetStock - safeUsable);
  const suggestedQuantity = Math.ceil(rawShortfall / 10) * 10;

  const estimatedDaysRemaining = Math.floor(safeUsable / safeDaily);
  const runOutMs = new Date('2026-11-14T00:00:00Z').getTime() + estimatedDaysRemaining * 86400000;
  const predictedRunOutDate = new Date(runOutMs).toISOString().slice(0, 10);

  return {
    isLowStock,
    suggestedQuantity,
    targetStock,
    estimatedDaysRemaining,
    predictedRunOutDate,
  };
}

/**
 * Classifies a prescription's review and renewal status.
 */
export function classifyPrescriptionReview(
  reviewDate: string,
  endDate: string,
  referenceDate: string,
  noticeWindowDays = 7
): {
  status: ReviewStatus;
  daysToReview: number;
  daysToEnd: number;
} {
  const daysToReview = daysBetween(referenceDate, reviewDate);
  const daysToEnd = daysBetween(referenceDate, endDate);

  if (daysToReview < 0 || daysToEnd < 0) {
    return { status: 'OVERDUE', daysToReview, daysToEnd };
  }
  if (daysToReview <= noticeWindowDays) {
    return { status: 'REVIEW_REQUIRED', daysToReview, daysToEnd };
  }
  if (daysToEnd <= noticeWindowDays) {
    return { status: 'COURSE_ENDING_SOON', daysToReview, daysToEnd };
  }
  return { status: 'ACTIVE', daysToReview, daysToEnd };
}

/**
 * Summarizes daily medication schedule status counts and adherence rate.
 */
export function summarizeScheduleMetrics(schedules: Array<{ status: string }>): {
  total: number;
  given: number;
  pending: number;
  missed: number;
  refused: number;
  adherencePercent: number;
} {
  let given = 0;
  let pending = 0;
  let missed = 0;
  let refused = 0;

  for (const item of schedules) {
    const st = item.status?.toUpperCase();
    if (st === 'GIVEN') given++;
    else if (st === 'MISSED') missed++;
    else if (st === 'REFUSED') refused++;
    else pending++;
  }

  const total = schedules.length;
  const resolved = given + missed + refused;
  const adherencePercent = resolved > 0 ? Math.round((given / resolved) * 100) : total > 0 ? 0 : 0;

  return {
    total,
    given,
    pending,
    missed,
    refused,
    adherencePercent,
  };
}

/**
 * Filters out offline medication logs whose client_sync_id has already been processed.
 */
export function deduplicateOfflineQueue<T extends { client_sync_id: string }>(
  incomingQueue: T[],
  alreadySyncedIds: Set<string>
): T[] {
  const seenInBatch = new Set<string>();
  const accepted: T[] = [];

  for (const item of incomingQueue) {
    if (!item.client_sync_id) continue;
    if (alreadySyncedIds.has(item.client_sync_id) || seenInBatch.has(item.client_sync_id)) {
      continue;
    }
    seenInBatch.add(item.client_sync_id);
    accepted.push(item);
  }

  return accepted;
}

/**
 * Validates CSV stock batch rows, checking required fields, positive quantities,
 * valid manufacturing/expiry dates, and duplicate batch numbers.
 */
export function validateCsvBatchImport(
  rows: CsvBatchRowInput[],
  existingBatchNumbers: Set<string>,
  referenceDate: string
): {
  results: CsvBatchValidationResult[];
  summary: {
    total: number;
    valid: number;
    duplicate: number;
    invalid: number;
  };
} {
  const seenBatchInUpload = new Set<string>();
  const results: CsvBatchValidationResult[] = [];
  let valid = 0;
  let duplicate = 0;
  let invalid = 0;

  for (const row of rows) {
    const errors: string[] = [];
    const medName = String(row.medicine_name || '').trim();
    const medCode = String(row.medicine_code || '').trim();
    const batchNo = String(row.batch_number || '').trim();
    const qty = Number(row.quantity);
    const mfgDate = String(row.manufacturing_date || '').trim();
    const expDate = String(row.expiry_date || '').trim();
    const supplier = String(row.supplier_name || '').trim();

    if (!medName) errors.push('Missing medicine name');
    if (!batchNo) errors.push('Missing batch number');
    if (isNaN(qty) || qty <= 0) errors.push('Quantity must be a positive number');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expDate)) {
      errors.push('Expiry date must be YYYY-MM-DD');
    } else if (daysBetween(referenceDate, expDate) < 0) {
      errors.push('Batch is already expired');
    }
    if (mfgDate && /^\d{4}-\d{2}-\d{2}$/.test(mfgDate) && /^\d{4}-\d{2}-\d{2}$/.test(expDate)) {
      if (daysBetween(mfgDate, expDate) <= 0) {
        errors.push('Expiry date must be after manufacturing date');
      }
    }

    const isDup =
      batchNo !== '' &&
      (existingBatchNumbers.has(batchNo.toUpperCase()) || seenBatchInUpload.has(batchNo.toUpperCase()));

    if (batchNo) {
      seenBatchInUpload.add(batchNo.toUpperCase());
    }

    let status: 'VALID' | 'DUPLICATE' | 'INVALID' = 'VALID';
    if (isDup) {
      status = 'DUPLICATE';
      errors.push(`Duplicate batch number (${batchNo})`);
      duplicate++;
    } else if (errors.length > 0) {
      status = 'INVALID';
      invalid++;
    } else {
      valid++;
    }

    results.push({
      rowNumber: row.rowNumber,
      medicine_code: medCode || 'AUTO',
      medicine_name: medName,
      batch_number: batchNo,
      quantity: isNaN(qty) ? 0 : qty,
      manufacturing_date: mfgDate || referenceDate,
      expiry_date: expDate,
      supplier_name: supplier || 'Authorized Pharmacy Supplier',
      status,
      errors,
    });
  }

  return {
    results,
    summary: {
      total: rows.length,
      valid,
      duplicate,
      invalid,
    },
  };
}

/**
 * Computes Haversine distance in meters between two GPS coordinates for opt-in resident geofencing.
 */
export function calculateGeofenceDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Compares active resident prescriptions with an updated doctor prescription list for Medication Reconciliation.
 */
export function compareMedicationReconciliation(
  currentList: ReconciliationItem[],
  doctorUpdatedList: ReconciliationItem[]
): ReconciliationDiff[] {
  const diffs: ReconciliationDiff[] = [];
  const currentMap = new Map<string, ReconciliationItem>();
  for (const item of currentList) {
    currentMap.set(item.medicine_name.trim().toLowerCase(), item);
  }
  const updatedMap = new Map<string, ReconciliationItem>();
  for (const item of doctorUpdatedList) {
    updatedMap.set(item.medicine_name.trim().toLowerCase(), item);
  }

  for (const [key, upd] of updatedMap.entries()) {
    const curr = currentMap.get(key);
    if (!curr) {
      diffs.push({
        medicine_name: upd.medicine_name,
        changeType: 'ADDED',
        currentDetail: 'Not currently prescribed',
        updatedDetail: `${upd.dosage} · ${upd.frequency} (${upd.route})`,
      });
    } else {
      const currStr = `${curr.dosage} · ${curr.frequency} (${curr.route})`;
      const updStr = `${upd.dosage} · ${upd.frequency} (${upd.route})`;
      if (currStr.toLowerCase() !== updStr.toLowerCase()) {
        diffs.push({
          medicine_name: upd.medicine_name,
          changeType: 'MODIFIED',
          currentDetail: currStr,
          updatedDetail: updStr,
        });
      } else {
        diffs.push({
          medicine_name: upd.medicine_name,
          changeType: 'UNCHANGED',
          currentDetail: currStr,
          updatedDetail: updStr,
        });
      }
    }
  }

  for (const [key, curr] of currentMap.entries()) {
    if (!updatedMap.has(key)) {
      diffs.push({
        medicine_name: curr.medicine_name,
        changeType: 'REMOVED',
        currentDetail: `${curr.dosage} · ${curr.frequency} (${curr.route})`,
        updatedDetail: 'Discontinued / Omitted in new prescription',
      });
    }
  }

  return diffs;
}

/**
 * Normalizes a raw Google Spreadsheet ID or full Google Sheets URL, stripping trailing slashes,
 * query strings, and URL path segments.
 */
export function normalizeSpreadsheetId(rawInput: string | null | undefined): string {
  if (!rawInput) return '';
  const trimmed = String(rawInput).trim();
  if (!trimmed) return '';

  // Check if full Google Sheets URL: https://docs.google.com/spreadsheets/d/<ID>/...
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }

  // Otherwise strip any trailing/leading slashes or query/hash fragments
  return trimmed
    .split('?')[0]
    .split('#')[0]
    .replace(/^\/+|\/+$/g, '')
    .trim();
}

export interface ResidentScheduleLogRecord {
  resident_code: string;
  medicine_name?: string;
  slot?: string;
  scheduled_time?: string;
  status: string;
  notes?: string | null;
  administered_at?: string | null;
}

export interface SlotAdherenceStat {
  slot: 'Morning' | 'Afternoon' | 'Evening' | 'Night';
  total: number;
  given: number;
  missed: number;
  refused: number;
  pending: number;
  adherencePercent: number;
}

export interface ResidentAdherencePattern {
  resident_code: string;
  full_name: string;
  room_number: string;
  adherenceScore: number;
  riskLevel: 'EXCELLENT' | 'MODERATE' | 'HIGH_RISK' | 'NO_DATA';
  totalScheduled: number;
  givenCount: number;
  missedCount: number;
  refusedCount: number;
  pendingCount: number;
  slotBreakdown: SlotAdherenceStat[];
  patternHighlights: string[];
  missedOrRefusedEvents: Array<{
    medicine_name: string;
    slot: string;
    scheduled_time: string;
    status: 'MISSED' | 'REFUSED';
    reason: string;
  }>;
}

/**
 * Calculates Resident Medication Adherence Score and detects patterns of missed or refused doses
 * across shifts/slots and specific medicines based on actual recorded schedules/logs.
 */
export function analyzeResidentAdherencePatterns(
  residents: Array<{ resident_code: string; full_name: string; room_number: string }>,
  scheduleRecords: ResidentScheduleLogRecord[]
): ResidentAdherencePattern[] {
  const slotsOrder: Array<'Morning' | 'Afternoon' | 'Evening' | 'Night'> = [
    'Morning',
    'Afternoon',
    'Evening',
    'Night',
  ];

  return residents.map((res) => {
    const records = scheduleRecords.filter((s) => s.resident_code === res.resident_code);
    const metrics = summarizeScheduleMetrics(records);
    const resolvedCount = metrics.given + metrics.missed + metrics.refused;

    const slotBreakdown: SlotAdherenceStat[] = slotsOrder.map((slotName) => {
      const slotItems = records.filter(
        (r) => (r.slot || 'Morning').toLowerCase() === slotName.toLowerCase()
      );
      const sm = summarizeScheduleMetrics(slotItems);
      return {
        slot: slotName,
        total: sm.total,
        given: sm.given,
        missed: sm.missed,
        refused: sm.refused,
        pending: sm.pending,
        adherencePercent: sm.adherencePercent,
      };
    });

    const missedOrRefusedEvents = records
      .filter((r) => r.status === 'MISSED' || r.status === 'REFUSED')
      .map((r) => ({
        medicine_name: r.medicine_name || 'Prescribed Medicine',
        slot: r.slot || 'Morning',
        scheduled_time: r.scheduled_time || 'Scheduled Slot',
        status: r.status as 'MISSED' | 'REFUSED',
        reason: r.notes?.trim() || `Marked ${r.status.toLowerCase()} during round`,
      }));

    const patternHighlights: string[] = [];

    if (resolvedCount === 0) {
      if (metrics.pending > 0) {
        patternHighlights.push(`${metrics.pending} dose(s) pending administration today`);
      } else {
        patternHighlights.push('No recorded doses yet');
      }
    } else {
      // Detect slot concentration pattern
      for (const sb of slotBreakdown) {
        const slotFailures = sb.missed + sb.refused;
        if (slotFailures >= 2) {
          patternHighlights.push(
            `Recurring ${sb.slot} non-adherence (${sb.missed} missed, ${sb.refused} refused)`
          );
        } else if (slotFailures === 1) {
          patternHighlights.push(
            `${sb.slot} slot had ${sb.refused > 0 ? '1 refused' : '1 missed'} dose`
          );
        }
      }

      // Detect medicine-specific pattern
      const medFailureCounts = new Map<string, { missed: number; refused: number }>();
      for (const ev of missedOrRefusedEvents) {
        const prev = medFailureCounts.get(ev.medicine_name) || { missed: 0, refused: 0 };
        if (ev.status === 'MISSED') prev.missed++;
        if (ev.status === 'REFUSED') prev.refused++;
        medFailureCounts.set(ev.medicine_name, prev);
      }

      for (const [medName, counts] of medFailureCounts.entries()) {
        if (counts.refused > 0) {
          patternHighlights.push(`${medName}: refused ${counts.refused}x`);
        } else if (counts.missed > 0) {
          patternHighlights.push(`${medName}: missed ${counts.missed}x`);
        }
      }

      if (patternHighlights.length === 0 && metrics.adherencePercent === 100) {
        patternHighlights.push('100% on-time adherence across all recorded doses');
      }
    }

    let riskLevel: 'EXCELLENT' | 'MODERATE' | 'HIGH_RISK' | 'NO_DATA' = 'NO_DATA';
    if (resolvedCount > 0) {
      if (
        metrics.adherencePercent < 70 ||
        metrics.missed + metrics.refused >= 2 ||
        metrics.refused >= 1
      ) {
        riskLevel = 'HIGH_RISK';
      } else if (metrics.adherencePercent < 90 || metrics.missed >= 1) {
        riskLevel = 'MODERATE';
      } else {
        riskLevel = 'EXCELLENT';
      }
    }

    return {
      resident_code: res.resident_code,
      full_name: res.full_name,
      room_number: res.room_number,
      adherenceScore: metrics.adherencePercent,
      riskLevel,
      totalScheduled: metrics.total,
      givenCount: metrics.given,
      missedCount: metrics.missed,
      refusedCount: metrics.refused,
      pendingCount: metrics.pending,
      slotBreakdown,
      patternHighlights,
      missedOrRefusedEvents,
    };
  });
}

export interface ResidentOverviewChartRow {
  resident_code: string;
  full_name: string;
  short_name: string;
  room_number: string;
  caretaker_name: string;
  adherenceRate: number;
  targetRate: number;
  givenCount: number;
  missedCount: number;
  refusedCount: number;
  pendingCount: number;
  totalScheduled: number;
  statusTier: 'Optimal (≥85%)' | 'Moderate (65–84%)' | 'Attention (<65%)' | 'No Doses Logged';
  fillColor: string;
}

export interface ResidentOverviewSummary {
  chartRows: ResidentOverviewChartRow[];
  tierDistribution: Array<{
    name: string;
    value: number;
    color: string;
  }>;
  summary: {
    totalResidents: number;
    averageAdherenceRate: number;
    optimalCount: number;
    moderateCount: number;
    attentionCount: number;
    noDataCount: number;
    totalScheduled: number;
    totalGiven: number;
    totalMissed: number;
    totalRefused: number;
    totalPending: number;
  };
}

/**
 * Builds structured Recharts dataset and aggregate adherence metrics across all active residents.
 */
export function buildResidentOverviewChartData(
  residents: Array<{
    resident_code: string;
    full_name: string;
    room_number: string;
    caretaker_name?: string;
    adherence_score?: number;
    given_count?: number;
    missed_count?: number;
    refused_count?: number;
    pending_count?: number;
    active?: number;
  }>,
  schedules: Array<{
    resident_code: string;
    status: string;
  }> = []
): ResidentOverviewSummary {
  const activeResidents = residents.filter((r) => r.active !== 0);

  let optimalCount = 0;
  let moderateCount = 0;
  let attentionCount = 0;
  let noDataCount = 0;
  let totalScheduled = 0;
  let totalGiven = 0;
  let totalMissed = 0;
  let totalRefused = 0;
  let totalPending = 0;
  let adherenceSum = 0;
  let adherenceResidentCount = 0;

  const chartRows: ResidentOverviewChartRow[] = activeResidents.map((r) => {
    const resSchedules = schedules.filter((s) => s.resident_code === r.resident_code);
    const schedMetrics = summarizeScheduleMetrics(resSchedules);

    const givenCount =
      resSchedules.length > 0 ? schedMetrics.given : Number(r.given_count || 0);
    const missedCount =
      resSchedules.length > 0 ? schedMetrics.missed : Number(r.missed_count || 0);
    const refusedCount =
      resSchedules.length > 0 ? schedMetrics.refused : Number(r.refused_count || 0);
    const pendingCount =
      resSchedules.length > 0 ? schedMetrics.pending : Number(r.pending_count || 0);
    const residentTotal = givenCount + missedCount + refusedCount + pendingCount;
    const resolved = givenCount + missedCount + refusedCount;

    const adherenceRate =
      resolved > 0
        ? Math.round((givenCount / resolved) * 100)
        : typeof r.adherence_score === 'number' && residentTotal > 0
        ? r.adherence_score
        : 0;

    totalScheduled += residentTotal;
    totalGiven += givenCount;
    totalMissed += missedCount;
    totalRefused += refusedCount;
    totalPending += pendingCount;

    let statusTier: ResidentOverviewChartRow['statusTier'] = 'No Doses Logged';
    let fillColor = '#64748B';

    if (resolved === 0 && residentTotal === 0) {
      noDataCount++;
      statusTier = 'No Doses Logged';
      fillColor = '#64748B';
    } else if (resolved === 0 && pendingCount > 0) {
      noDataCount++;
      statusTier = 'No Doses Logged';
      fillColor = '#0284C7';
    } else {
      adherenceSum += adherenceRate;
      adherenceResidentCount++;
      if (adherenceRate >= 85) {
        optimalCount++;
        statusTier = 'Optimal (≥85%)';
        fillColor = '#0F766E';
      } else if (adherenceRate >= 65) {
        moderateCount++;
        statusTier = 'Moderate (65–84%)';
        fillColor = '#D97706';
      } else {
        attentionCount++;
        statusTier = 'Attention (<65%)';
        fillColor = '#DC2626';
      }
    }

    const cleanName = String(r.full_name || r.resident_code).trim();
    const shortName =
      cleanName.length > 16 ? `${cleanName.slice(0, 14).trim()}…` : cleanName;

    return {
      resident_code: r.resident_code,
      full_name: cleanName,
      short_name: `${shortName} (${r.room_number})`,
      room_number: r.room_number,
      caretaker_name: r.caretaker_name || 'Duty Caretaker',
      adherenceRate,
      targetRate: 90,
      givenCount,
      missedCount,
      refusedCount,
      pendingCount,
      totalScheduled: residentTotal,
      statusTier,
      fillColor,
    };
  });

  const averageAdherenceRate =
    adherenceResidentCount > 0
      ? Math.round(adherenceSum / adherenceResidentCount)
      : totalGiven + totalMissed + totalRefused > 0
      ? Math.round((totalGiven / (totalGiven + totalMissed + totalRefused)) * 100)
      : 0;

  const tierDistribution = [
    { name: 'Optimal (≥85%)', value: optimalCount, color: '#0F766E' },
    { name: 'Moderate (65–84%)', value: moderateCount, color: '#D97706' },
    { name: 'Attention (<65%)', value: attentionCount, color: '#DC2626' },
    { name: 'Pending / No Logs', value: noDataCount, color: '#64748B' },
  ].filter((item) => item.value > 0);

  return {
    chartRows,
    tierDistribution,
    summary: {
      totalResidents: activeResidents.length,
      averageAdherenceRate,
      optimalCount,
      moderateCount,
      attentionCount,
      noDataCount,
      totalScheduled,
      totalGiven,
      totalMissed,
      totalRefused,
      totalPending,
    },
  };
}

/**
 * Parses RFC-4180 CSV text returned by Google Sheets gviz CSV export into a 2D array of strings.
 */
export function parseGoogleSheetCsv(csvText: string): string[][] {
  if (!csvText || !csvText.trim()) return [];
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentCell.trim());
        if (currentRow.some((cell) => cell !== '')) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentCell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentCell.trim());
        if (currentRow.some((cell) => cell !== '')) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell !== '' || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell !== '')) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Determines whether a completed API request should trigger an automatic push
 * to the connected Google Sheet when the user is signed in with Google and has
 * auto-sync enabled.
 */
export function shouldAutoPushSheet(url: string, method?: string): boolean {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(upperMethod)) {
    return false;
  }
  const cleanUrl = String(url || '').split('?')[0];
  if (!cleanUrl.startsWith('/api/')) {
    return false;
  }
  // Never trigger auto-push on sheet endpoints, auth, AI chat, read-receipts, or dry-run previews
  const excludedPrefixes = [
    '/api/sheets/',
    '/api/auth/',
    '/api/gemini/',
    '/api/notifications/',
  ];
  if (excludedPrefixes.some((prefix) => cleanUrl.startsWith(prefix))) {
    return false;
  }
  if (cleanUrl === '/api/inventory/csv-preview') {
    return false;
  }
  return true;
}
