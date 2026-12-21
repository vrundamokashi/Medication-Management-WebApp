import express from 'express';
import http from 'http';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import {
  computeBatchStatus,
  computeUsableInventoryStock,
  evaluateStockAndSuggestReorder,
  classifyPrescriptionReview,
  summarizeScheduleMetrics,
  validateCsvBatchImport,
  calculateGeofenceDistanceMeters,
  normalizeSpreadsheetId,
  parseGoogleSheetCsv,
  type CsvBatchRowInput,
} from './src/utils/medicationLogic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = path.resolve(__dirname, 'medicare.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const REQUIRED_SHEET_TABS = [
  'Users',
  'Residents',
  'Caretakers',
  'Shifts',
  'Medicines',
  'Prescriptions',
  'Medication Schedules',
  'Medication Logs',
  'Inventory',
  'Stock Batches',
  'Reorder Requests',
  'Prescription Reviews',
  'Shift Handovers',
  'Notifications',
  'Audit Logs',
];

// Do not hardcode a legacy spreadsheet ID; spreadsheets are connected or created fresh by the admin.
const DEFAULT_SPREADSHEET_ID = '';

function hashPassword(password: string, salt = 'anandyatri_belagavi_salt'): string {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function generateSecureQrToken(): string {
  return `MC-QR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

function getTodayDate(): string {
  return '2026-11-14';
}

function getNowTimestamp(): string {
  return `${getTodayDate()} ${new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function getRealSyncTimestamp(): string {
  const now = new Date();
  return now.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS Users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'caretaker', 'resident')),
      phone TEXT,
      shift TEXT,
      resident_code TEXT,
      active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS Residents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resident_code TEXT UNIQUE NOT NULL,
      qr_token TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      age INTEGER NOT NULL,
      gender TEXT,
      room_number TEXT NOT NULL,
      emergency_contact TEXT NOT NULL,
      family_email TEXT,
      medical_info TEXT NOT NULL,
      allergies TEXT DEFAULT 'None known',
      assigned_caretaker_id INTEGER,
      photo_url TEXT,
      geofence_consent INTEGER DEFAULT 0,
      safe_lat REAL DEFAULT 15.8497,
      safe_lng REAL DEFAULT 74.4977,
      safe_radius_m INTEGER DEFAULT 150,
      last_lat REAL,
      last_lng REAL,
      last_location_at TEXT,
      location_status TEXT DEFAULT 'UNAVAILABLE',
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS Shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shift_name TEXT NOT NULL CHECK(shift_name IN ('Morning', 'Afternoon', 'Night')),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      shift_date TEXT NOT NULL,
      assigned_caretaker_ids TEXT NOT NULL,
      assigned_caretaker_names TEXT NOT NULL,
      assigned_resident_codes TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS Medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_code TEXT UNIQUE NOT NULL,
      barcode TEXT UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      dosage_form TEXT NOT NULL,
      route TEXT NOT NULL,
      manufacturer TEXT,
      storage_instructions TEXT DEFAULT 'Store below 25°C in a dry place'
    );

    CREATE TABLE IF NOT EXISTS Prescriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resident_code TEXT NOT NULL,
      medicine_code TEXT NOT NULL,
      dosage TEXT NOT NULL,
      route TEXT NOT NULL,
      frequency TEXT NOT NULL,
      scheduled_timings TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      doctor_name TEXT NOT NULL,
      prescription_date TEXT NOT NULL,
      review_date TEXT NOT NULL,
      special_instructions TEXT,
      quantity_required INTEGER NOT NULL DEFAULT 30,
      active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS MedicationSchedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prescription_id INTEGER NOT NULL,
      resident_code TEXT NOT NULL,
      medicine_code TEXT NOT NULL,
      scheduled_date TEXT NOT NULL,
      slot TEXT NOT NULL CHECK(slot IN ('Morning', 'Afternoon', 'Evening', 'Night')),
      scheduled_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'GIVEN', 'MISSED', 'REFUSED')),
      administered_at TEXT,
      caretaker_id INTEGER,
      caretaker_name TEXT,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS MedicationLogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      schedule_id INTEGER NOT NULL,
      resident_code TEXT NOT NULL,
      medicine_code TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('GIVEN', 'MISSED', 'REFUSED')),
      administered_at TEXT NOT NULL,
      caretaker_id INTEGER NOT NULL,
      caretaker_name TEXT NOT NULL,
      notes TEXT,
      client_sync_id TEXT UNIQUE
    );

    CREATE TABLE IF NOT EXISTS Inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_code TEXT UNIQUE NOT NULL,
      available_quantity INTEGER NOT NULL DEFAULT 0,
      min_stock_level INTEGER NOT NULL DEFAULT 25,
      daily_consumption_rate INTEGER NOT NULL DEFAULT 2,
      supplier_name TEXT NOT NULL,
      supplier_contact TEXT,
      storage_location TEXT NOT NULL,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS MedicineBatches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_code TEXT NOT NULL,
      batch_number TEXT UNIQUE NOT NULL,
      quantity INTEGER NOT NULL,
      manufacturing_date TEXT NOT NULL DEFAULT '2026-06-01',
      expiry_date TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      storage_info TEXT,
      received_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ReorderRequests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_code TEXT NOT NULL,
      current_stock INTEGER NOT NULL,
      suggested_quantity INTEGER NOT NULL,
      requested_quantity INTEGER NOT NULL,
      supplier_name TEXT NOT NULL,
      request_date TEXT NOT NULL,
      approval_status TEXT NOT NULL DEFAULT 'Awaiting Approval',
      order_status TEXT NOT NULL DEFAULT 'Awaiting Approval',
      requested_by TEXT NOT NULL,
      approved_by TEXT,
      received_quantity INTEGER,
      received_date TEXT,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS PrescriptionReviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prescription_id INTEGER UNIQUE NOT NULL,
      resident_code TEXT NOT NULL,
      medicine_code TEXT NOT NULL,
      review_date TEXT NOT NULL,
      course_end_date TEXT NOT NULL,
      status TEXT NOT NULL,
      doctor_name TEXT NOT NULL,
      doctor_decision_notes TEXT,
      last_reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS ShiftHandovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      caretaker_id INTEGER NOT NULL,
      caretaker_name TEXT NOT NULL,
      shift_name TEXT NOT NULL,
      handover_time TEXT NOT NULL,
      given_count INTEGER NOT NULL,
      pending_count INTEGER NOT NULL,
      missed_count INTEGER NOT NULL,
      resident_observations TEXT NOT NULL,
      stock_issues TEXT,
      followup_instructions TEXT NOT NULL,
      acknowledged_by TEXT
    );

    CREATE TABLE IF NOT EXISTS Incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resident_code TEXT NOT NULL,
      resident_name TEXT NOT NULL,
      incident_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'warning',
      description TEXT NOT NULL,
      reported_by TEXT NOT NULL,
      responded_by TEXT,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open'
    );

    CREATE TABLE IF NOT EXISTS ResidentAssistance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resident_code TEXT NOT NULL,
      resident_name TEXT NOT NULL,
      room_number TEXT NOT NULL,
      request_type TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      responded_by TEXT,
      responded_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS SafetyLogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resident_code TEXT NOT NULL,
      resident_name TEXT NOT NULL,
      event_type TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      distance_meters INTEGER,
      recorded_at TEXT NOT NULL,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS Notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_role TEXT NOT NULL DEFAULT 'all',
      severity TEXT NOT NULL CHECK(severity IN ('critical', 'warning', 'info', 'completed')),
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS AuditLogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS AppConfig (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  // Ensure only the bootstrap Administrator account exists so the Admin can log in to an empty database
  const adminExists = db.prepare("SELECT id FROM Users WHERE role = 'admin' LIMIT 1").get();
  if (!adminExists) {
    db.prepare(`
      INSERT INTO Users (username, password_hash, full_name, role, phone, shift, active)
      VALUES (?, ?, ?, 'admin', ?, 'Administration', 1)
    `).run(
      'admin@anandyatri.org',
      hashPassword('admin123'),
      'Dr. Vishwanath Kulkarni',
      '+91 831-2408110'
    );
  }

  // Normalize any connected spreadsheet ID already stored in AppConfig (never auto-attach a legacy sheet)
  const existingSheetRow = db
    .prepare("SELECT value FROM AppConfig WHERE key = 'sheets_spreadsheet_id'")
    .get() as { value: string } | undefined;

  if (existingSheetRow?.value) {
    const cleaned = normalizeSpreadsheetId(existingSheetRow.value);
    if (cleaned && cleaned !== existingSheetRow.value) {
      setConfigValue('sheets_spreadsheet_id', cleaned);
      setConfigValue(
        'sheets_spreadsheet_url',
        `https://docs.google.com/spreadsheets/d/${cleaned}/edit`
      );
    }
  }
}

function clearAllSheetsConfig() {
  db.prepare("DELETE FROM AppConfig WHERE key LIKE 'sheets_%'").run();
}

function getSheetsConfig(): {
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  spreadsheetUrl: string | null;
  lastSyncedAt: string | null;
  lastPulledAt: string | null;
  lastPushedAt: string | null;
  lastError: string | null;
} {
  const rows = db.prepare('SELECT key, value FROM AppConfig').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawId = map.get('sheets_spreadsheet_id') || null;
  const cleanId = rawId ? normalizeSpreadsheetId(rawId) : null;
  return {
    spreadsheetId: cleanId,
    spreadsheetTitle:
      map.get('sheets_spreadsheet_title') ||
      (cleanId ? 'MediCare – Anand Yatri Old Age Home Clinical Database' : null),
    spreadsheetUrl:
      map.get('sheets_spreadsheet_url') ||
      (cleanId ? `https://docs.google.com/spreadsheets/d/${cleanId}/edit` : null),
    lastSyncedAt: map.get('sheets_last_synced_at') || null,
    lastPulledAt: map.get('sheets_last_pulled_at') || null,
    lastPushedAt: map.get('sheets_last_pushed_at') || null,
    lastError: map.get('sheets_last_error') || null,
  };
}

