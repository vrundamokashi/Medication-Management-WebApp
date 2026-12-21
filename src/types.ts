export type UserRole = 'admin' | 'caretaker' | 'resident';

export interface UserAccount {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  phone: string;
  shift: string;
  resident_code?: string | null;
  active?: number;
}

export interface Resident {
  id: number;
  resident_code: string;
  qr_token: string;
  full_name: string;
  age: number;
  gender: string;
  room_number: string;
  emergency_contact: string;
  family_email?: string;
  medical_info: string;
  allergies: string;
  assigned_caretaker_id: number | null;
  caretaker_name?: string;
  photo_url?: string;
  geofence_consent: number;
  safe_lat: number;
  safe_lng: number;
  safe_radius_m: number;
  last_lat: number | null;
  last_lng: number | null;
  last_location_at: string | null;
  location_status: 'INSIDE_SAFE_ZONE' | 'OUTSIDE_GEOFENCE' | 'UNAVAILABLE';
  adherence_score?: number;
  given_count?: number;
  missed_count?: number;
  refused_count?: number;
  pending_count?: number;
  active: number;
}

export interface ShiftRecord {
  id: number;
  shift_name: 'Morning' | 'Afternoon' | 'Night';
  start_time: string;
  end_time: string;
  shift_date: string;
  assigned_caretaker_ids: string;
  assigned_caretaker_names: string;
  assigned_resident_codes: string;
  status: 'Active' | 'Upcoming' | 'Completed';
  notes: string;
}

export interface Medicine {
  id: number;
  medicine_code: string;
  barcode: string;
  name: string;
  category: string;
  dosage_form: string;
  route: string;
  manufacturer: string;
  storage_instructions: string;
}

export interface Prescription {
  id: number;
  resident_code: string;
  resident_name: string;
  room_number: string;
  medicine_code: string;
  medicine_name: string;
  medicine_category: string;
  dosage: string;
  route: string;
  frequency: string;
  scheduled_timings: string;
  start_date: string;
  end_date: string;
  doctor_name: string;
  prescription_date: string;
  review_date: string;
  special_instructions: string;
  quantity_required: number;
  active: number;
}

export interface MedicationScheduleItem {
  id: number;
  prescription_id: number;
  resident_code: string;
  resident_name: string;
  room_number: string;
  allergies: string;
  medicine_code: string;
  medicine_name: string;
  medicine_category: string;
  dosage: string;
  route: string;
  special_instructions: string;
  doctor_name: string;
  scheduled_date: string;
  slot: 'Morning' | 'Afternoon' | 'Evening' | 'Night';
  scheduled_time: string;
  status: 'PENDING' | 'GIVEN' | 'MISSED' | 'REFUSED';
  administered_at: string | null;
  caretaker_id: number | null;
  caretaker_name: string | null;
  notes: string | null;
}

export interface InventoryItem {
  id: number;
  medicine_code: string;
  barcode: string;
  medicine_name: string;
  category: string;
  dosage_form: string;
  route: string;
  available_quantity: number;
  expired_quantity: number;
  expiring_soon_batches: number;
  min_stock_level: number;
  daily_consumption_rate: number;
  supplier_name: string;
  supplier_contact: string;
  storage_location: string;
  is_low_stock: boolean;
  suggested_reorder_qty: number;
  estimated_days_remaining: number;
  predicted_run_out_date: string;
}

export interface MedicineBatch {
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
  batch_status: 'EXPIRED' | 'EXPIRING_SOON' | 'VALID';
  days_until_expiry: number;
}

export type StockBatch = MedicineBatch;

export interface ReorderRequest {
  id: number;
  medicine_code: string;
  medicine_name: string;
  category: string;
  current_stock: number;
  suggested_quantity: number;
  requested_quantity: number;
  supplier_name: string;
  request_date: string;
  approval_status: string;
  order_status: string;
  requested_by: string;
  approved_by: string | null;
  received_quantity: number | null;
  received_date: string | null;
  notes: string | null;
}