function setConfigValue(key: string, value: string | null) {
  if (value === null) {
    db.prepare('DELETE FROM AppConfig WHERE key = ?').run(key);
  } else {
    db.prepare(`
      INSERT INTO AppConfig (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, value);
  }
}

function recalculateAllInventoryAndAlerts() {
  const refDate = getTodayDate();
  const inventories = db.prepare('SELECT * FROM Inventory').all() as Array<{
    id: number;
    medicine_code: string;
    available_quantity: number;
    min_stock_level: number;
    daily_consumption_rate: number;
    supplier_name: string;
  }>;

  const updateInv = db.prepare('UPDATE Inventory SET available_quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE medicine_code = ?');
  const checkActiveReorder = db.prepare(`
    SELECT id FROM ReorderRequests
    WHERE medicine_code = ? AND order_status NOT IN ('Received', 'Rejected')
  `);
  const insertReorder = db.prepare(`
    INSERT INTO ReorderRequests (
      medicine_code, current_stock, suggested_quantity, requested_quantity,
      supplier_name, request_date, approval_status, order_status, requested_by, notes
    ) VALUES (?, ?, ?, ?, ?, ?, 'Awaiting Approval', 'Awaiting Approval', 'System Stock Monitor', ?)
  `);

  for (const inv of inventories) {
    const batches = db.prepare('SELECT * FROM MedicineBatches WHERE medicine_code = ?').all(inv.medicine_code) as Array<{
      id: number;
      medicine_code: string;
      batch_number: string;
      quantity: number;
      expiry_date: string;
    }>;

    const summary = computeUsableInventoryStock(batches, refDate);
    updateInv.run(summary.usableQuantity, inv.medicine_code);

    // Only auto-generate low stock reorder if at least 1 batch has ever been entered or prescribed
    if (batches.length > 0) {
      const evalRes = evaluateStockAndSuggestReorder(
        summary.usableQuantity,
        inv.min_stock_level,
        inv.daily_consumption_rate
      );

      if (evalRes.isLowStock) {
        const existing = checkActiveReorder.get(inv.medicine_code);
        if (!existing) {
          insertReorder.run(
            inv.medicine_code,
            summary.usableQuantity,
            evalRes.suggestedQuantity,
            evalRes.suggestedQuantity,
            inv.supplier_name,
            refDate,
            `Auto-generated: usable stock (${summary.usableQuantity}) is at/below minimum threshold (${inv.min_stock_level}). Expired stock excluded: ${summary.expiredQuantity}.`
          );

          const med = db.prepare('SELECT name FROM Medicines WHERE medicine_code = ?').get(inv.medicine_code) as { name: string } | undefined;
          db.prepare(`
            INSERT INTO Notifications (target_role, severity, category, title, message, is_read, created_at)
            VALUES ('admin', 'warning', 'Low Stock Reorder', ?, ?, 0, ?)
          `).run(
            `Low Stock Alert · ${med?.name || inv.medicine_code}`,
            `Usable stock (${summary.usableQuantity}) reached minimum threshold (${inv.min_stock_level}). Reorder request for ${evalRes.suggestedQuantity} units generated for Admin approval.`,
            getNowTimestamp()
          );
        }
      }
    }
  }

  // Sync PrescriptionReviews from active Prescriptions
  const prescriptions = db.prepare('SELECT * FROM Prescriptions WHERE active = 1').all() as Array<{
    id: number;
    resident_code: string;
    medicine_code: string;
    review_date: string;
    end_date: string;
    doctor_name: string;
  }>;

  const upsertReview = db.prepare(`
    INSERT INTO PrescriptionReviews (prescription_id, resident_code, medicine_code, review_date, course_end_date, status, doctor_name)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(prescription_id) DO UPDATE SET
      review_date = excluded.review_date,
      course_end_date = excluded.course_end_date,
      status = excluded.status,
      doctor_name = excluded.doctor_name
  `);

  for (const p of prescriptions) {
    const rev = classifyPrescriptionReview(p.review_date, p.end_date, refDate);
    upsertReview.run(p.id, p.resident_code, p.medicine_code, p.review_date, p.end_date, rev.status, p.doctor_name);
  }
}

initDatabase();

const app = express();
app.use(express.json({ limit: '10mb' }));

function verifyRole(req: express.Request, allowedRoles: string[]): { allowed: boolean; role: string; userName: string } {
  const role = String(req.headers['x-user-role'] || req.body?.actor_role || 'admin').toLowerCase();
  const userName = String(req.headers['x-user-name'] || req.body?.actor_name || 'Dr. Vishwanath Kulkarni');
  return {
    allowed: allowedRoles.includes(role),
    role,
    userName,
  };
}

function buildAppState(selectedDate?: string) {
  recalculateAllInventoryAndAlerts();
  const refDate = getTodayDate();
  const targetDate = selectedDate || refDate;

  const users = db.prepare('SELECT id, username, full_name, role, phone, shift, resident_code, active FROM Users ORDER BY id ASC').all() as Array<{
    id: number;
    username: string;
    full_name: string;
    role: string;
    phone: string;
    shift: string;
    resident_code: string | null;
    active: number;
  }>;

  const rawResidents = db.prepare(`
    SELECT r.*, u.full_name as caretaker_name
    FROM Residents r
    LEFT JOIN Users u ON r.assigned_caretaker_id = u.id
    ORDER BY r.active DESC, r.id DESC
  `).all() as Array<{
    resident_code: string;
    qr_token: string;
    full_name: string;
    age: number;
    gender: string;
    room_number: string;
    emergency_contact: string;
    medical_info: string;
    allergies: string;
    assigned_caretaker_id: number | null;
    active: number;
  } & Record<string, unknown>>;

  const allSchedules = db.prepare('SELECT resident_code, status FROM MedicationSchedules').all() as Array<{
    resident_code: string;
    status: string;
  }>;

  const residents = rawResidents.map((r) => {
    const rScheds = allSchedules.filter((s) => s.resident_code === r.resident_code);
    const metrics = summarizeScheduleMetrics(rScheds);
    return {
      ...r,
      adherence_score: metrics.adherencePercent,
      given_count: metrics.given,
      missed_count: metrics.missed,
      refused_count: metrics.refused,
      pending_count: metrics.pending,
    };
  });

  const shifts = db.prepare('SELECT * FROM Shifts ORDER BY id DESC').all();
  const medicines = db.prepare('SELECT * FROM Medicines ORDER BY medicine_code ASC').all();

  const prescriptions = db.prepare(`
    SELECT p.*, r.full_name as resident_name, r.room_number, m.name as medicine_name, m.category as medicine_category
    FROM Prescriptions p
    JOIN Residents r ON p.resident_code = r.resident_code
    JOIN Medicines m ON p.medicine_code = m.medicine_code
    ORDER BY p.id DESC
  `).all();

  // Generate schedules for targetDate if active prescriptions exist and no schedules exist yet for targetDate
  const countForDate = (db.prepare('SELECT COUNT(*) as c FROM MedicationSchedules WHERE scheduled_date = ?').get(targetDate) as { c: number }).c;
  if (countForDate === 0) {
    const activePresc = db.prepare('SELECT * FROM Prescriptions WHERE active = 1').all() as Array<{
      id: number;
      resident_code: string;
      medicine_code: string;
      scheduled_timings: string;
    }>;
    const insertSched = db.prepare(`
      INSERT INTO MedicationSchedules (prescription_id, resident_code, medicine_code, scheduled_date, slot, scheduled_time, status)
      VALUES (?, ?, ?, ?, ?, ?, 'PENDING')
    `);
    for (const pr of activePresc) {
      const parts = pr.scheduled_timings.split(',').map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        let slot: 'Morning' | 'Afternoon' | 'Evening' | 'Night' = 'Morning';
        let timeStr = part;
        if (part.includes(':')) {
          const [maybeSlot, ...rest] = part.split(':');
          const normalized = maybeSlot.trim().toLowerCase();
          if (['morning', 'afternoon', 'evening', 'night'].includes(normalized)) {
            slot = (normalized.charAt(0).toUpperCase() + normalized.slice(1)) as 'Morning' | 'Afternoon' | 'Evening' | 'Night';
            timeStr = rest.join(':').trim();
          }
        }
        insertSched.run(pr.id, pr.resident_code, pr.medicine_code, targetDate, slot, timeStr);
      }
    }
  }

  const schedules = db.prepare(`
    SELECT s.*, r.full_name as resident_name, r.room_number, r.allergies,
           m.name as medicine_name, m.category as medicine_category,
           p.dosage, p.route, p.special_instructions, p.doctor_name
    FROM MedicationSchedules s
    JOIN Residents r ON s.resident_code = r.resident_code
    JOIN Medicines m ON s.medicine_code = m.medicine_code
    JOIN Prescriptions p ON s.prescription_id = p.id
    WHERE s.scheduled_date = ?
    ORDER BY
      CASE s.slot
        WHEN 'Morning' THEN 1
        WHEN 'Afternoon' THEN 2
        WHEN 'Evening' THEN 3
        WHEN 'Night' THEN 4
      END,
      s.scheduled_time ASC
  `).all(targetDate) as Array<{ status: string } & Record<string, unknown>>;

  const rawBatches = db.prepare(`
    SELECT b.*, m.name as medicine_name
    FROM MedicineBatches b
    JOIN Medicines m ON b.medicine_code = m.medicine_code
    ORDER BY b.expiry_date ASC
  `).all() as Array<{
    id: number;
    medicine_code: string;
    medicine_name: string;
    batch_number: string;
    quantity: number;
    manufacturing_date: string;
    expiry_date: string;
    supplier_name: string;
    storage_info: string;
    received_date: string;
  }>;

  const batches = rawBatches.map((b) => {
    const st = computeBatchStatus(b.expiry_date, refDate);
    return {
      ...b,
      batch_status: st.status,
      days_until_expiry: st.daysUntilExpiry,
    };
  });

  const rawInventory = db.prepare(`
    SELECT i.*, m.name as medicine_name, m.barcode, m.category, m.dosage_form, m.route
    FROM Inventory i
    JOIN Medicines m ON i.medicine_code = m.medicine_code
    ORDER BY i.medicine_code ASC
  `).all() as Array<{
    id: number;
    medicine_code: string;
    barcode: string;
    medicine_name: string;
    category: string;
    dosage_form: string;
    route: string;
    available_quantity: number;
    min_stock_level: number;
    daily_consumption_rate: number;
    supplier_name: string;
    supplier_contact: string;
    storage_location: string;
  }>;

  const inventory = rawInventory.map((inv) => {
    const medBatches = rawBatches.filter((b) => b.medicine_code === inv.medicine_code);
    const stockSummary = computeUsableInventoryStock(medBatches, refDate);
    const reorderEval = evaluateStockAndSuggestReorder(
      stockSummary.usableQuantity,
      inv.min_stock_level,
      inv.daily_consumption_rate
    );
    return {
      ...inv,
      available_quantity: stockSummary.usableQuantity,
      expired_quantity: stockSummary.expiredQuantity,
      expiring_soon_batches: stockSummary.expiringSoonCount,
      is_low_stock: medBatches.length > 0 && reorderEval.isLowStock,
      suggested_reorder_qty: reorderEval.suggestedQuantity,
      estimated_days_remaining: reorderEval.estimatedDaysRemaining,
      predicted_run_out_date: reorderEval.predictedRunOutDate,
    };
  });

  const reorders = db.prepare(`
    SELECT rr.*, m.name as medicine_name, m.category
    FROM ReorderRequests rr
    JOIN Medicines m ON rr.medicine_code = m.medicine_code
    ORDER BY rr.id DESC
  `).all();

  const rawReviews = db.prepare(`
    SELECT pr.*, r.full_name as resident_name, r.room_number,
           m.name as medicine_name, p.dosage, p.frequency, p.special_instructions
    FROM PrescriptionReviews pr
    JOIN Residents r ON pr.resident_code = r.resident_code
    JOIN Medicines m ON pr.medicine_code = m.medicine_code
    JOIN Prescriptions p ON pr.prescription_id = p.id
    ORDER BY pr.review_date ASC
  `).all() as Array<{
    id: number;
    prescription_id: number;
    resident_code: string;
    medicine_code: string;
    doctor_name: string;
    review_date: string;
    course_end_date: string;
    status: string;
  } & Record<string, unknown>>;

  const reviews = rawReviews.map((rv) => {
    const cls = classifyPrescriptionReview(rv.review_date, rv.course_end_date, refDate);
    return {
      ...rv,
      computed_status: cls.status,
      days_to_review: cls.daysToReview,
      days_to_end: cls.daysToEnd,
    };
  });

  const logs = db.prepare(`
    SELECT l.*, r.full_name as resident_name, r.room_number, m.name as medicine_name
    FROM MedicationLogs l
    JOIN Residents r ON l.resident_code = r.resident_code
    JOIN Medicines m ON l.medicine_code = m.medicine_code
    ORDER BY l.id DESC
    LIMIT 100
  `).all();

  const handovers = db.prepare('SELECT * FROM ShiftHandovers ORDER BY id DESC').all();
  const incidents = db.prepare('SELECT * FROM Incidents ORDER BY id DESC').all() as Array<{ status: string }>;
  const assistanceRequests = db.prepare('SELECT * FROM ResidentAssistance ORDER BY id DESC').all() as Array<{ status: string }>;
  const safetyLogs = db.prepare('SELECT * FROM SafetyLogs ORDER BY id DESC LIMIT 50').all();
  const notifications = db.prepare('SELECT * FROM Notifications ORDER BY id DESC LIMIT 60').all();
  const auditLogs = db.prepare('SELECT * FROM AuditLogs ORDER BY id DESC LIMIT 80').all();

  const schedSummary = summarizeScheduleMetrics(schedules);
  const activeResidentsCount = residents.filter((r) => r.active === 1).length;
  const caretakersCount = users.filter((u) => u.role === 'caretaker' && u.active === 1).length;
  const lowStockCount = inventory.filter((i) => i.is_low_stock).length;
  const expiringSoonCount = batches.filter((b) => b.batch_status === 'EXPIRING_SOON' || b.batch_status === 'EXPIRED').length;
  const reviewsDueCount = reviews.filter((r) => r.computed_status !== 'ACTIVE').length;
  const openAssistanceCount = assistanceRequests.filter((a) => a.status === 'Pending').length;
  const openIncidentsCount = incidents.filter((inc) => inc.status === 'Open').length;

  const sheetsCfg = getSheetsConfig();
  const isEmptyDatabase =
    residents.length === 0 &&
    caretakersCount === 0 &&
    medicines.length === 0 &&
    prescriptions.length === 0;

  return {
    referenceDate: refDate,
    selectedDate: targetDate,
    isEmptyDatabase,
    sheetsStatus: {
      connected: Boolean(sheetsCfg.spreadsheetId),
      spreadsheetId: sheetsCfg.spreadsheetId,
      spreadsheetTitle: sheetsCfg.spreadsheetTitle,
      spreadsheetUrl: sheetsCfg.spreadsheetUrl,
      lastSyncedAt: sheetsCfg.lastSyncedAt,
      lastPulledAt: sheetsCfg.lastPulledAt,
      lastPushedAt: sheetsCfg.lastPushedAt,
      lastError: sheetsCfg.lastError,
      tabsConfigured: REQUIRED_SHEET_TABS,
    },
    kpis: {
      totalResidents: activeResidentsCount,
      totalCaretakers: caretakersCount,
      scheduledToday: schedSummary.total,
      dosesGiven: schedSummary.given,
      dosesPending: schedSummary.pending,
      dosesMissedOrRefused: schedSummary.missed + schedSummary.refused,
      dosesMissed: schedSummary.missed,
      dosesRefused: schedSummary.refused,
      adherencePercent: schedSummary.adherencePercent,
      lowStockCount,
      expiringSoonCount,
      reviewsDueCount,
      openAssistanceCount,
      openIncidentsCount,
    },
    users,
    residents,
    shifts,
    medicines,
    prescriptions,
    schedules,
    inventory,
    batches,
    reorders,
    reviews,
    logs,
    handovers,
    incidents,
    assistanceRequests,
    safetyLogs,
    notifications,
    auditLogs,
  };
}

app.get('/api/state', (req, res) => {
  try {
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    res.json(buildAppState(date));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Authentication
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }
  const user = db.prepare('SELECT * FROM Users WHERE LOWER(username) = LOWER(?) AND active = 1').get(String(username).trim()) as {
    id: number;
    username: string;
    password_hash: string;
    full_name: string;
    role: 'admin' | 'caretaker' | 'resident';
    phone: string;
    shift: string;
    resident_code: string | null;
  } | undefined;

  if (!user || user.password_hash !== hashPassword(String(password))) {
    res.status(401).json({ error: 'Invalid credentials. Please check your username and password.' });
    return;
  }

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, ?, 'USER_LOGIN', 'Users', ?, ?, ?)
  `).run(user.full_name, user.role, String(user.id), `Logged in as ${user.role}`, getNowTimestamp());

  res.json({
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      phone: user.phone,
      shift: user.shift,
      resident_code: user.resident_code,
    },
  });
});

// Admin-Only: Create Caretaker / Staff Account
app.post('/api/users', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can create staff or caretaker accounts.' });
    return;
  }

  const { username, password, full_name, role, phone, shift } = req.body || {};
  if (!username || !full_name || !password) {
    res.status(400).json({ error: 'Full name, username, and password are required.' });
    return;
  }
  try {
    const targetRole = role === 'admin' ? 'admin' : 'caretaker';
    const info = db.prepare(`
      INSERT INTO Users (username, password_hash, full_name, role, phone, shift, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(
      String(username).trim(),
      hashPassword(String(password)),
      String(full_name).trim(),
      targetRole,
      String(phone || '+91 831-2408110').trim(),
      String(shift || 'Morning (06:00 AM – 02:00 PM)').trim()
    );
    db.prepare(`
      INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
      VALUES (?, 'admin', 'CREATE_USER', 'Users', ?, ?, ?)
    `).run(authCheck.userName, String(info.lastInsertRowid), `Created ${targetRole} account for ${full_name}`, getNowTimestamp());

    res.json(buildAppState());
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Admin-Only: Edit Caretaker / Staff Account
app.put('/api/users/:id', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can edit staff or caretaker accounts.' });
    return;
  }

  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const existing = db.prepare('SELECT id, username, full_name, role, phone, shift, active FROM Users WHERE id = ?').get(userId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Caretaker account not found.' });
    return;
  }

  const { username, password, full_name, phone, shift, active } = req.body || {};
  const nextName = String(full_name ?? existing.full_name).trim();
  const nextUsername = String(username ?? existing.username).trim();
  const nextPhone = String(phone ?? existing.phone ?? '').trim();
  const nextShift = String(shift ?? existing.shift ?? 'Morning (06:00 AM – 02:00 PM)').trim();
  const nextActive = typeof active === 'number' ? (active ? 1 : 0) : typeof active === 'boolean' ? (active ? 1 : 0) : existing.active;

  if (!nextName || !nextUsername) {
    res.status(400).json({ error: 'Full name and login email/username are required.' });
    return;
  }

  try {
    if (password && String(password).trim().length > 0) {
      db.prepare(`
        UPDATE Users
        SET full_name = ?, username = ?, password_hash = ?, phone = ?, shift = ?, active = ?
        WHERE id = ?
      `).run(nextName, nextUsername, hashPassword(String(password)), nextPhone, nextShift, nextActive, userId);
    } else {
      db.prepare(`
        UPDATE Users
        SET full_name = ?, username = ?, phone = ?, shift = ?, active = ?
        WHERE id = ?
      `).run(nextName, nextUsername, nextPhone, nextShift, nextActive, userId);
    }

    db.prepare(`
      INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
      VALUES (?, 'admin', 'UPDATE_USER', 'Users', ?, ?, ?)
    `).run(authCheck.userName, String(userId), `Updated ${existing.role} account for ${nextName}`, getNowTimestamp());

    res.json(buildAppState());
  } catch (err) {
    const msg = (err as Error).message || 'Failed to update caretaker account.';
    res.status(400).json({
      error: msg.toLowerCase().includes('unique')
        ? 'That username/email is already used by another account.'
        : msg,
    });
  }
});

// Admin-Only: Delete Caretaker Account
app.delete('/api/users/:id', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can delete caretaker accounts.' });
    return;
  }

  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const existing = db.prepare('SELECT id, full_name, role FROM Users WHERE id = ?').get(userId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Caretaker account not found.' });
    return;
  }
  if (existing.role !== 'caretaker') {
    res.status(400).json({ error: 'Only caretaker accounts can be deleted from this panel.' });
    return;
  }

  const tx = db.transaction(() => {
    // Unassign residents linked to this caretaker
    db.prepare('UPDATE Residents SET assigned_caretaker_id = NULL WHERE assigned_caretaker_id = ?').run(userId);

    // Clean up deleted caretaker from scheduled shifts
    const shifts = db.prepare('SELECT id, assigned_caretaker_ids, assigned_caretaker_names FROM Shifts').all() as Array<{
      id: number;
      assigned_caretaker_ids: string;
      assigned_caretaker_names: string;
    }>;
    const updateShift = db.prepare('UPDATE Shifts SET assigned_caretaker_ids = ?, assigned_caretaker_names = ? WHERE id = ?');
    for (const s of shifts) {
      const ids = String(s.assigned_caretaker_ids || '').split(',').map((x) => x.trim()).filter(Boolean);
      const names = String(s.assigned_caretaker_names || '').split(',').map((x) => x.trim()).filter(Boolean);
      const idx = ids.indexOf(String(userId));
      if (idx !== -1) {
        ids.splice(idx, 1);
        if (idx < names.length) {
          names.splice(idx, 1);
        }
        updateShift.run(ids.join(','), names.join(', '), s.id);
      }
    }

    db.prepare('DELETE FROM Users WHERE id = ?').run(userId);

    db.prepare(`
      INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
      VALUES (?, 'admin', 'DELETE_USER', 'Users', ?, ?, ?)
    `).run(authCheck.userName, String(userId), `Deleted caretaker account for ${existing.full_name}`, getNowTimestamp());
  });

  tx();
  res.json(buildAppState());
});

// Admin-Only: Resident CRUD + Unique Non-Sensitive QR Code Generation
app.post('/api/residents', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can add resident records.' });
    return;
  }

  const {
    full_name,
    age,
    gender,
    room_number,
    emergency_contact,
    family_email,
    medical_info,
    allergies,
    assigned_caretaker_id,
    geofence_consent,
  } = req.body || {};

  if (!full_name || !age || !room_number || !emergency_contact || !medical_info) {
    res.status(400).json({ error: 'Full name, age, room number, emergency contact, and medical conditions are required.' });
    return;
  }

  const count = (db.prepare('SELECT COUNT(*) as c FROM Residents').get() as { c: number }).c;
  const resident_code = `AY-RES-${101 + count}`;
  const qr_token = generateSecureQrToken();

  db.prepare(`
    INSERT INTO Residents (
      resident_code, qr_token, full_name, age, gender, room_number,
      emergency_contact, family_email, medical_info, allergies,
      assigned_caretaker_id, geofence_consent, location_status, active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    resident_code,
    qr_token,
    String(full_name).trim(),
    Number(age),
    String(gender || 'Female'),
    String(room_number).trim(),
    String(emergency_contact).trim(),
    String(family_email || '').trim(),
    String(medical_info).trim(),
    String(allergies || 'None known').trim(),
    assigned_caretaker_id ? Number(assigned_caretaker_id) : null,
    geofence_consent ? 1 : 0,
    geofence_consent ? 'INSIDE_SAFE_ZONE' : 'UNAVAILABLE'
  );

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'ADD_RESIDENT', 'Residents', ?, ?, ?)
  `).run(
    authCheck.userName,
    resident_code,
    `Added resident ${full_name} (Room ${room_number}) with secure QR token ${qr_token}`,
    getNowTimestamp()
  );

  res.json(buildAppState());
});

app.put('/api/residents/:code', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can edit resident records.' });
    return;
  }

  const { code } = req.params;
  const {
    full_name,
    age,
    gender,
    room_number,
    emergency_contact,
    family_email,
    medical_info,
    allergies,
    assigned_caretaker_id,
    geofence_consent,
  } = req.body || {};

  if (!full_name || !age || !room_number || !emergency_contact || !medical_info) {
    res.status(400).json({ error: 'All required resident fields must be provided.' });
    return;
  }

  db.prepare(`
    UPDATE Residents
    SET full_name = ?, age = ?, gender = ?, room_number = ?, emergency_contact = ?,
        family_email = ?, medical_info = ?, allergies = ?, assigned_caretaker_id = ?,
        geofence_consent = ?
    WHERE resident_code = ?
  `).run(
    String(full_name).trim(),
    Number(age),
    String(gender || 'Female'),
    String(room_number).trim(),
    String(emergency_contact).trim(),
    String(family_email || '').trim(),
    String(medical_info).trim(),
    String(allergies || 'None known').trim(),
    assigned_caretaker_id ? Number(assigned_caretaker_id) : null,
    geofence_consent ? 1 : 0,
    code
  );

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'UPDATE_RESIDENT', 'Residents', ?, ?, ?)
  `).run(authCheck.userName, code, `Updated resident profile for ${full_name}`, getNowTimestamp());

  res.json(buildAppState());
});

app.post('/api/residents/:code/regenerate-qr', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can reissue a resident QR token.' });
    return;
  }
  const { code } = req.params;
  const newToken = generateSecureQrToken();
  db.prepare('UPDATE Residents SET qr_token = ? WHERE resident_code = ?').run(newToken, code);
  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'REGENERATE_QR', 'Residents', ?, ?, ?)
  `).run(authCheck.userName, code, `Reissued new secure QR token (${newToken}) for resident ${code}`, getNowTimestamp());
  res.json(buildAppState());
});

app.patch('/api/residents/:code/toggle-active', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can deactivate or reactivate residents.' });
    return;
  }
  const { code } = req.params;
  const existing = db.prepare('SELECT full_name, active FROM Residents WHERE resident_code = ?').get(code) as {
    full_name: string;
    active: number;
  } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Resident not found.' });
    return;
  }
  const nextActive = existing.active === 1 ? 0 : 1;
  db.prepare('UPDATE Residents SET active = ? WHERE resident_code = ?').run(nextActive, code);
  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', ?, 'Residents', ?, ?, ?)
  `).run(
    authCheck.userName,
    nextActive === 1 ? 'ACTIVATE_RESIDENT' : 'DEACTIVATE_RESIDENT',
    code,
    `${nextActive === 1 ? 'Reactivated' : 'Deactivated'} resident record for ${existing.full_name}`,
    getNowTimestamp()
  );
  res.json(buildAppState());
});

// QR Token Lookup (Requires Authorized Staff Login)
app.get('/api/residents/lookup-qr/:token', (req, res) => {
  const authCheck = verifyRole(req, ['admin', 'caretaker']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Authorized caretaker or administrator login is required to resolve resident QR tokens.' });
    return;
  }
  const token = String(req.params.token || '').trim().toUpperCase();
  const resident = db.prepare(`
    SELECT r.*, u.full_name as caretaker_name
    FROM Residents r
    LEFT JOIN Users u ON r.assigned_caretaker_id = u.id
    WHERE UPPER(r.qr_token) = ? OR UPPER(r.resident_code) = ?
  `).get(token, token) as { resident_code: string; full_name: string } | undefined;

  if (!resident) {
    res.status(404).json({ error: `No resident matched QR token "${token}".` });
    return;
  }

  const dueSchedules = db.prepare(`
    SELECT s.*, m.name as medicine_name, m.category as medicine_category,
           p.dosage, p.route, p.special_instructions, p.doctor_name
    FROM MedicationSchedules s
    JOIN Medicines m ON s.medicine_code = m.medicine_code
    JOIN Prescriptions p ON s.prescription_id = p.id
    WHERE s.resident_code = ? AND s.scheduled_date = ?
    ORDER BY s.scheduled_time ASC
  `).all(resident.resident_code, getTodayDate());

  res.json({
    resident,
    schedules: dueSchedules,
  });
});