export interface PrescriptionReviewItem {
  id: number;
  prescription_id: number;
  resident_code: string;
  resident_name: string;
  room_number: string;
  medicine_code: string;
  medicine_name: string;
  dosage: string;
  frequency: string;
  special_instructions: string;
  review_date: string;
  course_end_date: string;
  status: string;
  computed_status: 'OVERDUE' | 'REVIEW_REQUIRED' | 'COURSE_ENDING_SOON' | 'ACTIVE';
  days_to_review: number;
  days_to_end: number;
  doctor_name: string;
  doctor_decision_notes: string | null;
  last_reviewed_at: string | null;
}

export interface MedicationLogItem {
  id: number;
  schedule_id: number;
  resident_code: string;
  resident_name: string;
  room_number: string;
  medicine_code: string;
  medicine_name: string;
  status: 'GIVEN' | 'MISSED' | 'REFUSED';
  administered_at: string;
  caretaker_id: number;
  caretaker_name: string;
  notes: string;
  client_sync_id: string;
}

export interface ShiftHandoverItem {
  id: number;
  caretaker_id: number;
  caretaker_name: string;
  shift_name: string;
  handover_time: string;
  given_count: number;
  pending_count: number;
  missed_count: number;
  resident_observations: string;
  stock_issues: string;
  followup_instructions: string;
  acknowledged_by: string | null;
}

export interface IncidentReportItem {
  id: number;
  resident_code: string;
  resident_name: string;
  incident_type: 'Fall' | 'Medication Refusal' | 'Clinical Observation' | 'Geofence Exit' | 'SOS Emergency';
  severity: 'critical' | 'warning' | 'info';
  description: string;
  reported_by: string;
  responded_by: string | null;
  created_at: string;
  status: 'Open' | 'Reviewed' | 'Resolved';
}

export interface AssistanceRequestItem {
  id: number;
  resident_code: string;
  resident_name: string;
  room_number: string;
  request_type: 'SOS_EMERGENCY' | 'ASK_HELP' | 'CALL_CARETAKER';
  message: string;
  status: 'Pending' | 'Responded';
  responded_by: string | null;
  responded_at: string | null;
  created_at: string;
}

export interface SafetyLogItem {
  id: number;
  resident_code: string;
  resident_name: string;
  event_type: 'GEOFENCE_EXIT' | 'GEOFENCE_RETURN' | 'MANUAL_SAFETY_CHECK' | 'SOS_TRIGGERED';
  latitude: number | null;
  longitude: number | null;
  distance_meters: number | null;
  recorded_at: string;
  notes: string;
}

export interface NotificationItem {
  id: number;
  target_role: 'all' | 'admin' | 'caretaker' | 'resident';
  severity: 'critical' | 'warning' | 'info' | 'completed';
  category: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  user_name: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  timestamp: string;
}

export interface GoogleSheetsStatus {
  connected: boolean;
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  spreadsheetUrl: string | null;
  lastSyncedAt: string | null;
  lastPulledAt?: string | null;
  lastPushedAt?: string | null;
  lastError: string | null;
  tabsConfigured: string[];
}

export interface AppStateData {
  referenceDate: string;
  selectedDate: string;
  isEmptyDatabase: boolean;
  sheetsStatus: GoogleSheetsStatus;
  kpis: {
    totalResidents: number;
    totalCaretakers: number;
    scheduledToday: number;
    dosesGiven: number;
    dosesPending: number;
    dosesMissedOrRefused: number;
    dosesMissed: number;
    dosesRefused: number;
    adherencePercent: number;
    lowStockCount: number;
    expiringSoonCount: number;
    reviewsDueCount: number;
    openAssistanceCount: number;
    openIncidentsCount: number;
  };
  users: UserAccount[];
  residents: Resident[];
  shifts: ShiftRecord[];
  medicines: Medicine[];
  prescriptions: Prescription[];
  schedules: MedicationScheduleItem[];
  inventory: InventoryItem[];
  batches: MedicineBatch[];
  reorders: ReorderRequest[];
  reviews: PrescriptionReviewItem[];
  logs: MedicationLogItem[];
  handovers: ShiftHandoverItem[];
  incidents: IncidentReportItem[];
  assistanceRequests: AssistanceRequestItem[];
  safetyLogs: SafetyLogItem[];
  notifications: NotificationItem[];
  auditLogs: AuditLogItem[];
}