// Advanced Shift Management (Admin Only)
app.post('/api/shifts', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can create and assign shifts.' });
    return;
  }

  const {
    shift_name,
    start_time,
    end_time,
    shift_date,
    assigned_caretaker_ids,
    assigned_caretaker_names,
    assigned_resident_codes,
    notes,
  } = req.body || {};

  if (!shift_name || !start_time || !end_time || !assigned_caretaker_names) {
    res.status(400).json({ error: 'Shift type, start/end times, and assigned caretakers are required.' });
    return;
  }

  const info = db.prepare(`
    INSERT INTO Shifts (
      shift_name, start_time, end_time, shift_date,
      assigned_caretaker_ids, assigned_caretaker_names, assigned_resident_codes, status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?)
  `).run(
    shift_name,
    start_time,
    end_time,
    shift_date || getTodayDate(),
    String(assigned_caretaker_ids || ''),
    String(assigned_caretaker_names),
    String(assigned_resident_codes || 'All Assigned Residents'),
    String(notes || '')
  );

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'CREATE_SHIFT', 'Shifts', ?, ?, ?)
  `).run(
    authCheck.userName,
    `SHIFT-${info.lastInsertRowid}`,
    `Created ${shift_name} shift (${start_time}–${end_time}) assigned to ${assigned_caretaker_names}`,
    getNowTimestamp()
  );

  res.json(buildAppState());
});

// Prescriptions & Medicine Master (Admin Only)
app.post('/api/prescriptions', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can enter or update doctor prescriptions.' });
    return;
  }

  const {
    resident_code,
    medicine_code,
    new_medicine_name,
    new_medicine_category,
    new_medicine_barcode,
    dosage,
    route,
    frequency,
    scheduled_timings,
    start_date,
    end_date,
    doctor_name,
    prescription_date,
    review_date,
    special_instructions,
    quantity_required,
  } = req.body || {};

  if (!resident_code || !dosage || !route || !frequency || !scheduled_timings || !doctor_name || !review_date) {
    res.status(400).json({ error: 'Resident, dosage, route, frequency, timings, prescribing doctor, and review date are required.' });
    return;
  }

  let targetMedCode = medicine_code;
  if (!targetMedCode || targetMedCode === 'NEW') {
    if (!new_medicine_name) {
      res.status(400).json({ error: 'Please select an existing medicine or enter a new medicine name.' });
      return;
    }
    const medCount = (db.prepare('SELECT COUNT(*) as c FROM Medicines').get() as { c: number }).c;
    targetMedCode = `MED-${101 + medCount}`;
    const barcode = String(new_medicine_barcode || `8901120${1000 + medCount}`).trim();

    db.prepare(`
      INSERT INTO Medicines (medicine_code, barcode, name, category, dosage_form, route, manufacturer, storage_instructions)
      VALUES (?, ?, ?, ?, 'Tablet', ?, 'Standard Healthcare Pharma', 'Store below 25°C')
    `).run(targetMedCode, barcode, String(new_medicine_name).trim(), String(new_medicine_category || 'General Clinical').trim(), String(route));

    db.prepare(`
      INSERT INTO Inventory (medicine_code, available_quantity, min_stock_level, daily_consumption_rate, supplier_name, supplier_contact, storage_location)
      VALUES (?, 0, 25, 2, 'Belagavi Jan Aushadhi Kendra', '+91 831-2429900', 'Rack A · Shelf 1')
    `).run(targetMedCode);
  }

  const info = db.prepare(`
    INSERT INTO Prescriptions (
      resident_code, medicine_code, dosage, route, frequency, scheduled_timings,
      start_date, end_date, doctor_name, prescription_date, review_date,
      special_instructions, quantity_required, active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    resident_code,
    targetMedCode,
    String(dosage).trim(),
    String(route).trim(),
    String(frequency).trim(),
    String(scheduled_timings).trim(),
    start_date || getTodayDate(),
    end_date || '2027-01-31',
    String(doctor_name).trim(),
    prescription_date || getTodayDate(),
    review_date,
    String(special_instructions || 'Follow prescribing doctor instructions').trim(),
    Number(quantity_required) || 30
  );

  const prescId = Number(info.lastInsertRowid);
  const parts = String(scheduled_timings).split(',').map((s) => s.trim()).filter(Boolean);
  const insertSched = db.prepare(`
    INSERT INTO MedicationSchedules (prescription_id, resident_code, medicine_code, scheduled_date, slot, scheduled_time, status)
    VALUES (?, ?, ?, ?, ?, ?, 'PENDING')
  `);
  for (const part of parts) {
    let slot: 'Morning' | 'Afternoon' | 'Evening' | 'Night' = 'Morning';
    let timeStr = part;
    if (part.includes(':')) {
      const [maybeSlot, ...rest] = part.split(':');
      const normalized = maybeSlot.trim().toLowerCase();
      if (['morning', 'afternoon', 'evening', 'night'].includes(normalized)) {
        slot = (normalized.charAt(0).toUpperCase() + normalized.slice(1)) as 'Morning' | 'Afternoon' | 'Evening' | 'Night';
        timeStr = rest.join(':').trim();
      }
    }
    insertSched.run(prescId, resident_code, targetMedCode, getTodayDate(), slot, timeStr);
  }

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'ADD_PRESCRIPTION', 'Prescriptions', ?, ?, ?)
  `).run(
    authCheck.userName,
    `PRESC-${prescId}`,
    `Recorded prescription of ${targetMedCode} (${dosage}) for ${resident_code} by ${doctor_name}`,
    getNowTimestamp()
  );

  res.json(buildAppState());
});

// Dose Administration Recording (Prevents duplicate dose records & warns if already recorded)
function recordSingleDose(payload: {
  schedule_id: number;
  status: 'GIVEN' | 'MISSED' | 'REFUSED';
  caretaker_id: number;
  caretaker_name: string;
  notes?: string;
  administered_at?: string;
  client_sync_id?: string;
  allow_override?: boolean;
}) {
  const { schedule_id, status, caretaker_id, caretaker_name, notes, administered_at, client_sync_id, allow_override } = payload;

  if (!schedule_id || !['GIVEN', 'MISSED', 'REFUSED'].includes(status)) {
    throw new Error('Valid schedule ID and status (GIVEN, MISSED, or REFUSED) are required.');
  }

  if ((status === 'MISSED' || status === 'REFUSED') && (!notes || !String(notes).trim())) {
    throw new Error('A clinical reason or note is mandatory when marking a dose as MISSED or REFUSED.');
  }

  if (client_sync_id) {
    const dup = db.prepare('SELECT id FROM MedicationLogs WHERE client_sync_id = ?').get(client_sync_id);
    if (dup) {
      return { deduplicated: true };
    }
  }

  const sched = db.prepare(`
    SELECT s.*, r.full_name as resident_name, m.name as medicine_name
    FROM MedicationSchedules s
    JOIN Residents r ON s.resident_code = r.resident_code
    JOIN Medicines m ON s.medicine_code = m.medicine_code
    WHERE s.id = ?
  `).get(Number(schedule_id)) as {
    id: number;
    resident_code: string;
    resident_name: string;
    medicine_code: string;
    medicine_name: string;
    scheduled_date: string;
    scheduled_time: string;
    status: string;
    administered_at: string | null;
    caretaker_name: string | null;
  } | undefined;

  if (!sched) {
    throw new Error('Scheduled dose not found.');
  }

  if (sched.status !== 'PENDING' && !allow_override) {
    throw new Error(
      `Duplicate Dose Warning: This dose of ${sched.medicine_name} for ${sched.resident_name} was already recorded as ${sched.status} at ${sched.administered_at} by ${sched.caretaker_name}.`
    );
  }

  const timeRecorded = administered_at || getNowTimestamp();
  const cleanNotes = String(notes || (status === 'GIVEN' ? 'Administered as prescribed' : '')).trim();
  const syncId = client_sync_id || `sync-${schedule_id}-${Date.now()}`;

  db.prepare(`
    UPDATE MedicationSchedules
    SET status = ?, administered_at = ?, caretaker_id = ?, caretaker_name = ?, notes = ?
    WHERE id = ?
  `).run(status, timeRecorded, Number(caretaker_id) || 1, caretaker_name || 'Authorized Caretaker', cleanNotes, Number(schedule_id));

  db.prepare(`
    INSERT INTO MedicationLogs (
      schedule_id, resident_code, medicine_code, status, administered_at,
      caretaker_id, caretaker_name, notes, client_sync_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Number(schedule_id),
    sched.resident_code,
    sched.medicine_code,
    status,
    timeRecorded,
    Number(caretaker_id) || 1,
    caretaker_name || 'Authorized Caretaker',
    cleanNotes,
    syncId
  );

  // Deduct 1 unit from earliest non-expired batch when marked GIVEN
  if (status === 'GIVEN' && sched.status !== 'GIVEN') {
    const refDate = getTodayDate();
    const usableBatches = db.prepare(`
      SELECT * FROM MedicineBatches
      WHERE medicine_code = ? AND quantity > 0 AND expiry_date >= ?
      ORDER BY expiry_date ASC
    `).all(sched.medicine_code, refDate) as Array<{ id: number; quantity: number }>;

    if (usableBatches.length > 0) {
      db.prepare('UPDATE MedicineBatches SET quantity = quantity - 1 WHERE id = ?').run(usableBatches[0].id);
    }
  }

  if (status === 'MISSED' || status === 'REFUSED') {
    db.prepare(`
      INSERT INTO Notifications (target_role, severity, category, title, message, is_read, created_at)
      VALUES ('admin', 'critical', ?, ?, ?, 0, ?)
    `).run(
      status === 'MISSED' ? 'Missed Dose' : 'Dose Refused',
      `Dose ${status} · ${sched.resident_name}`,
      `${sched.scheduled_time} dose of ${sched.medicine_name} was marked ${status} by ${caretaker_name}. Reason: ${cleanNotes}`,
      timeRecorded
    );
  }

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'caretaker', ?, 'MedicationSchedule', ?, ?, ?)
  `).run(
    caretaker_name || 'Authorized Caretaker',
    `DOSE_${status}`,
    `SCHED-${schedule_id}`,
    `Marked ${sched.medicine_name} (${sched.scheduled_time}) as ${status} for ${sched.resident_name}. Note: ${cleanNotes}`,
    timeRecorded
  );

  return { deduplicated: false };
}

app.post('/api/doses/record', (req, res) => {
  const authCheck = verifyRole(req, ['admin', 'caretaker']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only authorized caretakers or admins can record medication doses.' });
    return;
  }
  try {
    recordSingleDose(req.body || {});
    res.json(buildAppState(req.body?.selectedDate));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/doses/sync-offline', (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items)) {
    res.status(400).json({ error: 'items array is required for offline synchronization.' });
    return;
  }
  const syncedIds: string[] = [];
  const skippedDuplicates: string[] = [];
  try {
    for (const item of items) {
      const result = recordSingleDose({ ...item, allow_override: true });
      if (result.deduplicated) {
        skippedDuplicates.push(item.client_sync_id);
      } else {
        syncedIds.push(item.client_sync_id);
      }
    }
    res.json({
      syncedIds,
      skippedDuplicates,
      state: buildAppState(),
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Inventory Manual Batch Addition & Medicine / Batch Barcode Lookup
app.get('/api/medicines/barcode/:code', (req, res) => {
  const code = String(req.params.code || '').trim();
  const refDate = getTodayDate();

  // 1. Check if scanned code matches a specific stock batch number first
  const matchedBatchRaw = db
    .prepare(
      `SELECT b.*, m.name as medicine_name
       FROM MedicineBatches b
       JOIN Medicines m ON b.medicine_code = m.medicine_code
       WHERE UPPER(b.batch_number) = UPPER(?)`
    )
    .get(code) as
    | {
        id: number;
        medicine_code: string;
        medicine_name: string;
        batch_number: string;
        quantity: number;
        manufacturing_date: string;
        expiry_date: string;
        supplier_name: string;
        storage_info: string;
        received_date: string;
      }
    | undefined;

  let med = db
    .prepare('SELECT * FROM Medicines WHERE barcode = ? OR UPPER(medicine_code) = UPPER(?)')
    .get(code, code) as { medicine_code: string; name: string } | undefined;

  if (!med && matchedBatchRaw) {
    med = db
      .prepare('SELECT * FROM Medicines WHERE medicine_code = ?')
      .get(matchedBatchRaw.medicine_code) as { medicine_code: string; name: string } | undefined;
  }

  if (!med) {
    res.status(404).json({ error: `No medicine or batch found matching barcode/code "${code}".` });
    return;
  }

  const rawBatches = db
    .prepare(
      `SELECT b.*, m.name as medicine_name
       FROM MedicineBatches b
       JOIN Medicines m ON b.medicine_code = m.medicine_code
       WHERE b.medicine_code = ?
       ORDER BY b.expiry_date ASC`
    )
    .all(med.medicine_code) as Array<{
    id: number;
    medicine_code: string;
    medicine_name: string;
    batch_number: string;
    quantity: number;
    manufacturing_date: string;
    expiry_date: string;
    supplier_name: string;
    storage_info: string;
    received_date: string;
  }>;

  const batches = rawBatches.map((b) => {
    const st = computeBatchStatus(b.expiry_date, refDate);
    return {
      ...b,
      batch_status: st.status,
      days_until_expiry: st.daysUntilExpiry,
    };
  });

  const matchedBatch = matchedBatchRaw
    ? batches.find((b) => b.id === matchedBatchRaw.id) || null
    : batches[0] || null;

  const invRaw = db
    .prepare(
      `SELECT i.*, m.name as medicine_name, m.barcode, m.category, m.dosage_form, m.route
       FROM Inventory i
       JOIN Medicines m ON i.medicine_code = m.medicine_code
       WHERE i.medicine_code = ?`
    )
    .get(med.medicine_code) as Record<string, any> | undefined;

  let inventory = null;
  if (invRaw) {
    const stockSummary = computeUsableInventoryStock(rawBatches, refDate);
    inventory = {
      ...invRaw,
      available_quantity: stockSummary.usableQuantity,
      expired_quantity: stockSummary.expiredQuantity,
      expiring_soon_batches: stockSummary.expiringSoonCount,
    };
  }

  res.json({
    medicine: med,
    matchedBatch,
    batches,
    inventory,
  });
});

app.post('/api/inventory/batches', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can add inventory stock batches.' });
    return;
  }

  const {
    medicine_code,
    medicine_name,
    category,
    barcode,
    batch_number,
    quantity,
    manufacturing_date,
    expiry_date,
    supplier_name,
    storage_info,
    min_stock_level,
  } = req.body || {};

  if (!batch_number || !quantity || Number(quantity) <= 0 || !expiry_date) {
    res.status(400).json({ error: 'Batch number, positive quantity, and expiry date are required.' });
    return;
  }

  const dup = db.prepare('SELECT id FROM MedicineBatches WHERE UPPER(batch_number) = UPPER(?)').get(String(batch_number).trim());
  if (dup) {
    res.status(400).json({ error: `Duplicate Batch Error: Batch number "${batch_number}" already exists in inventory.` });
    return;
  }

  let targetMedCode = medicine_code;
  if (!targetMedCode || targetMedCode === 'NEW') {
    if (!medicine_name) {
      res.status(400).json({ error: 'Medicine name is required when adding a new medicine to inventory.' });
      return;
    }
    const medCount = (db.prepare('SELECT COUNT(*) as c FROM Medicines').get() as { c: number }).c;
    targetMedCode = `MED-${101 + medCount}`;
    const bCode = String(barcode || `8901120${1000 + medCount}`).trim();

    db.prepare(`
      INSERT INTO Medicines (medicine_code, barcode, name, category, dosage_form, route, manufacturer, storage_instructions)
      VALUES (?, ?, ?, ?, 'Tablet', 'Oral', ?, 'Store below 25°C')
    `).run(targetMedCode, bCode, String(medicine_name).trim(), String(category || 'General Clinical').trim(), String(supplier_name || 'Standard Pharma'));

    db.prepare(`
      INSERT INTO Inventory (medicine_code, available_quantity, min_stock_level, daily_consumption_rate, supplier_name, supplier_contact, storage_location)
      VALUES (?, 0, ?, 2, ?, '+91 831-2429900', ?)
    `).run(
      targetMedCode,
      Number(min_stock_level) || 25,
      String(supplier_name || 'Belagavi Jan Aushadhi Kendra').trim(),
      String(storage_info || 'Rack A · Shelf 1').trim()
    );
  }

  db.prepare(`
    INSERT INTO MedicineBatches (
      medicine_code, batch_number, quantity, manufacturing_date, expiry_date, supplier_name, storage_info, received_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    targetMedCode,
    String(batch_number).trim(),
    Number(quantity),
    manufacturing_date || '2026-06-01',
    expiry_date,
    String(supplier_name || 'Belagavi Jan Aushadhi Kendra').trim(),
    String(storage_info || 'Rack A · Shelf 1').trim(),
    getTodayDate()
  );

  if (min_stock_level !== undefined && Number(min_stock_level) > 0) {
    db.prepare('UPDATE Inventory SET min_stock_level = ? WHERE medicine_code = ?').run(Number(min_stock_level), targetMedCode);
  }

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'ADD_STOCK_BATCH', 'MedicineBatches', ?, ?, ?)
  `).run(
    authCheck.userName,
    String(batch_number).trim(),
    `Added ${quantity} units of ${targetMedCode} (Batch ${batch_number}, Expiry ${expiry_date})`,
    getNowTimestamp()
  );

  res.json(buildAppState());
});

// Stock Batch CSV Import Preview & Confirmation
app.post('/api/inventory/csv-preview', (req, res) => {
  const { rows } = req.body || {};
  if (!Array.isArray(rows)) {
    res.status(400).json({ error: 'rows array is required for CSV validation preview.' });
    return;
  }

  const existingBatches = db.prepare('SELECT batch_number FROM MedicineBatches').all() as Array<{ batch_number: string }>;
  const existingSet = new Set(existingBatches.map((b) => b.batch_number.toUpperCase()));

  const validation = validateCsvBatchImport(rows as CsvBatchRowInput[], existingSet, getTodayDate());
  res.json(validation);
});

app.post('/api/inventory/csv-confirm', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can confirm CSV stock batch imports.' });
    return;
  }

  const { rows } = req.body || {};
  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400).json({ error: 'No rows provided for CSV batch import.' });
    return;
  }

  const existingBatches = db.prepare('SELECT batch_number FROM MedicineBatches').all() as Array<{ batch_number: string }>;
  const existingSet = new Set(existingBatches.map((b) => b.batch_number.toUpperCase()));
  const validation = validateCsvBatchImport(rows as CsvBatchRowInput[], existingSet, getTodayDate());

  let importedCount = 0;
  for (const row of validation.results) {
    if (row.status !== 'VALID') continue;

    // Find or create medicine by name or code
    let med = db.prepare('SELECT medicine_code FROM Medicines WHERE UPPER(medicine_code) = UPPER(?) OR LOWER(name) = LOWER(?)').get(
      row.medicine_code,
      row.medicine_name
    ) as { medicine_code: string } | undefined;

    if (!med) {
      const medCount = (db.prepare('SELECT COUNT(*) as c FROM Medicines').get() as { c: number }).c;
      const newCode = `MED-${101 + medCount}`;
      db.prepare(`
        INSERT INTO Medicines (medicine_code, barcode, name, category, dosage_form, route, manufacturer, storage_instructions)
        VALUES (?, ?, ?, 'Clinical Import', 'Tablet', 'Oral', ?, 'Store below 25°C')
      `).run(newCode, `8901120${1000 + medCount}`, row.medicine_name, row.supplier_name);

      db.prepare(`
        INSERT INTO Inventory (medicine_code, available_quantity, min_stock_level, daily_consumption_rate, supplier_name, supplier_contact, storage_location)
        VALUES (?, 0, 25, 2, ?, '+91 831-2429900', 'Rack A · CSV Import')
      `).run(newCode, row.supplier_name);

      med = { medicine_code: newCode };
    }

    db.prepare(`
      INSERT INTO MedicineBatches (
        medicine_code, batch_number, quantity, manufacturing_date, expiry_date, supplier_name, storage_info, received_date
      ) VALUES (?, ?, ?, ?, ?, ?, 'CSV Batch Import', ?)
    `).run(
      med.medicine_code,
      row.batch_number,
      row.quantity,
      row.manufacturing_date,
      row.expiry_date,
      row.supplier_name,
      getTodayDate()
    );
    importedCount++;
  }

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'CSV_STOCK_IMPORT', 'MedicineBatches', ?, ?, ?)
  `).run(
    authCheck.userName,
    `CSV-${Date.now()}`,
    `Imported ${importedCount} valid stock batch(es) via CSV (${validation.summary.duplicate} duplicates, ${validation.summary.invalid} invalid skipped).`,
    getNowTimestamp()
  );

  res.json({
    importSummary: {
      total: validation.summary.total,
      imported: importedCount,
      duplicate: validation.summary.duplicate,
      invalid: validation.summary.invalid,
      failed: validation.summary.duplicate + validation.summary.invalid,
    },
    state: buildAppState(),
  });
});

// Reorder Requests & Admin Approval Workflow
app.post('/api/reorders', (req, res) => {
  const { medicine_code, requested_quantity, notes, requested_by } = req.body || {};
  if (!medicine_code || !requested_quantity || Number(requested_quantity) <= 0) {
    res.status(400).json({ error: 'Medicine and valid requested quantity are required.' });
    return;
  }

  const inv = db.prepare('SELECT * FROM Inventory WHERE medicine_code = ?').get(medicine_code) as {
    available_quantity: number;
    min_stock_level: number;
    daily_consumption_rate: number;
    supplier_name: string;
  } | undefined;

  if (!inv) {
    res.status(404).json({ error: 'Medicine inventory record not found.' });
    return;
  }

  const evalRes = evaluateStockAndSuggestReorder(inv.available_quantity, inv.min_stock_level, inv.daily_consumption_rate);

  const info = db.prepare(`
    INSERT INTO ReorderRequests (
      medicine_code, current_stock, suggested_quantity, requested_quantity,
      supplier_name, request_date, approval_status, order_status, requested_by, notes
    ) VALUES (?, ?, ?, ?, ?, ?, 'Awaiting Approval', 'Awaiting Approval', ?, ?)
  `).run(
    medicine_code,
    inv.available_quantity,
    evalRes.suggestedQuantity,
    Number(requested_quantity),
    inv.supplier_name,
    getTodayDate(),
    requested_by || 'Caretaker Staff',
    String(notes || 'Stock replenishment request').trim()
  );

  db.prepare(`
    INSERT INTO Notifications (target_role, severity, category, title, message, is_read, created_at)
    VALUES ('admin', 'warning', 'Reorder Request', ?, ?, 0, ?)
  `).run(
    `Stock Replenishment Requested · ${medicine_code}`,
    `${requested_by || 'Caretaker'} requested ${requested_quantity} units of ${medicine_code}.`,
    getNowTimestamp()
  );

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'caretaker', 'CREATE_REORDER_REQUEST', 'ReorderRequests', ?, ?, ?)
  `).run(
    requested_by || 'Caretaker Staff',
    `REQ-${info.lastInsertRowid}`,
    `Submitted reorder request for ${requested_quantity} units of ${medicine_code}`,
    getNowTimestamp()
  );

  res.json(buildAppState());
});

app.patch('/api/reorders/:id', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can approve, reject, or receive medicine orders.' });
    return;
  }

  const { id } = req.params;
  const { action, requested_quantity, received_quantity, batch_number, expiry_date, notes } = req.body || {};

  const reqRow = db.prepare('SELECT * FROM ReorderRequests WHERE id = ?').get(Number(id)) as {
    id: number;
    medicine_code: string;
    requested_quantity: number;
    supplier_name: string;
    approval_status: string;
    order_status: string;
  } | undefined;

  if (!reqRow) {
    res.status(404).json({ error: 'Reorder request not found.' });
    return;
  }

  const finalRequestedQty = requested_quantity ? Number(requested_quantity) : reqRow.requested_quantity;

  if (action === 'APPROVE') {
    db.prepare(`
      UPDATE ReorderRequests
      SET approval_status = 'Approved', order_status = 'Approved', requested_quantity = ?, approved_by = ?, notes = COALESCE(?, notes)
      WHERE id = ?
    `).run(finalRequestedQty, authCheck.userName, notes || null, Number(id));
  } else if (action === 'REJECT') {
    db.prepare(`
      UPDATE ReorderRequests
      SET approval_status = 'Rejected', order_status = 'Rejected', approved_by = ?, notes = COALESCE(?, notes)
      WHERE id = ?
    `).run(authCheck.userName, notes || 'Rejected by Administrator', Number(id));
  } else if (action === 'MARK_ORDERED') {
    if (reqRow.approval_status !== 'Approved') {
      res.status(400).json({ error: 'Reorder request must be Approved before marking as Ordered.' });
      return;
    }
    db.prepare(`
      UPDATE ReorderRequests SET order_status = 'Ordered', notes = COALESCE(?, notes) WHERE id = ?
    `).run(notes || 'Order dispatched to supplier', Number(id));
  } else if (action === 'RECEIVE_DELIVERY') {
    const recQty = Number(received_quantity) || reqRow.requested_quantity;
    const newBatchNo = String(batch_number || `REC-${id}-${Date.now().toString().slice(-4)}`).trim();
    const newExpiry = expiry_date || '2027-11-30';

    db.prepare(`
      UPDATE ReorderRequests SET order_status = 'Received', received_quantity = ?, received_date = ? WHERE id = ?
    `).run(recQty, getTodayDate(), Number(id));

    db.prepare(`
      INSERT INTO MedicineBatches (
        medicine_code, batch_number, quantity, manufacturing_date, expiry_date, supplier_name, storage_info, received_date
      ) VALUES (?, ?, ?, ?, ?, ?, 'Replenished via Approved Reorder', ?)
    `).run(reqRow.medicine_code, newBatchNo, recQty, getTodayDate(), newExpiry, reqRow.supplier_name, getTodayDate());
  } else {
    res.status(400).json({ error: 'Invalid reorder action.' });
    return;
  }

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', ?, 'ReorderRequests', ?, ?, ?)
  `).run(
    authCheck.userName,
    `REORDER_${action}`,
    `REQ-${id}`,
    `Performed ${action} on reorder request #${id} for ${reqRow.medicine_code}`,
    getNowTimestamp()
  );

  res.json(buildAppState());
});

// Prescription Review Doctor Consultation Update (Admin Only)
app.patch('/api/reviews/:id', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can record doctor prescription review decisions.' });
    return;
  }

  const { id } = req.params;
  const { next_review_date, next_end_date, doctor_decision_notes, dosage_update, discontinue } = req.body || {};

  if (!doctor_decision_notes || !String(doctor_decision_notes).trim()) {
    res.status(400).json({ error: 'Please record the prescribing doctor’s consultation instructions.' });
    return;
  }

  const rev = db.prepare('SELECT * FROM PrescriptionReviews WHERE id = ?').get(Number(id)) as {
    id: number;
    prescription_id: number;
    resident_code: string;
    medicine_code: string;
    doctor_name: string;
  } | undefined;

  if (!rev) {
    res.status(404).json({ error: 'Prescription review record not found.' });
    return;
  }

  const updatedReviewDate = next_review_date || '2026-12-28';
  const updatedEndDate = next_end_date || '2027-01-31';

  if (discontinue) {
    db.prepare('UPDATE Prescriptions SET active = 0 WHERE id = ?').run(rev.prescription_id);
  } else {
    db.prepare(`
      UPDATE Prescriptions
      SET review_date = ?, end_date = ?, dosage = COALESCE(?, dosage)
      WHERE id = ?
    `).run(updatedReviewDate, updatedEndDate, dosage_update ? String(dosage_update).trim() : null, rev.prescription_id);
  }

  db.prepare(`
    UPDATE PrescriptionReviews
    SET review_date = ?, course_end_date = ?, doctor_decision_notes = ?, last_reviewed_at = ?
    WHERE id = ?
  `).run(updatedReviewDate, updatedEndDate, String(doctor_decision_notes).trim(), getNowTimestamp(), Number(id));

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'RECORD_DOCTOR_REVIEW', 'PrescriptionReviews', ?, ?, ?)
  `).run(
    authCheck.userName,
    `REV-${id}`,
    `Recorded doctor review decision from ${rev.doctor_name}: ${doctor_decision_notes}`,
    getNowTimestamp()
  );

  res.json(buildAppState());
});

// Shift Handovers
app.post('/api/handovers', (req, res) => {
  const { caretaker_id, caretaker_name, shift_name, resident_observations, stock_issues, followup_instructions } = req.body || {};
  if (!resident_observations || !followup_instructions) {
    res.status(400).json({ error: 'Resident observations and follow-up instructions are required.' });
    return;
  }

  const state = buildAppState();
  const nowStr = getNowTimestamp();

  const info = db.prepare(`
    INSERT INTO ShiftHandovers (
      caretaker_id, caretaker_name, shift_name, handover_time,
      given_count, pending_count, missed_count,
      resident_observations, stock_issues, followup_instructions, acknowledged_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `).run(
    Number(caretaker_id) || 1,
    caretaker_name || 'Caretaker Staff',
    shift_name || 'Morning Shift',
    nowStr,
    state.kpis.dosesGiven,
    state.kpis.dosesPending,
    state.kpis.dosesMissedOrRefused,
    String(resident_observations).trim(),
    String(stock_issues || 'None reported').trim(),
    String(followup_instructions).trim()
  );

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'caretaker', 'SUBMIT_SHIFT_HANDOVER', 'ShiftHandovers', ?, ?, ?)
  `).run(caretaker_name || 'Caretaker Staff', `HO-${info.lastInsertRowid}`, `Submitted ${shift_name} handover report.`, nowStr);

  res.json(buildAppState());
});

app.patch('/api/handovers/:id/acknowledge', (req, res) => {
  const { id } = req.params;
  const { acknowledged_by } = req.body || {};
  db.prepare('UPDATE ShiftHandovers SET acknowledged_by = ? WHERE id = ?').run(
    acknowledged_by || 'Incoming Caretaker',
    Number(id)
  );
  res.json(buildAppState());
});

// Resident SOS & Assistance Requests
app.post('/api/assistance', (req, res) => {
  const { resident_code, resident_name, room_number, request_type, message } = req.body || {};
  if (!resident_code || !request_type) {
    res.status(400).json({ error: 'Resident identifier and request type are required.' });
    return;
  }

  const nowStr = getNowTimestamp();
  const isSos = request_type === 'SOS_EMERGENCY';

  const info = db.prepare(`
    INSERT INTO ResidentAssistance (
      resident_code, resident_name, room_number, request_type, message, status, created_at
    ) VALUES (?, ?, ?, ?, ?, 'Pending', ?)
  `).run(
    resident_code,
    resident_name || resident_code,
    room_number || 'Assigned Room',
    request_type,
    message || (isSos ? 'URGENT SOS Emergency Assistance Triggered by Resident!' : 'Resident requested caretaker assistance.'),
    nowStr
  );

  if (isSos) {
    db.prepare(`
      INSERT INTO SafetyLogs (resident_code, resident_name, event_type, recorded_at, notes)
      VALUES (?, ?, 'SOS_TRIGGERED', ?, ?)
    `).run(resident_code, resident_name || resident_code, nowStr, message || 'Emergency SOS button activated');
  }

  db.prepare(`
    INSERT INTO Notifications (target_role, severity, category, title, message, is_read, created_at)
    VALUES ('all', ?, ?, ?, ?, 0, ?)
  `).run(
    isSos ? 'critical' : 'warning',
    isSos ? 'SOS Emergency' : 'Resident Help Request',
    `${isSos ? 'SOS EMERGENCY' : 'Assistance Requested'} · ${resident_name} (Room ${room_number})`,
    message || 'Immediate caretaker response requested.',
    nowStr
  );

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'resident', ?, 'ResidentAssistance', ?, ?, ?)
  `).run(resident_name || resident_code, request_type, `ASSIST-${info.lastInsertRowid}`, message || request_type, nowStr);

  res.json(buildAppState());
});

app.patch('/api/assistance/:id/respond', (req, res) => {
  const { id } = req.params;
  const { responded_by } = req.body || {};
  const nowStr = getNowTimestamp();
  db.prepare(`
    UPDATE ResidentAssistance
    SET status = 'Responded', responded_by = ?, responded_at = ?
    WHERE id = ?
  `).run(responded_by || 'Caretaker Staff', nowStr, Number(id));

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'caretaker', 'RESPOND_ASSISTANCE', 'ResidentAssistance', ?, ?, ?)
  `).run(responded_by || 'Caretaker Staff', `ASSIST-${id}`, `Responded to resident assistance alert #${id}`, nowStr);

  res.json(buildAppState());
});

// Caretaker & Admin Incident Reporting
app.post('/api/incidents', (req, res) => {
  const { resident_code, resident_name, incident_type, severity, description, reported_by } = req.body || {};
  if (!resident_code || !incident_type || !description) {
    res.status(400).json({ error: 'Resident, incident type, and clinical description are required.' });
    return;
  }

  const nowStr = getNowTimestamp();
  const info = db.prepare(`
    INSERT INTO Incidents (
      resident_code, resident_name, incident_type, severity, description, reported_by, created_at, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Open')
  `).run(
    resident_code,
    resident_name || resident_code,
    incident_type,
    severity || 'warning',
    String(description).trim(),
    reported_by || 'Caretaker Staff',
    nowStr
  );

  db.prepare(`
    INSERT INTO Notifications (target_role, severity, category, title, message, is_read, created_at)
    VALUES ('admin', ?, 'Incident Report', ?, ?, 0, ?)
  `).run(
    severity === 'critical' ? 'critical' : 'warning',
    `Incident Logged · ${incident_type} (${resident_name})`,
    `${description} (Reported by ${reported_by || 'Staff'})`,
    nowStr
  );

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'caretaker', 'LOG_INCIDENT', 'Incidents', ?, ?, ?)
  `).run(reported_by || 'Caretaker Staff', `INC-${info.lastInsertRowid}`, `Logged ${incident_type} for ${resident_name}`, nowStr);

  res.json(buildAppState());
});

// Opt-In Location Safety & Geofencing
app.patch('/api/safety/geofence-config', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can configure geofence safe areas.' });
    return;
  }
  const { resident_code, geofence_consent, safe_lat, safe_lng, safe_radius_m } = req.body || {};
  db.prepare(`
    UPDATE Residents
    SET geofence_consent = ?, safe_lat = ?, safe_lng = ?, safe_radius_m = ?
    WHERE resident_code = ?
  `).run(
    geofence_consent ? 1 : 0,
    Number(safe_lat) || 15.8497,
    Number(safe_lng) || 74.4977,
    Number(safe_radius_m) || 150,
    resident_code
  );
  res.json(buildAppState());
});

app.post('/api/safety/location-update', (req, res) => {
  const { resident_code, latitude, longitude, is_manual_check, actor_name } = req.body || {};
  const resident = db.prepare('SELECT * FROM Residents WHERE resident_code = ?').get(resident_code) as {
    resident_code: string;
    full_name: string;
    geofence_consent: number;
    safe_lat: number;
    safe_lng: number;
    safe_radius_m: number;
    location_status: string;
  } | undefined;

  if (!resident) {
    res.status(404).json({ error: 'Resident not found.' });
    return;
  }

  if (!resident.geofence_consent && !is_manual_check) {
    res.status(400).json({ error: 'Opt-in location consent is not enabled for this resident.' });
    return;
  }

  const lat = Number(latitude);
  const lng = Number(longitude);
  const dist = calculateGeofenceDistanceMeters(resident.safe_lat, resident.safe_lng, lat, lng);
  const isOutside = dist > resident.safe_radius_m;
  const nextStatus = isOutside ? 'OUTSIDE_GEOFENCE' : 'INSIDE_SAFE_ZONE';
  const nowStr = getNowTimestamp();

  db.prepare(`
    UPDATE Residents
    SET last_lat = ?, last_lng = ?, last_location_at = ?, location_status = ?
    WHERE resident_code = ?
  `).run(lat, lng, nowStr, nextStatus, resident_code);

  const eventType = is_manual_check
    ? 'MANUAL_SAFETY_CHECK'
    : isOutside
    ? 'GEOFENCE_EXIT'
    : 'GEOFENCE_RETURN';

  db.prepare(`
    INSERT INTO SafetyLogs (resident_code, resident_name, event_type, latitude, longitude, distance_meters, recorded_at, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    resident_code,
    resident.full_name,
    eventType,
    lat,
    lng,
    dist,
    nowStr,
    isOutside
      ? `Alert: Device moved ${dist}m from center (exceeds ${resident.safe_radius_m}m safe boundary).`
      : `Confirmed within safe zone (${dist}m from center, limit ${resident.safe_radius_m}m).`
  );

  if (isOutside) {
    db.prepare(`
      INSERT INTO Notifications (target_role, severity, category, title, message, is_read, created_at)
      VALUES ('all', 'critical', 'Geofence Exit Alert', ?, ?, 0, ?)
    `).run(
      `Geofence Boundary Exit · ${resident.full_name}`,
      `${resident.full_name} (${resident_code}) recorded ${dist}m from safe zone center (${lat.toFixed(4)}, ${lng.toFixed(4)}) at ${nowStr}.`,
      nowStr
    );
  }

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', ?, 'SafetyLogs', ?, ?, ?)
  `).run(actor_name || resident.full_name, eventType, resident_code, `Distance ${dist}m (${nextStatus})`, nowStr);

  res.json(buildAppState());
});

// Notifications mark read
app.patch('/api/notifications/:id/read', (req, res) => {
  db.prepare('UPDATE Notifications SET is_read = 1 WHERE id = ?').run(Number(req.params.id));
  res.json(buildAppState());
});

app.post('/api/notifications/read-all', (_req, res) => {
  db.prepare('UPDATE Notifications SET is_read = 1').run();
  res.json(buildAppState());
});

// Google Sheets 15-Tab Backend Integration
function formatGoogleSheetsApiError(status: number, errBody: any, action: string): string {
  const rawMsg = String(errBody?.error?.message || '').trim();
  const lower = rawMsg.toLowerCase();

  if (status === 401 || lower.includes('invalid authentication') || lower.includes('unauthenticated') || lower.includes('token expired')) {
    return 'Google OAuth session expired (401). Please sign in with Google again.';
  }

  if (status === 403 && (lower.includes('insufficient') || lower.includes('scope'))) {
    return 'Missing Google Sheets edit permission (Request had insufficient authentication scopes). Click Sign Out, then Sign in with Google again and make sure to check the box for "See, edit, create, and delete all your Google Sheets spreadsheets".';
  }

  if (status === 403 && (lower.includes('has not been used in project') || lower.includes('disabled'))) {
    return rawMsg || 'Google Sheets API is disabled for this Google Cloud project (403).';
  }

  if (status === 403) {
    return `Access denied (403): This Google account does not have Editor permission on the spreadsheet. Share the sheet with your Google email as Editor, or click "Create & Sync 15-Tab Spreadsheet".${rawMsg ? ` (${rawMsg})` : ''}`;
  }

  return rawMsg || `${action} (${status})`;
}

function classifySheetsHttpStatus(msg: string): { status: number; code?: string } {
  const lower = msg.toLowerCase();
  if (lower.includes('expired') || lower.includes('invalid authentication') || lower.includes('unauthenticated')) {
    return { status: 401, code: 'AUTH_EXPIRED' };
  }
  if (lower.includes('insufficient authentication scopes') || lower.includes('missing google sheets edit permission')) {
    return { status: 403, code: 'INSUFFICIENT_SCOPE' };
  }
  return { status: 500 };
}

async function ensureRequiredTabsExist(accessToken: string, cleanSpreadsheetId: string) {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanSpreadsheetId)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!metaRes.ok) {
    const errBody = await metaRes.json().catch(() => ({}));
    throw new Error(formatGoogleSheetsApiError(metaRes.status, errBody, 'Cannot access Google Spreadsheet'));
  }

  const meta = await metaRes.json();
  const existingTabs = new Set(
    ((meta.sheets || []) as Array<{ properties?: { title?: string } }>).map(
      (s) => s.properties?.title || ''
    )
  );

  const missingTabs = REQUIRED_SHEET_TABS.filter((t) => !existingTabs.has(t));
  if (missingTabs.length > 0) {
    const addRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanSpreadsheetId)}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
        }),
      }
    );
    if (!addRes.ok) {
      const errBody = await addRes.json().catch(() => ({}));
      throw new Error(formatGoogleSheetsApiError(addRes.status, errBody, 'Failed to create missing sheets tabs'));
    }
  }

  setConfigValue('sheets_spreadsheet_id', cleanSpreadsheetId);
  setConfigValue(
    'sheets_spreadsheet_title',
    meta.properties?.title || 'MediCare – Anand Yatri Old Age Home Clinical Database'
  );
  setConfigValue(
    'sheets_spreadsheet_url',
    meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${cleanSpreadsheetId}/edit`
  );
}

async function pushAllTablesToGoogleSheet(accessToken: string, rawSpreadsheetId: string) {
  const spreadsheetId = normalizeSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) {
    throw new Error('Invalid Google Spreadsheet ID.');
  }

  await ensureRequiredTabsExist(accessToken, spreadsheetId);

  const state = buildAppState();
  const caretakers = state.users.filter((u) => u.role === 'caretaker');

  const tabDataMap: Record<string, string[][]> = {
    Users: [
      ['ID', 'Username', 'Full Name', 'Role', 'Phone', 'Shift', 'Active'],
      ...state.users.map((u) => [String(u.id), u.username, u.full_name, u.role, u.phone || '', u.shift || '', String(u.active)]),
    ],
    Residents: [
      ['Resident Code', 'QR Token', 'Full Name', 'Age', 'Gender', 'Room', 'Emergency Contact', 'Medical Info', 'Allergies', 'Caretaker ID', 'Active'],
      ...state.residents.map((r) => [
        String(r.resident_code),
        String(r.qr_token),
        String(r.full_name),
        String(r.age),
        String(r.gender),
        String(r.room_number),
        String(r.emergency_contact),
        String(r.medical_info),
        String(r.allergies),
        String(r.assigned_caretaker_id || ''),
        String(r.active),
      ]),
    ],
    Caretakers: [
      ['ID', 'Username', 'Full Name', 'Phone', 'Shift', 'Active'],
      ...caretakers.map((c) => [String(c.id), c.username, c.full_name, c.phone || '', c.shift || '', String(c.active)]),
    ],
    Shifts: [
      ['ID', 'Shift Name', 'Start Time', 'End Time', 'Date', 'Caretakers', 'Residents', 'Status'],
      ...(state.shifts as Array<Record<string, unknown>>).map((s) => [
        String(s.id),
        String(s.shift_name),
        String(s.start_time),
        String(s.end_time),
        String(s.shift_date),
        String(s.assigned_caretaker_names),
        String(s.assigned_resident_codes),
        String(s.status),
      ]),
    ],
    Medicines: [
      ['Medicine Code', 'Barcode', 'Name', 'Category', 'Dosage Form', 'Route', 'Manufacturer'],
      ...(state.medicines as Array<Record<string, unknown>>).map((m) => [
        String(m.medicine_code),
        String(m.barcode || ''),
        String(m.name),
        String(m.category),
        String(m.dosage_form),
        String(m.route),
        String(m.manufacturer || ''),
      ]),
    ],
    Prescriptions: [
      ['ID', 'Resident Code', 'Medicine Code', 'Dosage', 'Route', 'Frequency', 'Timings', 'Start Date', 'End Date', 'Doctor Name', 'Review Date'],
      ...(state.prescriptions as Array<Record<string, unknown>>).map((p) => [
        String(p.id),
        String(p.resident_code),
        String(p.medicine_code),
        String(p.dosage),
        String(p.route),
        String(p.frequency),
        String(p.scheduled_timings),
        String(p.start_date),
        String(p.end_date),
        String(p.doctor_name),
        String(p.review_date),
      ]),
    ],
    'Medication Schedules': [
      ['ID', 'Prescription ID', 'Resident Code', 'Medicine Code', 'Date', 'Slot', 'Time', 'Status', 'Administered At', 'Caretaker'],
      ...state.schedules.map((s) => [
        String(s.id),
        String(s.prescription_id),
        String(s.resident_code),
        String(s.medicine_code),
        String(s.scheduled_date),
        String(s.slot),
        String(s.scheduled_time),
        String(s.status),
        String(s.administered_at || ''),
        String(s.caretaker_name || ''),
      ]),
    ],
    'Medication Logs': [
      ['ID', 'Schedule ID', 'Resident Code', 'Medicine Code', 'Status', 'Administered At', 'Caretaker', 'Notes', 'Sync ID'],
      ...(state.logs as Array<Record<string, unknown>>).map((l) => [
        String(l.id),
        String(l.schedule_id),
        String(l.resident_code),
        String(l.medicine_code),
        String(l.status),
        String(l.administered_at),
        String(l.caretaker_name),
        String(l.notes || ''),
        String(l.client_sync_id || ''),
      ]),
    ],
    Inventory: [
      ['Medicine Code', 'Medicine Name', 'Usable Stock', 'Min Threshold', 'Expired Excluded', 'Supplier', 'Storage Location'],
      ...state.inventory.map((i) => [
        String(i.medicine_code),
        String(i.medicine_name),
        String(i.available_quantity),
        String(i.min_stock_level),
        String(i.expired_quantity),
        String(i.supplier_name),
        String(i.storage_location),
      ]),
    ],
    'Stock Batches': [
      ['Batch Number', 'Medicine Code', 'Quantity', 'Mfg Date', 'Expiry Date', 'Status', 'Supplier'],
      ...state.batches.map((b) => [
        String(b.batch_number),
        String(b.medicine_code),
        String(b.quantity),
        String(b.manufacturing_date),
        String(b.expiry_date),
        String(b.batch_status),
        String(b.supplier_name),
      ]),
    ],
    'Reorder Requests': [
      ['ID', 'Medicine Code', 'Current Stock', 'Suggested Qty', 'Requested Qty', 'Supplier', 'Approval Status', 'Order Status'],
      ...(state.reorders as Array<Record<string, unknown>>).map((r) => [
        String(r.id),
        String(r.medicine_code),
        String(r.current_stock),
        String(r.suggested_quantity),
        String(r.requested_quantity),
        String(r.supplier_name),
        String(r.approval_status),
        String(r.order_status),
      ]),
    ],
    'Prescription Reviews': [
      ['ID', 'Prescription ID', 'Resident Code', 'Medicine Code', 'Review Date', 'Course End Date', 'Status', 'Doctor Name'],
      ...state.reviews.map((rv) => [
        String(rv.id),
        String(rv.prescription_id),
        String(rv.resident_code),
        String(rv.medicine_code),
        String(rv.review_date),
        String(rv.course_end_date),
        String(rv.computed_status),
        String(rv.doctor_name),
      ]),
    ],
    'Shift Handovers': [
      ['ID', 'Caretaker', 'Shift', 'Time', 'Given', 'Pending', 'Missed', 'Observations', 'Follow-Up', 'Acknowledged By'],
      ...(state.handovers as Array<Record<string, unknown>>).map((h) => [
        String(h.id),
        String(h.caretaker_name),
        String(h.shift_name),
        String(h.handover_time),
        String(h.given_count),
        String(h.pending_count),
        String(h.missed_count),
        String(h.resident_observations),
        String(h.followup_instructions),
        String(h.acknowledged_by || ''),
      ]),
    ],
    Notifications: [
      ['ID', 'Target Role', 'Severity', 'Category', 'Title', 'Message', 'Created At'],
      ...(state.notifications as Array<Record<string, unknown>>).map((n) => [
        String(n.id),
        String(n.target_role),
        String(n.severity),
        String(n.category),
        String(n.title),
        String(n.message),
        String(n.created_at),
      ]),
    ],
    'Audit Logs': [
      ['ID', 'User', 'Role', 'Action', 'Entity Type', 'Entity ID', 'Details', 'Timestamp'],
      ...(state.auditLogs as Array<Record<string, unknown>>).map((a) => [
        String(a.id),
        String(a.user_name),
        String(a.user_role),
        String(a.action),
        String(a.entity_type),
        String(a.entity_id),
        String(a.details),
        String(a.timestamp),
      ]),
    ],
  };

  // Clear existing ranges first so stale rows do not remain after updates
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ranges: Object.keys(tabDataMap).map((tabName) => `'${tabName}'!A1:Z500`),
      }),
    }
  );

  if (!clearRes.ok && (clearRes.status === 401 || clearRes.status === 403)) {
    const errJson = await clearRes.json().catch(() => ({}));
    throw new Error(formatGoogleSheetsApiError(clearRes.status, errJson, 'Failed to clear Google Sheets rows'));
  }

  const dataPayload = Object.entries(tabDataMap).map(([tabName, values]) => ({
    range: `'${tabName}'!A1`,
    majorDimension: 'ROWS',
    values,
  }));

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: dataPayload,
      }),
    }
  );

  if (!batchRes.ok) {
    const errJson = await batchRes.json().catch(() => ({}));
    throw new Error(formatGoogleSheetsApiError(batchRes.status, errJson, 'Google Sheets API error'));
  }

  const syncedTime = getRealSyncTimestamp();
  setConfigValue('sheets_last_synced_at', syncedTime);
  setConfigValue('sheets_last_pushed_at', syncedTime);
  setConfigValue('sheets_last_error', null);

  return {
    residentsPushed: state.residents.length,
    caretakersPushed: caretakers.length,
    medicinesPushed: state.medicines.length,
    prescriptionsPushed: state.prescriptions.length,
    schedulesPushed: state.schedules.length,
    batchesPushed: state.batches.length,
    tabsUpdated: Object.keys(tabDataMap).length,
  };
}

async function fetchTabRowsFromSheet(
  spreadsheetId: string,
  tabName: string,
  accessToken?: string | null
): Promise<string[][]> {
  if (accessToken) {
    try {
      const apiRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}/values/${encodeURIComponent(`'${tabName}'!A1:Z500`)}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (apiRes.ok) {
        const json = (await apiRes.json()) as { values?: string[][] };
        if (Array.isArray(json.values)) {
          return json.values.map((row) => row.map((cell) => String(cell ?? '').trim()));
        }
      }
    } catch {
      // Fallback to gviz CSV export below
    }
  }

  const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
  const res = await fetch(csvUrl);
  if (!res.ok) {
    throw new Error(`Unable to fetch tab "${tabName}" from Google Sheet (${res.status})`);
  }
  const text = await res.text();
  if (text.trim().startsWith('<!DOCTYPE html>') || text.trim().startsWith('<html')) {
    throw new Error(
      'Google Spreadsheet requires authorization or "Anyone with the link can view" permission to fetch records.'
    );
  }
  return parseGoogleSheetCsv(text);
}

function cleanPhoneField(raw: string | undefined, fallback: string): string {
  const val = String(raw || '').trim();
  if (!val || val.toUpperCase().includes('#ERROR!') || val === '#VALUE!' || val === '#NAME?') {
    return fallback;
  }
  return val;
}

async function pullAllTablesFromGoogleSheet(
  rawSpreadsheetId: string,
  accessToken?: string | null
): Promise<{
  residentsImported: number;
  caretakersImported: number;
  medicinesImported: number;
  prescriptionsImported: number;
  batchesImported: number;
}> {
  const spreadsheetId = normalizeSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) {
    throw new Error('Invalid Google Spreadsheet ID.');
  }

  const tabsToPull = [
    'Users',
    'Caretakers',
    'Residents',
    'Shifts',
    'Medicines',
    'Inventory',
    'Stock Batches',
    'Prescriptions',
    'Medication Schedules',
    'Medication Logs',
    'Reorder Requests',
    'Shift Handovers',
  ];

  const fetchedTabs: Record<string, string[][]> = {};
  await Promise.all(
    tabsToPull.map(async (tab) => {
      try {
        fetchedTabs[tab] = await fetchTabRowsFromSheet(spreadsheetId, tab, accessToken);
      } catch {
        fetchedTabs[tab] = [];
      }
    })
  );

  let residentsImported = 0;
  let caretakersImported = 0;
  let medicinesImported = 0;
  let prescriptionsImported = 0;
  let batchesImported = 0;

  const syncTransaction = db.transaction(() => {
    // 1. Users & Caretakers
    const userRows = (fetchedTabs['Users'] || []).slice(1);
    const caretakerRows = (fetchedTabs['Caretakers'] || []).slice(1);

    const upsertUserRow = (
      idStr: string,
      username: string,
      fullName: string,
      roleStr: string,
      phoneStr: string,
      shiftStr: string,
      activeStr: string
    ) => {
      const cleanUser = String(username || '').trim();
      const cleanName = String(fullName || '').trim();
      if (!cleanUser || !cleanName) return;

      const role: 'admin' | 'caretaker' | 'resident' =
        roleStr === 'admin' ? 'admin' : roleStr === 'resident' ? 'resident' : 'caretaker';
      const phone = cleanPhoneField(phoneStr, '+91 831-2408110');
      const shift = String(shiftStr || (role === 'admin' ? 'Administration' : 'Morning (06:00 AM – 02:00 PM)')).trim();
      const active = activeStr === '0' ? 0 : 1;

      const existing = db
        .prepare('SELECT id FROM Users WHERE LOWER(username) = LOWER(?)')
        .get(cleanUser) as { id: number } | undefined;

      if (existing) {
        db.prepare(`
          UPDATE Users
          SET full_name = ?, role = ?, phone = ?, shift = ?, active = ?
          WHERE id = ?
        `).run(cleanName, role, phone, shift, active, existing.id);
      } else {
        const defaultPass = role === 'admin' ? 'admin123' : 'care123';
        const parsedId = Number(idStr);
        const idTaken =
          !isNaN(parsedId) &&
          parsedId > 0 &&
          Boolean(db.prepare('SELECT id FROM Users WHERE id = ?').get(parsedId));

        if (!isNaN(parsedId) && parsedId > 0 && !idTaken) {
          db.prepare(`
            INSERT INTO Users (id, username, password_hash, full_name, role, phone, shift, active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(parsedId, cleanUser, hashPassword(defaultPass), cleanName, role, phone, shift, active);
        } else {
          db.prepare(`
            INSERT INTO Users (username, password_hash, full_name, role, phone, shift, active)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(cleanUser, hashPassword(defaultPass), cleanName, role, phone, shift, active);
        }
      }
      if (role === 'caretaker') caretakersImported++;
    };

    for (const row of userRows) {
      upsertUserRow(row[0], row[1], row[2], row[3], row[4], row[5], row[6]);
    }
    for (const row of caretakerRows) {
      upsertUserRow(row[0], row[1], row[2], 'caretaker', row[3], row[4], row[5]);
    }

    // 2. Residents
    const residentRows = (fetchedTabs['Residents'] || []).slice(1);
    for (let idx = 0; idx < residentRows.length; idx++) {
      const row = residentRows[idx];
      const resCode = String(row[0] || '').trim() || `AY-RES-${101 + idx}`;
      const fullName = String(row[2] || '').trim();
      if (!fullName) continue;

      const qrToken = String(row[1] || '').trim() || generateSecureQrToken();
      const age = Math.max(1, Number(row[3]) || 72);
      const gender = String(row[4] || 'Female').trim();
      const roomNumber = String(row[5] || 'A-101').trim();
      const emergencyContact = cleanPhoneField(row[6], '+91 98450 11223');
      const medicalInfo = String(row[7] || 'General Senior Care').trim();
      const allergies = String(row[8] || 'None known').trim();
      const rawCaretakerId = Number(row[9]);
      const validCaretaker =
        !isNaN(rawCaretakerId) &&
        rawCaretakerId > 0 &&
        Boolean(db.prepare('SELECT id FROM Users WHERE id = ?').get(rawCaretakerId))
          ? rawCaretakerId
          : null;
      const active = row[10] === '0' ? 0 : 1;

      const existingRes = db
        .prepare('SELECT id, qr_token FROM Residents WHERE resident_code = ?')
        .get(resCode) as { id: number; qr_token: string } | undefined;

      if (existingRes) {
        db.prepare(`
          UPDATE Residents
          SET full_name = ?, age = ?, gender = ?, room_number = ?, emergency_contact = ?,
              medical_info = ?, allergies = ?, assigned_caretaker_id = ?, active = ?
          WHERE resident_code = ?
        `).run(
          fullName,
          age,
          gender,
          roomNumber,
          emergencyContact,
          medicalInfo,
          allergies,
          validCaretaker,
          active,
          resCode
        );
      } else {
        // Ensure qr_token is unique
        const tokenCollision = db
          .prepare('SELECT id FROM Residents WHERE qr_token = ?')
          .get(qrToken);
        const finalToken = tokenCollision ? generateSecureQrToken() : qrToken;

        db.prepare(`
          INSERT INTO Residents (
            resident_code, qr_token, full_name, age, gender, room_number,
            emergency_contact, family_email, medical_info, allergies,
            assigned_caretaker_id, geofence_consent, location_status, active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 0, 'UNAVAILABLE', ?)
        `).run(
          resCode,
          finalToken,
          fullName,
          age,
          gender,
          roomNumber,
          emergencyContact,
          medicalInfo,
          allergies,
          validCaretaker,
          active
        );
      }
      residentsImported++;
    }

    // 3. Shifts
    const shiftRows = (fetchedTabs['Shifts'] || []).slice(1);
    for (const row of shiftRows) {
      const shiftName = String(row[1] || '').trim();
      const startTime = String(row[2] || '').trim();
      const endTime = String(row[3] || '').trim();
      const shiftDate = String(row[4] || getTodayDate()).trim();
      const caretakers = String(row[5] || '').trim();
      const residents = String(row[6] || 'All Assigned Residents').trim();
      const status = String(row[7] || 'Active').trim();
      if (!shiftName || !['Morning', 'Afternoon', 'Night'].includes(shiftName)) continue;

      const exists = db
        .prepare(
          'SELECT id FROM Shifts WHERE shift_name = ? AND shift_date = ? AND start_time = ?'
        )
        .get(shiftName, shiftDate, startTime);
      if (!exists) {
        db.prepare(`
          INSERT INTO Shifts (
            shift_name, start_time, end_time, shift_date,
            assigned_caretaker_ids, assigned_caretaker_names, assigned_resident_codes, status, notes
          ) VALUES (?, ?, ?, ?, '', ?, ?, ?, '')
        `).run(shiftName, startTime || '06:00', endTime || '14:00', shiftDate, caretakers, residents, status);
      }
    }

    // 4. Medicines & Inventory
    const medRows = (fetchedTabs['Medicines'] || []).slice(1);
    for (let idx = 0; idx < medRows.length; idx++) {
      const row = medRows[idx];
      const medCode = String(row[0] || '').trim();
      const medName = String(row[2] || '').trim();
      if (!medCode || !medName) continue;

      const barcode = String(row[1] || `8901120${1000 + idx}`).trim();
      const category = String(row[3] || 'General Clinical').trim();
      const dosageForm = String(row[4] || 'Tablet').trim();
      const route = String(row[5] || 'Oral').trim();
      const manufacturer = String(row[6] || 'Standard Healthcare Pharma').trim();

      db.prepare(`
        INSERT INTO Medicines (medicine_code, barcode, name, category, dosage_form, route, manufacturer)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(medicine_code) DO UPDATE SET
          name = excluded.name,
          category = excluded.category,
          dosage_form = excluded.dosage_form,
          route = excluded.route,
          manufacturer = excluded.manufacturer
      `).run(medCode, barcode, medName, category, dosageForm, route, manufacturer);

      db.prepare(`
        INSERT INTO Inventory (medicine_code, available_quantity, min_stock_level, daily_consumption_rate, supplier_name, supplier_contact, storage_location)
        VALUES (?, 0, 25, 2, 'Belagavi Jan Aushadhi Kendra', '+91 831-2429900', 'Rack A · Shelf 1')
        ON CONFLICT(medicine_code) DO NOTHING
      `).run(medCode);

      medicinesImported++;
    }

    const invRows = (fetchedTabs['Inventory'] || []).slice(1);
    for (const row of invRows) {
      const medCode = String(row[0] || '').trim();
      const medName = String(row[1] || '').trim();
      if (!medCode) continue;

      if (medName) {
        db.prepare(`
          INSERT INTO Medicines (medicine_code, barcode, name, category, dosage_form, route, manufacturer)
          VALUES (?, ?, ?, 'General Clinical', 'Tablet', 'Oral', 'Standard Healthcare Pharma')
          ON CONFLICT(medicine_code) DO NOTHING
        `).run(medCode, `8901120${medCode.replace(/\D/g, '') || '101'}`, medName);
      }

      const usableStock = Math.max(0, Number(row[2]) || 0);
      const minThreshold = Math.max(1, Number(row[3]) || 25);
      const supplier = String(row[5] || 'Belagavi Jan Aushadhi Kendra').trim();
      const storageLoc = String(row[6] || 'Rack A · Shelf 1').trim();

      db.prepare(`
        INSERT INTO Inventory (medicine_code, available_quantity, min_stock_level, daily_consumption_rate, supplier_name, supplier_contact, storage_location)
        VALUES (?, ?, ?, 2, ?, '+91 831-2429900', ?)
        ON CONFLICT(medicine_code) DO UPDATE SET
          min_stock_level = excluded.min_stock_level,
          supplier_name = excluded.supplier_name,
          storage_location = excluded.storage_location
      `).run(medCode, usableStock, minThreshold, supplier, storageLoc);
    }

    // 5. Stock Batches
    const batchRows = (fetchedTabs['Stock Batches'] || []).slice(1);
    for (const row of batchRows) {
      const batchNo = String(row[0] || '').trim();
      const medCode = String(row[1] || '').trim();
      const qty = Math.max(0, Number(row[2]) || 0);
      const mfgDate = String(row[3] || '2026-06-01').trim();
      const expDate = String(row[4] || '2027-12-31').trim();
      const supplier = String(row[6] || 'Belagavi Jan Aushadhi Kendra').trim();
      if (!batchNo || !medCode) continue;

      const medExists = db
        .prepare('SELECT medicine_code FROM Medicines WHERE medicine_code = ?')
        .get(medCode);
      if (!medExists) continue;

      db.prepare(`
        INSERT INTO MedicineBatches (medicine_code, batch_number, quantity, manufacturing_date, expiry_date, supplier_name, storage_info, received_date)
        VALUES (?, ?, ?, ?, ?, ?, 'Rack A · Shelf 1', ?)
        ON CONFLICT(batch_number) DO UPDATE SET
          quantity = excluded.quantity,
          manufacturing_date = excluded.manufacturing_date,
          expiry_date = excluded.expiry_date,
          supplier_name = excluded.supplier_name
      `).run(medCode, batchNo, qty, mfgDate, expDate, supplier, getTodayDate());
      batchesImported++;
    }

    // 6. Prescriptions
    const prescRows = (fetchedTabs['Prescriptions'] || []).slice(1);
    for (const row of prescRows) {
      const resCode = String(row[1] || '').trim();
      const medCode = String(row[2] || '').trim();
      const dosage = String(row[3] || '').trim();
      const route = String(row[4] || 'Oral').trim();
      const frequency = String(row[5] || 'Once Daily').trim();
      const timings = String(row[6] || 'Morning: 08:00 AM').trim();
      const startDate = String(row[7] || getTodayDate()).trim();
      const endDate = String(row[8] || '2027-03-31').trim();
      const doctorName = String(row[9] || 'Dr. Vishwanath Kulkarni').trim();
      const reviewDate = String(row[10] || '2026-12-15').trim();
      if (!resCode || !medCode || !dosage) continue;

      const resExists = db
        .prepare('SELECT resident_code FROM Residents WHERE resident_code = ?')
        .get(resCode);
      const medExists = db
        .prepare('SELECT medicine_code FROM Medicines WHERE medicine_code = ?')
        .get(medCode);
      if (!resExists || !medExists) continue;

      const existingPresc = db
        .prepare(
          'SELECT id FROM Prescriptions WHERE resident_code = ? AND medicine_code = ? AND dosage = ?'
        )
        .get(resCode, medCode, dosage) as { id: number } | undefined;

      if (!existingPresc) {
        db.prepare(`
          INSERT INTO Prescriptions (
            resident_code, medicine_code, dosage, route, frequency, scheduled_timings,
            start_date, end_date, doctor_name, prescription_date, review_date,
            special_instructions, quantity_required, active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'As prescribed', 30, 1)
        `).run(
          resCode,
          medCode,
          dosage,
          route,
          frequency,
          timings,
          startDate,
          endDate,
          doctorName,
          startDate,
          reviewDate
        );
        prescriptionsImported++;
      }
    }
  });

  syncTransaction();
  recalculateAllInventoryAndAlerts();

  const syncedTime = getRealSyncTimestamp();
  setConfigValue('sheets_spreadsheet_id', spreadsheetId);
  setConfigValue(
    'sheets_spreadsheet_url',
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
  );
  setConfigValue('sheets_last_synced_at', syncedTime);
  setConfigValue('sheets_last_pulled_at', syncedTime);
  setConfigValue('sheets_last_error', null);

  return {
    residentsImported,
    caretakersImported,
    medicinesImported,
    prescriptionsImported,
    batchesImported,
  };
}

async function createFresh15TabSpreadsheet(token: string) {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: `MediCare – Anand Yatri Old Age Home Clinical Database (${getTodayDate()})`,
      },
      sheets: REQUIRED_SHEET_TABS.map((title) => ({
        properties: { title },
      })),
    }),
  });

  if (!createRes.ok) {
    const errBody = await createRes.json().catch(() => ({}));
    const msg = formatGoogleSheetsApiError(createRes.status, errBody, 'Failed to create Google Sheet');
    const err = new Error(msg) as Error & { status?: number };
    err.status = createRes.status;
    throw err;
  }

  const created = await createRes.json();
  const spreadsheetId = normalizeSpreadsheetId(created.spreadsheetId as string);
  const spreadsheetUrl = created.spreadsheetUrl as string;
  const title = created.properties?.title || 'MediCare Clinical Database';

  setConfigValue('sheets_spreadsheet_id', spreadsheetId);
  setConfigValue('sheets_spreadsheet_title', title);
  setConfigValue('sheets_spreadsheet_url', spreadsheetUrl);
  setConfigValue('sheets_last_pulled_at', null);
  setConfigValue('sheets_last_error', null);

  const pushedSummary = await pushAllTablesToGoogleSheet(token, spreadsheetId);
  return { spreadsheetId, spreadsheetUrl, title, pushedSummary };
}

app.post('/api/sheets/disconnect', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can disconnect the Google Sheet.' });
    return;
  }
  const cfg = getSheetsConfig();
  clearAllSheetsConfig();
  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'DISCONNECT_SHEETS', 'GoogleSheets', ?, ?, ?)
  `).run(
    authCheck.userName,
    cfg.spreadsheetId || 'NONE',
    cfg.spreadsheetId ? `Disconnected Google Sheet ${cfg.spreadsheetId}` : 'Cleared Google Sheet configuration',
    getNowTimestamp()
  );
  res.json(buildAppState());
});

app.post('/api/sheets/delete-and-recreate', async (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Access Denied: Only an Administrator can recreate the Google Sheet.' });
    return;
  }
  const token = req.headers.authorization?.replace('Bearer ', '').trim();
  if (!token) {
    res.status(401).json({ error: 'Google Workspace OAuth access token is required. Please sign in with Google first.' });
    return;
  }

  const oldCfg = getSheetsConfig();
  const oldId = oldCfg.spreadsheetId;
  let oldSheetTrashed = false;
  let oldSheetNote = '';

  if (oldId) {
    try {
      const trashRes = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(oldId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ trashed: true }),
      });
      if (trashRes.ok) {
        oldSheetTrashed = true;
      } else if (trashRes.status === 404) {
        oldSheetNote = 'Previous spreadsheet was already deleted in Google Drive.';
      } else if (trashRes.status === 403) {
        oldSheetNote = 'Previous spreadsheet was disconnected (your account does not have permission to delete the old file in Google Drive).';
      } else {
        oldSheetNote = `Previous spreadsheet was disconnected (Google Drive returned ${trashRes.status}).`;
      }
    } catch {
      oldSheetNote = 'Previous spreadsheet was disconnected locally.';
    }
  }

  try {
    clearAllSheetsConfig();
    const { spreadsheetId, pushedSummary } = await createFresh15TabSpreadsheet(token);
    db.prepare(`
      INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
      VALUES (?, 'admin', 'RECREATE_SHEETS', 'GoogleSheets', ?, ?, ?)
    `).run(
      authCheck.userName,
      spreadsheetId,
      `Created fresh 15-tab Google Sheet${oldId ? ` (replaced ${oldId}${oldSheetTrashed ? ', old file moved to Trash' : ''})` : ''}`,
      getNowTimestamp()
    );
    res.json({
      ...buildAppState(),
      oldSheetTrashed,
      oldSheetNote,
      pushedSummary,
    });
  } catch (err) {
    const msg = (err as Error).message;
    setConfigValue('sheets_last_error', msg);
    const { status, code } = classifySheetsHttpStatus(msg);
    res.status(status).json({ error: msg, ...(code ? { code } : {}) });
  }
});

app.post('/api/sheets/create-and-sync', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '').trim();
  if (!token) {
    res.status(401).json({ error: 'Google Workspace OAuth access token is required. Please sign in with Google first.' });
    return;
  }

  try {
    const { pushedSummary } = await createFresh15TabSpreadsheet(token);
    res.json({
      ...buildAppState(),
      pushedSummary,
    });
  } catch (err) {
    const msg = (err as Error).message;
    setConfigValue('sheets_last_error', msg);
    const { status, code } = classifySheetsHttpStatus(msg);
    res.status(status).json({ error: msg, ...(code ? { code } : {}) });
  }
});

app.post('/api/sheets/connect-existing', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '').trim();
  const cleanSpreadsheetId = normalizeSpreadsheetId(req.body?.spreadsheetId || '');
  const pullFirst = req.body?.pullFirst === true;
  if (!cleanSpreadsheetId) {
    res.status(400).json({ error: 'A valid Google Spreadsheet ID is required.' });
    return;
  }

  try {
    const localResidents = (db.prepare('SELECT COUNT(*) as cnt FROM Residents').get() as { cnt: number }).cnt;
    const localMedicines = (db.prepare('SELECT COUNT(*) as cnt FROM Medicines').get() as { cnt: number }).cnt;
    const shouldPullFirst = !token || pullFirst || (localResidents === 0 && localMedicines === 0);

    let importedSummary = null;
    if (shouldPullFirst) {
      importedSummary = await pullAllTablesFromGoogleSheet(cleanSpreadsheetId, token);
    }

    let pushedSummary = null;
    if (token) {
      pushedSummary = await pushAllTablesToGoogleSheet(token, cleanSpreadsheetId);
    }

    res.json({
      ...buildAppState(),
      importedSummary,
      pushedSummary,
    });
  } catch (err) {
    const msg = (err as Error).message;
    setConfigValue('sheets_last_error', msg);
    const { status, code } = classifySheetsHttpStatus(msg);
    res.status(status).json({ error: msg, ...(code ? { code } : {}) });
  }
});

app.post('/api/sheets/sync-pull', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '').trim() || null;
  const cfg = getSheetsConfig();
  const targetId = normalizeSpreadsheetId(
    req.body?.spreadsheetId || cfg.spreadsheetId || ''
  );
  if (!targetId) {
    res.status(400).json({ error: 'No Google Sheet is configured. Create a fresh spreadsheet or enter a Spreadsheet ID first.' });
    return;
  }

  try {
    const importedSummary = await pullAllTablesFromGoogleSheet(targetId, token);
    res.json({
      ...buildAppState(),
      importedSummary,
    });
  } catch (err) {
    const msg = (err as Error).message;
    setConfigValue('sheets_last_error', msg);
    res.status(500).json({ error: msg });
  }
});

app.post('/api/sheets/sync-push', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '').trim();
  const cfg = getSheetsConfig();
  const targetId = normalizeSpreadsheetId(req.body?.spreadsheetId || cfg.spreadsheetId || '');
  if (!token) {
    res.status(401).json({ error: 'Google OAuth access token is required to push to Google Sheets.' });
    return;
  }
  if (!targetId) {
    res.status(400).json({ error: 'No Google Sheet is currently connected. Create a fresh spreadsheet or connect one first.' });
    return;
  }

  try {
    // Push the live local SQLite database directly without pulling stale sheet rows over local edits
    const pushedSummary = await pushAllTablesToGoogleSheet(token, targetId);
    res.json({
      ...buildAppState(),
      pushedSummary,
    });
  } catch (err) {
    const msg = (err as Error).message;
    setConfigValue('sheets_last_error', msg);
    const { status, code } = classifySheetsHttpStatus(msg);
    res.status(status).json({ error: msg, ...(code ? { code } : {}) });
  }
});

// Gemini AI Assistant Endpoint (Server-Side @google/genai SDK)
app.post('/api/gemini/assistant', async (req, res) => {
  const { message, role, lang } = req.body || {};
  if (!message || !String(message).trim()) {
    res.status(400).json({ error: 'Please enter or speak a question for the assistant.' });
    return;
  }

  const state = buildAppState();
  const roleType = role === 'resident' ? 'resident' : role === 'caretaker' ? 'caretaker' : 'admin';

  // Summarize authorized live context from database
  const contextSummary = {
    facility: 'Anand Yatri Old Age Home, Belagavi',
    date: state.referenceDate,
    isEmptyDatabase: state.isEmptyDatabase,
    kpis: state.kpis,
    residents: state.residents.map((r) => ({
      code: r.resident_code,
      name: r.full_name,
      room: r.room_number,
      allergies: r.allergies,
      adherence: r.adherence_score,
    })),
    schedulesToday: state.schedules.map((s) => ({
      resident: s.resident_name,
      room: s.room_number,
      medicine: s.medicine_name,
      dosage: s.dosage,
      slot: s.slot,
      time: s.scheduled_time,
      status: s.status,
    })),
    inventory: state.inventory.map((i) => ({
      code: i.medicine_code,
      name: i.medicine_name,
      usableStock: i.available_quantity,
      minThreshold: i.min_stock_level,
      isLowStock: i.is_low_stock,
      predictedRunOut: i.predicted_run_out_date,
    })),
    pendingReorders: state.reorders.filter((r) => (r as { approval_status?: string }).approval_status === 'Awaiting Approval'),
    reviewsDue: state.reviews.filter((r) => r.computed_status !== 'ACTIVE'),
  };

  const systemInstruction = `You are the MediCare Clinical Assistant for Anand Yatri Old Age Home in Belagavi.
Current user role: ${roleType.toUpperCase()}. Preferred language: ${lang === 'kn' ? 'Kannada (ಕನ್ನಡ) and English' : 'English'}.
STRICT MEDICAL SAFETY RULES:
1. NEVER generate prescriptions, NEVER recommend dosage changes, NEVER diagnose medical conditions, and NEVER tell residents to start or stop a medication.
2. Direct all clinical or dosage questions to the prescribing doctor.
3. If the user describes a medical emergency, instruct them immediately to press the red SOS Emergency Assistance button or call the on-duty caretaker.
4. Answer strictly using the authorized live database records below. If the database currently has 0 records, state that honestly and explain how to add the first record.
5. Keep responses concise, warm, factual, and easy to read (under 140 words).

AUTHORIZED LIVE DATABASE CONTEXT:
${JSON.stringify(contextSummary)}`;

  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error: 'Gemini API key is not configured. Please check the Settings > Secrets panel in AI Studio.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: String(message).trim(),
      config: {
        systemInstruction,
      },
    });

    res.json({
      reply: response.text || 'No response generated.',
      timestamp: getNowTimestamp(),
    });
  } catch (err) {
    res.status(500).json({
      error: `Gemini API Error: ${(err as Error).message}`,
    });
  }
});

// Reset to Empty Database (Admin Only, requires explicit confirmation in UI)
app.post('/api/admin/reset-empty', (req, res) => {
  const authCheck = verifyRole(req, ['admin']);
  if (!authCheck.allowed) {
    res.status(403).json({ error: 'Only an Administrator can reset database records.' });
    return;
  }

  db.exec(`
    DELETE FROM MedicationLogs;
    DELETE FROM MedicationSchedules;
    DELETE FROM PrescriptionReviews;
    DELETE FROM Prescriptions;
    DELETE FROM ReorderRequests;
    DELETE FROM MedicineBatches;
    DELETE FROM Inventory;
    DELETE FROM Medicines;
    DELETE FROM ShiftHandovers;
    DELETE FROM Shifts;
    DELETE FROM Incidents;
    DELETE FROM ResidentAssistance;
    DELETE FROM SafetyLogs;
    DELETE FROM Notifications;
    DELETE FROM Residents;
    DELETE FROM Users WHERE role != 'admin';
    DELETE FROM AuditLogs;
  `);

  db.prepare(`
    INSERT INTO AuditLogs (user_name, user_role, action, entity_type, entity_id, details, timestamp)
    VALUES (?, 'admin', 'RESET_EMPTY_DATABASE', 'Database', 'ALL', 'Cleared all records to clean empty state.', ?)
  `).run(authCheck.userName, getNowTimestamp());

  res.json(buildAppState());
});

async function startServer() {
  const PORT = 3000;
  const httpServer = http.createServer(app);
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  // Only hydrate SQLite from a currently connected Google Sheet on startup when the local database is empty
  // so server restarts never overwrite unsynced local edits or re-attach a disconnected sheet.
  const cfg = getSheetsConfig();
  const initialSheetId = normalizeSpreadsheetId(cfg.spreadsheetId || '');
  const localResidentCount = (db.prepare('SELECT COUNT(*) as cnt FROM Residents').get() as { cnt: number }).cnt;
  const localMedicineCount = (db.prepare('SELECT COUNT(*) as cnt FROM Medicines').get() as { cnt: number }).cnt;
  if (initialSheetId && localResidentCount === 0 && localMedicineCount === 0) {
    await pullAllTablesFromGoogleSheet(initialSheetId, null).catch((err) => {
      console.warn('Initial Google Sheets pull skipped:', (err as Error).message);
    });
  }

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
        forwardConsole: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MediCare Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

