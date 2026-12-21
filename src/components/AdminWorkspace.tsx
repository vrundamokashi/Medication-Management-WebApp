import React, { useState, useEffect, useMemo } from 'react';
import QRCode from 'qrcode';
import {
  Users, Pill, Package, RefreshCw, Activity, Plus, Search, QrCode,
  Printer, Download, Upload, FileSpreadsheet, MapPin, Sparkles, Edit2,
  UserCheck, Trash2, X, ExternalLink, Barcode, Camera, CheckCircle2
} from 'lucide-react';
import {
  AppStateData,
  Resident,
  PrescriptionReviewItem,
  ReorderRequest,
  UserAccount
} from '../types';
import {
  compareMedicationReconciliation,
  normalizeSpreadsheetId,
  ReconciliationItem
} from '../utils/medicationLogic';
import {
  googleSignIn,
  logoutGoogle,
  getAccessToken,
  subscribeGoogleAuth
} from '../utils/googleAuth';
import { ResidentAdherenceAnalytics } from './ResidentAdherenceAnalytics';
import { ResidentOverviewDashboard } from './ResidentOverviewDashboard';
import {
  CameraBarcodeScannerModal,
  BarcodeLookupResponse
} from './CameraBarcodeScannerModal';

export type AdminTab =
  | 'overview'
  | 'residents'
  | 'shifts'
  | 'medicines'
  | 'inventory'
  | 'reorders'
  | 'safety'
  | 'sheets';

interface AdminWorkspaceProps {
  data: AppStateData;
  activeTab: AdminTab;
  setActiveTab: (tab: AdminTab) => void;
  apiFetch: (url: string, options?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', text: string) => void;
  onOpenAiAssistant: (prompt?: string) => void;
  autoSyncEnabled?: boolean;
  autoSyncStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  googleSignedIn?: boolean;
  onSetAutoSyncEnabled?: (enabled: boolean) => void;
}

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
  data,
  activeTab,
  setActiveTab,
  apiFetch,
  onRefresh,
  notify,
  onOpenAiAssistant,
  autoSyncEnabled = false,
  autoSyncStatus = 'idle',
  googleSignedIn = false,
  onSetAutoSyncEnabled
}) => {
  const [residentSearch, setResidentSearch] = useState('');
  const [selectedResidentCode, setSelectedResidentCode] = useState<string | null>(
    data.residents[0]?.resident_code || null
  );
  const [residentSubTab, setResidentSubTab] = useState<
    'schedule' | 'timeline' | 'doctor_prep' | 'reconciliation' | 'family_report'
  >('schedule');

  // Modals
  const [showResidentModal, setShowResidentModal] = useState(false);
  const [editingResident, setEditingResident] = useState<Resident | null>(null);
  const [qrModalResident, setQrModalResident] = useState<Resident | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [showCaretakerModal, setShowCaretakerModal] = useState(false);
  const [editingCaretaker, setEditingCaretaker] = useState<UserAccount | null>(null);
  const [confirmDeleteCaretaker, setConfirmDeleteCaretaker] = useState<UserAccount | null>(null);
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [showPrescriptionModal, setShowPrescriptionModal] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [reviewDecisionModal, setReviewDecisionModal] = useState<PrescriptionReviewItem | null>(null);
  const [deliverReorderModal, setDeliverReorderModal] = useState<ReorderRequest | null>(null);
  const [confirmDeactivateResident, setConfirmDeactivateResident] = useState<Resident | null>(null);

  // Forms
  const [residentForm, setResidentForm] = useState({
    full_name: '',
    age: 72,
    gender: 'Female',
    room_number: 'A-101',
    emergency_contact: '+91 98450 11223',
    family_email: '',
    medical_info: 'Hypertension',
    allergies: 'None known',
    assigned_caretaker_id: '',
    geofence_consent: false
  });

  const [caretakerForm, setCaretakerForm] = useState({
    full_name: '',
    username: '',
    password: '',
    shift: 'Morning (06:00 AM – 02:00 PM)',
    phone: '+91 831-2408110'
  });

  const [shiftForm, setShiftForm] = useState({
    shift_name: 'Morning' as 'Morning' | 'Afternoon' | 'Night',
    shift_date: data.selectedDate,
    start_time: '06:00',
    end_time: '14:00',
    caretaker_ids: [] as number[],
    resident_codes: [] as string[],
    notes: ''
  });

  const [prescriptionForm, setPrescriptionForm] = useState({
    resident_code: '',
    medicine_code: 'NEW',
    new_medicine_name: '',
    new_medicine_category: 'Cardiovascular',
    new_medicine_barcode: '',
    dosage: '1 Tablet (5mg)',
    route: 'Oral',
    frequency: 'Once Daily',
    scheduled_timings: 'Morning: 08:00 AM',
    start_date: data.selectedDate,
    end_date: '2027-03-31',
    review_date: '2026-12-15',
    doctor_name: 'Dr. Vishwanath Kulkarni',
    special_instructions: 'After Breakfast',
    quantity_required: 30
  });

  const [batchForm, setBatchForm] = useState({
    medicine_code: 'NEW',
    medicine_name: '',
    category: 'Cardiovascular',
    barcode: '',
    batch_number: '',
    manufacturing_date: '2026-06-01',
    expiry_date: '2027-10-30',
    quantity: 120,
    supplier_name: 'Belagavi Jan Aushadhi Kendra',
    storage_info: 'Rack A · Shelf 1',
    min_stock_level: 30
  });

  // CSV Batch Import State
  const [csvRawText, setCsvRawText] = useState('');
  const [csvPreviewData, setCsvPreviewData] = useState<any | null>(null);
  const [csvEditableRows, setCsvEditableRows] = useState<any[]>([]);
  const [csvImportSummary, setCsvImportSummary] = useState<any | null>(null);
  const [showCsvConfirmDialog, setShowCsvConfirmDialog] = useState(false);

  // Barcode Lookup & Camera Barcode Scanner State
  const [barcodeQuery, setBarcodeQuery] = useState('');
  const [barcodeResult, setBarcodeResult] = useState<BarcodeLookupResponse | null>(null);
  const [showCameraBarcodeModal, setShowCameraBarcodeModal] = useState(false);

  // Predictive Stock Horizon Slider
  const [forecastHorizonDays, setForecastHorizonDays] = useState<number>(30);

  // Review Decision Form
  const [reviewDecisionForm, setReviewDecisionForm] = useState({
    discontinue: false,
    dosage_update: '',
    next_review_date: '2026-12-30',
    next_end_date: '2027-02-28',
    doctor_decision_notes: ''
  });

  // Reorder Delivery Form
  const [deliveryForm, setDeliveryForm] = useState({
    batch_number: '',
    expiry_date: '2027-11-30',
    received_quantity: 100
  });

  // Medication Reconciliation State
  const [reconciliationRows, setReconciliationRows] = useState<ReconciliationItem[]>([]);

  // Geofence Form
  const [geofenceForm, setGeofenceForm] = useState({
    resident_code: '',
    geofence_consent: false,
    safe_lat: 15.8497,
    safe_lng: 74.4977,
    safe_radius_m: 150
  });

  // Google Sheets OAuth State (clean slate — connects only to the spreadsheet created/chosen by the admin)
  const [googleUserEmail, setGoogleUserEmail] = useState<string | null>(null);
  const [googleTokenState, setGoogleTokenState] = useState<string | null>(getAccessToken());
  const [connectSheetIdInput, setConnectSheetIdInput] = useState(
    normalizeSpreadsheetId(data.sheetsStatus?.spreadsheetId || '')
  );
  const [isSyncingSheets, setIsSyncingSheets] = useState(false);
  const [sheetsConfirmModal, setSheetsConfirmModal] = useState<
    null | 'create' | 'recreate' | 'disconnect' | 'connect' | 'push' | 'autosync'
  >(null);

  const caretakersList = useMemo(
    () => data.users.filter((u) => u.role === 'caretaker' && u.active !== 0),
    [data.users]
  );

  useEffect(() => {
    const unsub = subscribeGoogleAuth((session) => {
      setGoogleUserEmail(session?.email || null);
      setGoogleTokenState(session?.accessToken || null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    setConnectSheetIdInput(normalizeSpreadsheetId(data.sheetsStatus?.spreadsheetId || ''));
  }, [data.sheetsStatus?.spreadsheetId]);

  useEffect(() => {
    if (!selectedResidentCode && data.residents.length > 0) {
      setSelectedResidentCode(data.residents[0].resident_code);
    }
  }, [data.residents, selectedResidentCode]);

  const selectedResident = useMemo(
    () =>
      data.residents.find((r) => r.resident_code === selectedResidentCode) ||
      data.residents[0] ||
      null,
    [data.residents, selectedResidentCode]
  );

  useEffect(() => {
    if (!selectedResident) return;
    const residentPrescriptions = data.prescriptions
      .filter((p) => p.resident_code === selectedResident.resident_code && p.active === 1)
      .map((p) => ({
        medicine_name: p.medicine_name,
        dosage: p.dosage,
        frequency: p.frequency,
        route: p.route
      }));
    setReconciliationRows(residentPrescriptions);
  }, [selectedResident, data.prescriptions]);

  useEffect(() => {
    if (!qrModalResident) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(qrModalResident.qr_token, {
      width: 280,
      margin: 2,
      color: { dark: '#0F766E', light: '#FFFFFF' }
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [qrModalResident]);

  const filteredResidents = useMemo(() => {
    const q = residentSearch.trim().toLowerCase();
    if (!q) return data.residents;
    return data.residents.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) ||
        r.resident_code.toLowerCase().includes(q) ||
        r.room_number.toLowerCase().includes(q) ||
        r.qr_token.toLowerCase().includes(q)
    );
  }, [data.residents, residentSearch]);

  // Handlers
  const handleSaveResident = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingResident) {
        await apiFetch(`/api/residents/${editingResident.resident_code}`, {
          method: 'PUT',
          body: JSON.stringify(residentForm)
        });
        notify('success', `Updated resident profile for ${residentForm.full_name}`);
      } else {
        await apiFetch('/api/residents', {
          method: 'POST',
          body: JSON.stringify(residentForm)
        });
        notify('success', `Resident ${residentForm.full_name} added with unique QR ID badge`);
      }
      setShowResidentModal(false);
      setEditingResident(null);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message || 'Failed to save resident');
    }
  };

  const handleRegenerateQr = async (resident: Resident) => {
    try {
      const updatedState = await apiFetch(
        `/api/residents/${resident.resident_code}/regenerate-qr`,
        { method: 'POST' }
      );
      const updatedRes = updatedState.residents?.find(
        (r: Resident) => r.resident_code === resident.resident_code
      );
      if (updatedRes) {
        setQrModalResident(updatedRes);
        notify('success', `Reissued new QR token: ${updatedRes.qr_token}`);
      }
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleToggleResidentActive = async () => {
    if (!confirmDeactivateResident) return;
    try {
      await apiFetch(`/api/residents/${confirmDeactivateResident.resident_code}/toggle-active`, {
        method: 'PATCH'
      });
      notify('info', `Updated status for ${confirmDeactivateResident.full_name}`);
      setConfirmDeactivateResident(null);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const openCreateCaretakerModal = () => {
    setEditingCaretaker(null);
    setCaretakerForm({
      full_name: '',
      username: '',
      password: '',
      shift: 'Morning (06:00 AM – 02:00 PM)',
      phone: '+91 831-2408110'
    });
    setShowCaretakerModal(true);
  };

  const openEditCaretakerModal = (caretaker: UserAccount) => {
    setEditingCaretaker(caretaker);
    setCaretakerForm({
      full_name: caretaker.full_name,
      username: caretaker.username,
      password: '',
      shift: caretaker.shift || 'Morning (06:00 AM – 02:00 PM)',
      phone: caretaker.phone || ''
    });
    setShowCaretakerModal(true);
  };

  const handleSaveCaretaker = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingCaretaker) {
        await apiFetch(`/api/users/${editingCaretaker.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: caretakerForm.full_name,
            username: caretakerForm.username,
            phone: caretakerForm.phone,
            shift: caretakerForm.shift,
            ...(caretakerForm.password.trim() ? { password: caretakerForm.password } : {})
          })
        });
        notify('success', `Updated caretaker account for ${caretakerForm.full_name}`);
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            ...caretakerForm,
            role: 'caretaker'
          })
        });
        notify('success', `Caretaker account created for ${caretakerForm.full_name}`);
      }
      setShowCaretakerModal(false);
      setEditingCaretaker(null);
      setCaretakerForm({
        full_name: '',
        username: '',
        password: '',
        shift: 'Morning (06:00 AM – 02:00 PM)',
        phone: '+91 831-2408110'
      });
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleDeleteCaretaker = async () => {
    if (!confirmDeleteCaretaker) return;
    try {
      await apiFetch(`/api/users/${confirmDeleteCaretaker.id}`, {
        method: 'DELETE'
      });
      notify('info', `Deleted caretaker account for ${confirmDeleteCaretaker.full_name}`);
      setConfirmDeleteCaretaker(null);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const selectedCaretakerNames = caretakersList
        .filter((c) => shiftForm.caretaker_ids.includes(c.id))
        .map((c) => c.full_name)
        .join(', ');
      await apiFetch('/api/shifts', {
        method: 'POST',
        body: JSON.stringify({
          shift_name: shiftForm.shift_name,
          start_time: shiftForm.start_time,
          end_time: shiftForm.end_time,
          shift_date: shiftForm.shift_date,
          assigned_caretaker_ids: shiftForm.caretaker_ids.join(','),
          assigned_caretaker_names:
            selectedCaretakerNames || caretakersList[0]?.full_name || 'Duty Caretaker',
          assigned_resident_codes:
            shiftForm.resident_codes.join(', ') || 'All Active Residents',
          notes: shiftForm.notes
        })
      });
      notify('success', `Created ${shiftForm.shift_name} shift for ${shiftForm.shift_date}`);
      setShowShiftModal(false);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleSavePrescription = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify(prescriptionForm)
      });
      notify('success', 'Prescription recorded & daily schedule generated');
      setShowPrescriptionModal(false);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/inventory/batches', {
        method: 'POST',
        body: JSON.stringify(batchForm)
      });
      notify('success', `Stock batch ${batchForm.batch_number} added to inventory`);
      setShowBatchModal(false);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handlePreviewCsv = async () => {
    if (!csvRawText.trim()) {
      notify('error', 'Please upload a CSV file or paste CSV lines first');
      return;
    }
    try {
      const lines = csvRawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const header = lines[0].toLowerCase().includes('medicine_name') ? 1 : 0;
      const parsedRows = lines.slice(header).map((line, idx) => {
        const cols = line.split(',').map((c) => c.trim());
        return {
          rowNumber: idx + 1,
          medicine_name: cols[0] || '',
          batch_number: cols[1] || '',
          manufacturing_date: cols[2] || data.selectedDate,
          expiry_date: cols[3] || '',
          quantity: Number(cols[4] || 0),
          supplier_name: cols[5] || 'Belagavi Jan Aushadhi Kendra'
        };
      });
      const res = await apiFetch('/api/inventory/csv-preview', {
        method: 'POST',
        body: JSON.stringify({ rows: parsedRows })
      });
      setCsvPreviewData(res);
      setCsvEditableRows(res.results);
      setCsvImportSummary(null);
      notify('info', `Validated ${res.summary.total} CSV rows`);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleRevalidateEditedCsv = async () => {
    try {
      const cleaned = csvEditableRows.map((r, idx) => ({
        rowNumber: idx + 1,
        medicine_name: r.medicine_name,
        batch_number: r.batch_number,
        manufacturing_date: r.manufacturing_date,
        expiry_date: r.expiry_date,
        quantity: Number(r.quantity),
        supplier_name: r.supplier_name
      }));
      const res = await apiFetch('/api/inventory/csv-preview', {
        method: 'POST',
        body: JSON.stringify({ rows: cleaned })
      });
      setCsvPreviewData(res);
      setCsvEditableRows(res.results);
      notify('info', `Re-validated rows: ${res.summary.valid} valid`);
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleConfirmCsvImport = async () => {
    try {
      const res = await apiFetch('/api/inventory/csv-confirm', {
        method: 'POST',
        body: JSON.stringify({ rows: csvEditableRows })
      });
      setCsvImportSummary(res.importSummary);
      setShowCsvConfirmDialog(false);
      notify('success', `Imported ${res.importSummary.imported} stock batches into inventory`);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message);
    }
  };

  const handleBarcodeLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcodeQuery.trim()) return;
    try {
      const res: BarcodeLookupResponse = await apiFetch(
        `/api/medicines/barcode/${encodeURIComponent(barcodeQuery.trim())}`
      );
      setBarcodeResult(res);
      notify(
        'success',
        `Identified ${res.medicine.name}${
          res.matchedBatch ? ` (Batch ${res.matchedBatch.batch_number})` : ''
        }`
      );
    } catch (err: any) {
      setBarcodeResult(null);
      notify('info', err.message || `No medicine found for barcode ${barcodeQuery}`);
    }
  };

  // Google Sheets handlers
  const handleGoogleLogin = async (): Promise<string | null> => {
    try {
      const session = await googleSignIn();
      if (session?.accessToken) {
        setGoogleUserEmail(session.email);
        setGoogleTokenState(session.accessToken);
        notify('success', `Signed in with Google Workspace (${session.email})`);
        return session.accessToken;
      }
      return null;
    } catch (err: any) {
      notify('error', err.message || 'Google sign-in failed');
      return null;
    }
  };

  const handlePullFromGoogleSheets = async (customSheetId?: string) => {
    const cleanSheetId = normalizeSpreadsheetId(
      customSheetId || connectSheetIdInput || data.sheetsStatus?.spreadsheetId || ''
    );
    if (!cleanSheetId) {
      notify('error', 'Please enter a valid Google Spreadsheet ID first.');
      return;
    }

    setIsSyncingSheets(true);
    try {
      const token = googleTokenState || getAccessToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await apiFetch('/api/sheets/sync-pull', {
        method: 'POST',
        headers,
        body: JSON.stringify({ spreadsheetId: cleanSheetId })
      });
      const summary = res?.importedSummary;
      await onRefresh();
      if (summary) {
        notify(
          'success',
          `Synced from Google Sheet: ${summary.residentsImported} resident(s), ${summary.caretakersImported ?? 0} caretaker(s), ${summary.medicinesImported} medicine(s)`
        );
      } else {
        notify('success', `Pulled latest records from Google Sheet (${cleanSheetId})`);
      }
    } catch (err: any) {
      notify('error', err.message || 'Failed to fetch records from Google Sheet');
    } finally {
      setIsSyncingSheets(false);
    }
  };

  const handlePrintAdminReport = () => {
    window.print();
  };

  const executeGoogleSheetsAction = async (
    mode: 'create' | 'recreate' | 'disconnect' | 'connect' | 'push' | 'autosync'
  ) => {
    setSheetsConfirmModal(null);
    const cleanSheetId = normalizeSpreadsheetId(
      connectSheetIdInput || data.sheetsStatus?.spreadsheetId || ''
    );

    if (mode === 'disconnect') {
      setIsSyncingSheets(true);
      try {
        await apiFetch('/api/sheets/disconnect', { method: 'POST' });
        onSetAutoSyncEnabled?.(false);
        setConnectSheetIdInput('');
        notify('info', 'Disconnected previous Google Sheet. Your local records are safe.');
        await onRefresh();
      } catch (err: any) {
        notify('error', err.message || 'Failed to disconnect Google Sheet');
      } finally {
        setIsSyncingSheets(false);
      }
      return;
    }

    if ((mode === 'push' || mode === 'autosync' || mode === 'connect') && !cleanSheetId) {
      notify('error', 'No Google Sheet is connected yet. Create a fresh spreadsheet or paste a Sheet ID first.');
      return;
    }

    // If connecting an existing sheet, pull existing records first even if OAuth popup isn't completed yet
    let token = googleTokenState || getAccessToken();
    if (!token && mode !== 'connect') {
      notify('info', 'Opening Google Sign-In to authorize Google Sheets write sync...');
      token = await handleGoogleLogin();
      if (!token) {
        return;
      }
    }

    if (mode === 'autosync') {
      onSetAutoSyncEnabled?.(true);
      notify('success', `Auto-sync enabled — pushing live edits to Google Sheet (${cleanSheetId})`);
      return;
    }

    setIsSyncingSheets(true);
    try {
      if (mode === 'create') {
        const res = await apiFetch('/api/sheets/create-and-sync', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.sheetsStatus?.spreadsheetId) {
          setConnectSheetIdInput(normalizeSpreadsheetId(res.sheetsStatus.spreadsheetId));
        }
        onSetAutoSyncEnabled?.(true);
        const pushed = res?.pushedSummary;
        notify(
          'success',
          pushed
            ? `Created fresh 15-tab Google Sheet & synced ${pushed.residentsPushed} resident(s), ${pushed.caretakersPushed} caretaker(s), and ${pushed.medicinesPushed} medicine(s). Auto-Sync is now ON.`
            : 'Created fresh 15-tab Google Spreadsheet. Auto-Sync is now ON.'
        );
      } else if (mode === 'recreate') {
        const res = await apiFetch('/api/sheets/delete-and-recreate', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.sheetsStatus?.spreadsheetId) {
          setConnectSheetIdInput(normalizeSpreadsheetId(res.sheetsStatus.spreadsheetId));
        }
        onSetAutoSyncEnabled?.(true);
        const oldInfo = res?.oldSheetTrashed
          ? 'Old sheet moved to Trash. '
          : res?.oldSheetNote
          ? `${res.oldSheetNote} `
          : '';
        notify('success', `${oldInfo}Created fresh 15-tab Google Sheet & synced all live data. Auto-Sync is now ON.`);
      } else if (mode === 'connect') {
        setConnectSheetIdInput(cleanSheetId);
        const headers: Record<string, string> = {};
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const res = await apiFetch('/api/sheets/connect-existing', {
          method: 'POST',
          headers,
          body: JSON.stringify({ spreadsheetId: cleanSheetId })
        });
        const imp = res?.importedSummary;
        const pushed = res?.pushedSummary;
        if (pushed) {
          notify(
            'success',
            `Connected & pushed ${pushed.residentsPushed} resident(s), ${pushed.caretakersPushed} caretaker(s), and ${pushed.medicinesPushed} medicine(s) to ${cleanSheetId}`
          );
        } else if (imp) {
          notify(
            'success',
            `Connected & fetched ${imp.residentsImported} resident(s) and ${imp.caretakersImported ?? 0} caretaker(s) from ${cleanSheetId}`
          );
        } else {
          notify('success', `Connected & synchronized all 15 sheets to ${cleanSheetId}`);
        }
      } else {
        const res = await apiFetch('/api/sheets/sync-push', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({ spreadsheetId: cleanSheetId })
        });
        const pushed = res?.pushedSummary;
        notify(
          'success',
          pushed
            ? `Pushed ${pushed.residentsPushed} resident(s), ${pushed.caretakersPushed} caretaker(s), ${pushed.medicinesPushed} medicine(s), and ${pushed.prescriptionsPushed} prescription(s) across ${pushed.tabsUpdated} tabs`
            : 'Pushed live database records to all 15 Google Sheets tabs'
        );
      }
      await onRefresh();
    } catch (err: any) {
      const message = String(err?.message || 'Google Sheets sync failed');
      const lower = message.toLowerCase();
      if (
        lower.includes('expired') ||
        lower.includes('invalid authentication') ||
        lower.includes('insufficient authentication scopes') ||
        lower.includes('missing google sheets edit permission')
      ) {
        await logoutGoogle();
        setGoogleUserEmail(null);
        setGoogleTokenState(null);
      }
      notify('error', message);
    } finally {
      setIsSyncingSheets(false);
    }
  };

  // Radial Completion Ring Helper
  const completionPct = data.kpis.adherencePercent || 0;
  const ringRadius = 54;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (completionPct / 100) * ringCircumference;

  // Slot-based daily completion breakdown from actual schedules
  const slotBreakdown = useMemo(() => {
    const slots: Array<'Morning' | 'Afternoon' | 'Evening' | 'Night'> = [
      'Morning',
      'Afternoon',
      'Evening',
      'Night'
    ];
    return slots.map((slot) => {
      const items = data.schedules.filter((s) => s.slot === slot);
      const given = items.filter((s) => s.status === 'GIVEN').length;
      const pct = items.length > 0 ? Math.round((given / items.length) * 100) : 0;
      return { slot, total: items.length, given, pct };
    });
  }, [data.schedules]);

  return (
    <div className="space-y-6">
      {/* PRINT-ONLY CLINICAL MASTHEAD FOR HARD-COPY REPORTS */}
      <div className="print-only pb-4 mb-4 border-b-2 border-slate-900">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
              Anand Yatri Old Age Home • Belagavi, Karnataka
            </div>
            <h1 className="text-2xl font-bold text-slate-900">
              MediCare Clinical Adherence &amp; Medicine Inventory Status Report
            </h1>
          </div>
          <div className="text-right text-xs text-slate-600 tabular-nums">
            <div>Report Date: {data.selectedDate}</div>
            <div>Active Residents: {data.kpis.totalResidents}</div>
            <div>Overall Adherence: {data.kpis.adherencePercent}%</div>
          </div>
        </div>
      </div>

      {/* SUB-NAVIGATION BAR + ADMIN PRINT / SYNC TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2.5 rounded-2xl border border-slate-200/80 shadow-xs no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'overview', label: 'Dashboard & Analytics', icon: Activity },
            { id: 'residents', label: 'Residents & QR ID', icon: Users },
            { id: 'shifts', label: 'Shifts & Caretakers', icon: UserCheck },
            { id: 'medicines', label: 'Prescriptions & Reviews', icon: Pill },
            { id: 'inventory', label: 'Inventory & CSV Import', icon: Package },
            { id: 'reorders', label: 'Reorders & Forecasting', icon: RefreshCw },
            { id: 'safety', label: 'Safety & Geofencing', icon: MapPin },
            { id: 'sheets', label: 'Google Sheets (15 Tabs)', icon: FileSpreadsheet }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as AdminTab)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pr-1">
          <button
            type="button"
            disabled={isSyncingSheets}
            onClick={() => handlePullFromGoogleSheets()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 text-[#0F766E] border border-teal-200/80 text-xs font-semibold hover:bg-teal-100 transition whitespace-nowrap shrink-0 disabled:opacity-50"
            title="Fetch residents, caretakers, medicines, and prescriptions from the connected Google Sheet"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
            <span>{isSyncingSheets ? 'Syncing Sheet...' : 'Sync from Google Sheet'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintAdminReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition whitespace-nowrap shrink-0"
            title="Print a hard copy of the current clinical report and medicine inventory status"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report / Inventory</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          TAB 1: OVERVIEW & ANALYTICS
         ===================================================================== */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Empty Database Onboarding Banner when 0 Residents */}
          {data.residents.length === 0 && (
            <div className="bg-white rounded-3xl border border-teal-200 p-6 md:p-8 shadow-xs no-print">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="space-y-2 max-w-2xl">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
                    Clean Production Database Initialized
                  </div>
                  <h2 className="text-2xl font-bold text-slate-900">
                    Welcome to MediCare — Anand Yatri Old Age Home
                  </h2>
                  <p className="text-slate-600 text-sm leading-relaxed">
                    Your database starts completely clean with zero mock residents or fake
                    schedules. Fetch existing records from your connected Google Sheet, or add your
                    caretakers, enroll residents, and import medicine stock batches.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={() => handlePullFromGoogleSheets()}
                    disabled={isSyncingSheets}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white font-medium text-sm hover:bg-teal-800 transition whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-4 h-4 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                    Fetch Residents from Google Sheet
                  </button>
                  <button
                    onClick={() => {
                      setEditingResident(null);
                      setShowResidentModal(true);
                    }}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-50 text-[#0F766E] border border-teal-200 font-medium text-sm hover:bg-teal-100 transition whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Add First Resident
                  </button>
                  <button
                    onClick={() => setShowCaretakerModal(true)}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] text-white font-medium text-sm hover:bg-sky-700 transition whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Add Caretaker
                  </button>
                  <button
                    onClick={() => setActiveTab('inventory')}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-800 font-medium text-sm hover:bg-slate-200 transition whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-4 h-4" />
                    Import Stock CSV
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Top Fitness-Inspired Wellness Ring + KPI Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Radial Medication Adherence Ring Card */}
            <div className="lg:col-span-4 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Daily Adherence Ring
                  </span>
                  <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                    Today’s Dose Completion
                  </h3>
                </div>
                <button
                  onClick={() =>
                    onOpenAiAssistant(
                      'Summarize today’s medication adherence, missed doses, and stock risks.'
                    )
                  }
                  className="p-2 rounded-xl bg-teal-50 text-[#0F766E] hover:bg-teal-100 transition"
                  title="Ask Gemini Clinical Assistant"
                >
                  <Sparkles className="w-4 h-4" />
                </button>
              </div>

              <div className="my-6 flex items-center gap-6">
                <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
                  <svg className="w-32 h-32 -rotate-90" viewBox="0 0 128 128">
                    <circle
                      cx="64"
                      cy="64"
                      r={ringRadius}
                      stroke="#F1F5F9"
                      strokeWidth="12"
                      fill="transparent"
                    />
                    <circle
                      cx="64"
                      cy="64"
                      r={ringRadius}
                      stroke="#0F766E"
                      strokeWidth="12"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      strokeLinecap="round"
                      fill="transparent"
                      className="transition-all duration-700"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold text-slate-900 tabular-nums">
                      {completionPct}%
                    </span>
                    <span className="text-[11px] text-slate-500">Completed</span>
                  </div>
                </div>

                <div className="space-y-2.5 flex-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-500">Scheduled</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {data.kpis.scheduledToday}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-emerald-700">Given</span>
                    <span className="font-semibold text-emerald-700 tabular-nums">
                      {data.kpis.dosesGiven}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-amber-700">Pending</span>
                    <span className="font-semibold text-amber-700 tabular-nums">
                      {data.kpis.dosesPending}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-red-700">Missed / Refused</span>
                    <span className="font-semibold text-red-700 tabular-nums">
                      {data.kpis.dosesMissedOrRefused}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>Date: {data.selectedDate}</span>
                <button
                  onClick={() => setActiveTab('medicines')}
                  className="font-semibold text-[#0F766E] hover:underline"
                >
                  Manage Schedules →
                </button>
              </div>
            </div>

            {/* 8 KPI Metric Cards */}
            <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Active Residents</span>
                <div className="text-3xl font-bold text-slate-900 tabular-nums my-2">
                  {data.kpis.totalResidents}
                </div>
                <button
                  onClick={() => setActiveTab('residents')}
                  className="text-xs font-medium text-[#0F766E] hover:underline text-left"
                >
                  View Directory →
                </button>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Active Caretakers</span>
                <div className="text-3xl font-bold text-slate-900 tabular-nums my-2">
                  {data.kpis.totalCaretakers}
                </div>
                <button
                  onClick={() => setActiveTab('shifts')}
                  className="text-xs font-medium text-[#0284C7] hover:underline text-left"
                >
                  Shifts & Staff →
                </button>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Missed Doses Today</span>
                <div
                  className={`text-3xl font-bold tabular-nums my-2 ${
                    data.kpis.dosesMissed > 0 ? 'text-[#DC2626]' : 'text-slate-900'
                  }`}
                >
                  {data.kpis.dosesMissed}
                </div>
                <span className="text-xs text-slate-500">
                  {data.kpis.dosesRefused} refused today
                </span>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Low-Stock Medicines</span>
                <div
                  className={`text-3xl font-bold tabular-nums my-2 ${
                    data.kpis.lowStockCount > 0 ? 'text-[#D97706]' : 'text-slate-900'
                  }`}
                >
                  {data.kpis.lowStockCount}
                </div>
                <button
                  onClick={() => setActiveTab('inventory')}
                  className="text-xs font-medium text-[#D97706] hover:underline text-left"
                >
                  Check Stock →
                </button>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Expiring / Expired</span>
                <div
                  className={`text-3xl font-bold tabular-nums my-2 ${
                    data.kpis.expiringSoonCount > 0 ? 'text-[#DC2626]' : 'text-slate-900'
                  }`}
                >
                  {data.kpis.expiringSoonCount}
                </div>
                <span className="text-xs text-slate-500">
                  {data.batches.filter((b) => b.batch_status === 'EXPIRED').length} expired batches
                </span>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Pending Reorders</span>
                <div className="text-3xl font-bold text-slate-900 tabular-nums my-2">
                  {
                    data.reorders.filter((r) => r.approval_status === 'Awaiting Approval')
                      .length
                  }
                </div>
                <button
                  onClick={() => setActiveTab('reorders')}
                  className="text-xs font-medium text-[#0F766E] hover:underline text-left"
                >
                  Review Requests →
                </button>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Rx Reviews Due</span>
                <div
                  className={`text-3xl font-bold tabular-nums my-2 ${
                    data.kpis.reviewsDueCount > 0 ? 'text-[#D97706]' : 'text-slate-900'
                  }`}
                >
                  {data.kpis.reviewsDueCount}
                </div>
                <button
                  onClick={() => setActiveTab('medicines')}
                  className="text-xs font-medium text-[#0284C7] hover:underline text-left"
                >
                  Doctor Reviews →
                </button>
              </div>

              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col justify-between">
                <span className="text-xs font-medium text-slate-500">Active Shifts</span>
                <div className="text-3xl font-bold text-slate-900 tabular-nums my-2">
                  {data.shifts.length}
                </div>
                <span className="text-xs text-slate-500">
                  {data.kpis.openAssistanceCount} open SOS alerts
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Charts Row 1: Slot Completion Graph + Inventory Stock Levels */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Daily Slot Completion & Adherence Graph */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Daily Medication Completion by Shift Slot
                  </h3>
                  <p className="text-xs text-slate-500">
                    Morning, Afternoon, Evening & Night dose adherence from live records
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#0F766E] tabular-nums">
                  {data.selectedDate}
                </span>
              </div>

              {data.schedules.length === 0 ? (
                <div className="h-52 flex flex-col items-center justify-center text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 p-6">
                  <Activity className="w-8 h-8 text-slate-400 mb-2" />
                  <p className="text-sm font-medium text-slate-700">
                    No medication schedules recorded yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Add a resident and prescription to begin tracking daily adherence.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-4 items-end h-48 pt-4 px-4">
                  {slotBreakdown.map((sb) => (
                    <div
                      key={sb.slot}
                      className="flex flex-col items-center gap-2 h-full justify-end"
                    >
                      <span className="text-xs font-bold text-slate-700 tabular-nums">
                        {sb.total > 0 ? `${sb.pct}%` : '0%'}
                      </span>
                      <div className="w-full max-w-[48px] bg-slate-100 rounded-t-2xl h-32 flex items-end overflow-hidden">
                        <div
                          style={{
                            height: `${Math.max(sb.pct, sb.total > 0 ? 10 : 0)}%`
                          }}
                          className="w-full bg-gradient-to-t from-[#0F766E] to-[#10B981] rounded-t-2xl transition-all duration-500"
                        />
                      </div>
                      <div className="text-center">
                        <div className="text-xs font-semibold text-slate-800">{sb.slot}</div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {sb.given}/{sb.total}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Medicine Consumption & Stock Levels Graph */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Medicine Consumption & Usable Stock Levels
                  </h3>
                  <p className="text-xs text-slate-500">
                    Daily burn rate vs usable non-expired inventory
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab('inventory')}
                  className="text-xs font-semibold text-[#0284C7] hover:underline"
                >
                  Full Inventory →
                </button>
              </div>

              {data.inventory.length > 0 ? (
                <div className="space-y-3">
                  {data.inventory.slice(0, 5).map((item) => {
                    const maxVal = Math.max(
                      item.available_quantity,
                      item.min_stock_level * 2,
                      50
                    );
                    const widthPct = Math.min(
                      100,
                      Math.round((item.available_quantity / maxVal) * 100)
                    );
                    return (
                      <div key={item.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">
                            {item.medicine_name}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            Est. {item.estimated_days_remaining}d left | Stock:{' '}
                            <strong
                              className={
                                item.is_low_stock ? 'text-amber-700' : 'text-emerald-700'
                              }
                            >
                              {item.available_quantity}
                            </strong>
                          </span>
                        </div>
                        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${widthPct}%` }}
                            className={`h-full rounded-full ${
                              item.is_low_stock ? 'bg-[#D97706]' : 'bg-[#0F766E]'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="h-52 flex flex-col items-center justify-center text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 p-6">
                  <Package className="w-8 h-8 text-slate-400 mb-2" />
                  <p className="text-sm font-medium text-slate-700">
                    No medicine stock batches registered yet
                  </p>
                  <button
                    onClick={() => setActiveTab('inventory')}
                    className="mt-2 text-xs font-semibold text-[#0F766E] hover:underline"
                  >
                    + Import CSV or Add First Stock Batch
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* NEW RECHARTS VISUAL COMPONENT: Resident Overview Dashboard */}
          <ResidentOverviewDashboard
            residents={data.residents}
            schedules={data.schedules}
            selectedDate={data.selectedDate}
            isPullingSheets={isSyncingSheets}
            onPullFromGoogleSheets={() => handlePullFromGoogleSheets()}
            onSelectResident={(residentCode) => {
              setSelectedResidentCode(residentCode);
              setActiveTab('residents');
            }}
            onPrintReport={handlePrintAdminReport}
          />

          {/* VISUAL COMPONENT: Resident Medication Adherence Score & Missed/Refused Pattern Monitor */}
          <ResidentAdherenceAnalytics
            residents={data.residents}
            schedules={data.schedules}
            onSelectResident={(residentCode) => {
              setSelectedResidentCode(residentCode);
              setActiveTab('residents');
            }}
            onAskAiPatternAnalysis={(prompt) => onOpenAiAssistant(prompt)}
          />

          {/* Interactive Charts Row 2: Resident-Wise Adherence + Upcoming Expiry Timeline + Recent Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Resident-Wise Adherence Tracking */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
              <h3 className="text-base font-bold text-slate-900 mb-1">
                Resident-Wise Adherence Summary
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Individual completion rates from actual recorded doses
              </p>
              {data.residents.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No residents enrolled yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.residents.map((r) => (
                    <div
                      key={r.resident_code}
                      onClick={() => {
                        setSelectedResidentCode(r.resident_code);
                        setActiveTab('residents');
                      }}
                      className="p-3 rounded-2xl bg-slate-50 hover:bg-teal-50/50 cursor-pointer transition flex items-center justify-between"
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{r.full_name}</div>
                        <div className="text-xs text-slate-500">
                          Room {r.room_number} • {r.given_count || 0} doses given
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold tabular-nums text-[#0F766E]">
                          {r.adherence_score ?? 0}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Upcoming Expiry Timeline */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
              <h3 className="text-base font-bold text-slate-900 mb-1">
                Upcoming Batch Expiry Timeline
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Earliest expiring medicine batches in storage
              </p>
              {data.batches.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No stock batches available.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.batches.slice(0, 5).map((b) => (
                    <div
                      key={b.id}
                      className="p-3 rounded-2xl bg-slate-50 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{b.medicine_name}</div>
                        <div className="text-slate-500">
                          Batch {b.batch_number} • Qty: {b.quantity}
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className={`font-bold tabular-nums ${
                            b.batch_status === 'EXPIRED'
                              ? 'text-red-700'
                              : b.batch_status === 'EXPIRING_SOON'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {b.expiry_date}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {b.days_until_expiry < 0
                            ? `Expired ${Math.abs(b.days_until_expiry)}d ago`
                            : `In ${b.days_until_expiry} days`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Activity & Audit Timeline */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs">
              <h3 className="text-base font-bold text-slate-900 mb-1">Recent Clinical Activity</h3>
              <p className="text-xs text-slate-500 mb-4">
                Live audit trail of actions across Anand Yatri Home
              </p>
              {data.auditLogs.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No recent activity logged yet.
                </div>
              ) : (
                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {data.auditLogs.slice(0, 8).map((log) => (
                    <div
                      key={log.id}
                      className="text-xs border-b border-slate-100 pb-2.5 last:border-none"
                    >
                      <div className="flex items-center justify-between text-slate-400">
                        <span className="font-semibold text-slate-700">{log.user_name}</span>
                        <span className="tabular-nums">{log.timestamp}</span>
                      </div>
                      <p className="text-slate-600 mt-0.5">{log.details}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: RESIDENTS, QR BADGES & CLINICAL REPORTS
         ===================================================================== */}
      {activeTab === 'residents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Resident List */}
          <div className="lg:col-span-4 bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Residents Directory</h3>
                <p className="text-xs text-slate-500">{data.residents.length} total records</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isSyncingSheets}
                  onClick={() => handlePullFromGoogleSheets()}
                  className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-teal-50 text-[#0F766E] border border-teal-200 text-xs font-semibold hover:bg-teal-100 transition whitespace-nowrap shrink-0"
                  title="Pull existing residents from Google Sheet"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                  <span>Sync Sheet</span>
                </button>
                <button
                  onClick={() => {
                    setEditingResident(null);
                    setResidentForm({
                      full_name: '',
                      age: 72,
                      gender: 'Female',
                      room_number: 'A-101',
                      emergency_contact: '+91 98450 11223',
                      family_email: '',
                      medical_info: 'Hypertension',
                      allergies: 'None known',
                      assigned_caretaker_id: caretakersList[0]?.id
                        ? String(caretakersList[0].id)
                        : '',
                      geofence_consent: false
                    });
                    setShowResidentModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-teal-800 transition whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add Resident
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={residentSearch}
                onChange={(e) => setResidentSearch(e.target.value)}
                placeholder="Search name, room, ID or QR token..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {filteredResidents.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">No residents found</p>
                <p className="text-xs text-slate-500">
                  Click “Add Resident” above to enroll a resident and generate their QR badge.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                {filteredResidents.map((r) => {
                  const isSelected = selectedResident?.resident_code === r.resident_code;
                  return (
                    <div
                      key={r.resident_code}
                      onClick={() => setSelectedResidentCode(r.resident_code)}
                      className={`p-3.5 rounded-2xl cursor-pointer transition border ${
                        isSelected
                          ? 'bg-teal-50/70 border-[#0F766E]'
                          : 'bg-slate-50/70 border-transparent hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-bold text-sm text-slate-900">{r.full_name}</div>
                          <div className="text-xs text-slate-500">
                            {r.resident_code} • Room {r.room_number} ({r.age} yrs)
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setQrModalResident(r);
                          }}
                          className="p-2 rounded-xl bg-white border border-slate-200 text-[#0F766E] hover:bg-teal-50"
                          title="View & Print QR Code"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Selected Resident Clinical Dossier */}
          <div className="lg:col-span-8 space-y-6">
            {!selectedResident ? (
              <div className="bg-white rounded-3xl p-12 border border-slate-200/80 text-center space-y-3">
                <QrCode className="w-10 h-10 text-slate-300 mx-auto" />
                <h3 className="text-lg font-bold text-slate-800">No Resident Selected</h3>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Add a resident on the left to view their clinical profile, printable QR ID card,
                  adherence score, doctor visit report, and medication reconciliation tools.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
                        {selectedResident.resident_code}
                      </span>
                      <span className="text-xs text-slate-400">•</span>
                      <span className="text-xs font-mono text-slate-500">
                        QR: {selectedResident.qr_token}
                      </span>
                    </div>
                    <h2 className="text-2xl font-bold text-slate-900 mt-0.5">
                      {selectedResident.full_name}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Room {selectedResident.room_number} • Age {selectedResident.age} (
                      {selectedResident.gender}) • Caretaker:{' '}
                      {selectedResident.caretaker_name || 'Unassigned'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setQrModalResident(selectedResident)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 text-[#0F766E] text-xs font-semibold hover:bg-teal-100"
                    >
                      <QrCode className="w-4 h-4" />
                      QR Badge
                    </button>
                    <button
                      onClick={() => {
                        setEditingResident(selectedResident);
                        setResidentForm({
                          full_name: selectedResident.full_name,
                          age: selectedResident.age,
                          gender: selectedResident.gender,
                          room_number: selectedResident.room_number,
                          emergency_contact: selectedResident.emergency_contact,
                          family_email: selectedResident.family_email || '',
                          medical_info: selectedResident.medical_info,
                          allergies: selectedResident.allergies,
                          assigned_caretaker_id: selectedResident.assigned_caretaker_id
                            ? String(selectedResident.assigned_caretaker_id)
                            : '',
                          geofence_consent: selectedResident.geofence_consent === 1
                        });
                        setShowResidentModal(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      onClick={() => {
                        setPrescriptionForm((prev) => ({
                          ...prev,
                          resident_code: selectedResident.resident_code
                        }));
                        setShowPrescriptionModal(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-teal-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Prescribe Medicine
                    </button>
                    <button
                      onClick={() => setConfirmDeactivateResident(selectedResident)}
                      className="p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100"
                      title="Deactivate / Reactivate Resident"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Medical Summary Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-3.5 rounded-2xl bg-slate-50">
                    <span className="text-[11px] font-semibold uppercase text-slate-400">
                      Medical Conditions
                    </span>
                    <p className="text-xs font-semibold text-slate-800 mt-1">
                      {selectedResident.medical_info || 'None specified'}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-red-50/60">
                    <span className="text-[11px] font-semibold uppercase text-red-500">
                      Known Allergies
                    </span>
                    <p className="text-xs font-bold text-red-700 mt-1">
                      {selectedResident.allergies || 'No known allergies'}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50">
                    <span className="text-[11px] font-semibold uppercase text-slate-400">
                      Emergency Contact
                    </span>
                    <p className="text-xs font-semibold text-slate-800 mt-1">
                      {selectedResident.emergency_contact}
                    </p>
                  </div>
                </div>

                {/* Dossier Sub-Tabs */}
                <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3">
                  {[
                    { id: 'schedule', label: 'Active Prescriptions & Today’s Doses' },
                    { id: 'timeline', label: 'Digital Health Timeline' },
                    { id: 'doctor_prep', label: 'Doctor Visit Prep' },
                    { id: 'reconciliation', label: 'Medication Reconciliation' },
                    { id: 'family_report', label: 'Family Update Report' }
                  ].map((st) => (
                    <button
                      key={st.id}
                      onClick={() => setResidentSubTab(st.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                        residentSubTab === st.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* Sub-tab 1: Schedule & Prescriptions */}
                {residentSubTab === 'schedule' && (
                  <div className="space-y-4">
                    <h4 className="text-sm font-bold text-slate-900">Active Prescriptions</h4>
                    {data.prescriptions.filter(
                      (p) => p.resident_code === selectedResident.resident_code
                    ).length === 0 ? (
                      <p className="text-xs text-slate-500 py-4">
                        No prescriptions assigned to {selectedResident.full_name} yet.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {data.prescriptions
                          .filter((p) => p.resident_code === selectedResident.resident_code)
                          .map((p) => (
                            <div
                              key={p.id}
                              className="p-3.5 rounded-2xl border border-slate-200/80 flex items-center justify-between text-xs"
                            >
                              <div>
                                <div className="font-bold text-slate-900">
                                  {p.medicine_name} — {p.dosage}
                                </div>
                                <div className="text-slate-500 mt-0.5">
                                  {p.frequency} • {p.special_instructions} • Timings:{' '}
                                  {p.scheduled_timings}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="font-semibold text-slate-700">
                                  {p.doctor_name}
                                </div>
                                <div className="text-slate-400">Review: {p.review_date}</div>
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Sub-tab 2: Digital Health Timeline */}
                {residentSubTab === 'timeline' && (
                  <div className="space-y-3">
                    <h4 className="text-sm font-bold text-slate-900">
                      Chronological Health & Medication Timeline
                    </h4>
                    {data.schedules.filter(
                      (s) => s.resident_code === selectedResident.resident_code
                    ).length === 0 ? (
                      <p className="text-xs text-slate-500 py-4">
                        No dose administrations or clinical incidents recorded yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {data.schedules
                          .filter((s) => s.resident_code === selectedResident.resident_code)
                          .map((s) => (
                            <div
                              key={s.id}
                              className="p-3 rounded-2xl bg-slate-50 flex items-center justify-between text-xs"
                            >
                              <div>
                                <span className="font-bold text-slate-900">
                                  {s.scheduled_time} — {s.medicine_name} ({s.dosage})
                                </span>
                                <p className="text-slate-500 mt-0.5">
                                  Status: <strong>{s.status}</strong>{' '}
                                  {s.caretaker_name ? `by ${s.caretaker_name}` : ''}{' '}
                                  {s.notes ? `• Note: ${s.notes}` : ''}
                                </p>
                              </div>
                              <span className="text-slate-400 tabular-nums">
                                {s.administered_at || s.scheduled_date}
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Sub-tab 3: Doctor Visit Preparation */}
                {residentSubTab === 'doctor_prep' && (
                  <div className="space-y-4 bg-slate-50 p-5 rounded-2xl">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          Doctor Consultation Summary Sheet
                        </h4>
                        <p className="text-xs text-slate-500">
                          Clinical adherence and incident overview for physician review
                        </p>
                      </div>
                      <button
                        onClick={() => window.print()}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print Summary
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div className="bg-white p-3 rounded-xl">
                        <span className="text-slate-400">Active Prescriptions</span>
                        <div className="text-lg font-bold text-slate-900 tabular-nums">
                          {
                            data.prescriptions.filter(
                              (p) =>
                                p.resident_code === selectedResident.resident_code &&
                                p.active === 1
                            ).length
                          }
                        </div>
                      </div>
                      <div className="bg-white p-3 rounded-xl">
                        <span className="text-slate-400">Missed / Refused Today</span>
                        <div className="text-lg font-bold text-red-600 tabular-nums">
                          {
                            data.schedules.filter(
                              (s) =>
                                s.resident_code === selectedResident.resident_code &&
                                (s.status === 'MISSED' || s.status === 'REFUSED')
                            ).length
                          }
                        </div>
                      </div>
                      <div className="bg-white p-3 rounded-xl">
                        <span className="text-slate-400">Logged Incidents</span>
                        <div className="text-lg font-bold text-amber-600 tabular-nums">
                          {
                            data.incidents.filter(
                              (i) => i.resident_code === selectedResident.resident_code
                            ).length
                          }
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Sub-tab 4: Medication Reconciliation Tool */}
                {residentSubTab === 'reconciliation' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          Post-Hospital / Doctor Visit Medication Reconciliation
                        </h4>
                        <p className="text-xs text-slate-500">
                          Compare current home prescriptions with updated discharge orders
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          setReconciliationRows((prev) => [
                            ...prev,
                            {
                              medicine_name: 'New Prescribed Medicine',
                              dosage: '1 Tablet (10mg)',
                              frequency: 'Once Daily',
                              route: 'Oral'
                            }
                          ])
                        }
                        className="px-3 py-1.5 rounded-xl bg-teal-50 text-[#0F766E] text-xs font-semibold"
                      >
                        + Add Updated Order Row
                      </button>
                    </div>

                    <div className="space-y-2">
                      {reconciliationRows.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-5 gap-2">
                          <input
                            value={row.medicine_name}
                            onChange={(e) => {
                              const copy = [...reconciliationRows];
                              copy[idx].medicine_name = e.target.value;
                              setReconciliationRows(copy);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                            placeholder="Medicine"
                          />
                          <input
                            value={row.dosage}
                            onChange={(e) => {
                              const copy = [...reconciliationRows];
                              copy[idx].dosage = e.target.value;
                              setReconciliationRows(copy);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                            placeholder="Dosage"
                          />
                          <input
                            value={row.frequency}
                            onChange={(e) => {
                              const copy = [...reconciliationRows];
                              copy[idx].frequency = e.target.value;
                              setReconciliationRows(copy);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                            placeholder="Frequency"
                          />
                          <input
                            value={row.route}
                            onChange={(e) => {
                              const copy = [...reconciliationRows];
                              copy[idx].route = e.target.value;
                              setReconciliationRows(copy);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                            placeholder="Route"
                          />
                          <button
                            onClick={() =>
                              setReconciliationRows(
                                reconciliationRows.filter((_, i) => i !== idx)
                              )
                            }
                            className="text-xs text-red-600 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 space-y-1.5">
                      {compareMedicationReconciliation(
                        data.prescriptions
                          .filter(
                            (p) =>
                              p.resident_code === selectedResident.resident_code && p.active === 1
                          )
                          .map((p) => ({
                            medicine_name: p.medicine_name,
                            dosage: p.dosage,
                            frequency: p.frequency,
                            route: p.route
                          })),
                        reconciliationRows
                      ).map((diff, i) => (
                        <div
                          key={i}
                          className="p-2.5 rounded-xl bg-slate-50 flex items-center justify-between text-xs"
                        >
                          <span className="font-semibold text-slate-900">
                            {diff.medicine_name}
                          </span>
                          <span className="text-slate-600">
                            {diff.currentDetail} → {diff.updatedDetail}
                          </span>
                          <span className="font-bold text-[#0F766E]">{diff.changeType}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sub-tab 5: Family Update Report */}
                {residentSubTab === 'family_report' && (
                  <div className="p-5 rounded-2xl bg-teal-50/50 border border-teal-200/70 space-y-3">
                    <h4 className="text-sm font-bold text-slate-900">
                      Family Wellness & Medication Adherence Summary
                    </h4>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      <strong>Resident:</strong> {selectedResident.full_name} (Room{' '}
                      {selectedResident.room_number})<br />
                      <strong>Emergency Family Contact:</strong>{' '}
                      {selectedResident.emergency_contact}
                      <br />
                      <strong>Overall Adherence Score:</strong>{' '}
                      {selectedResident.adherence_score ?? 0}% ({selectedResident.given_count || 0}{' '}
                      doses administered).
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: SHIFTS & CARETAKERS
         ===================================================================== */}
      {activeTab === 'shifts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Caretakers Directory */}
          <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Caretaker Accounts</h3>
                <p className="text-xs text-slate-500">Registered nursing & care staff</p>
              </div>
              <button
                onClick={openCreateCaretakerModal}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Add Caretaker
              </button>
            </div>

            {caretakersList.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No caretakers registered yet. Click “Add Caretaker” to create a staff login.
              </div>
            ) : (
              <div className="space-y-2.5">
                {caretakersList.map((c) => (
                  <div
                    key={c.id}
                    className="p-3.5 rounded-2xl bg-slate-50 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{c.full_name}</div>
                      <div className="text-slate-500 truncate">
                        {c.username} • {c.phone}
                      </div>
                      <div className="font-semibold text-[#0F766E] mt-0.5">{c.shift}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditCaretakerModal(c)}
                        title={`Edit ${c.full_name}`}
                        aria-label={`Edit ${c.full_name}`}
                        className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-[#0F766E] hover:border-teal-300 transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCaretaker(c)}
                        title={`Delete ${c.full_name}`}
                        aria-label={`Delete ${c.full_name}`}
                        className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-red-600 hover:border-red-300 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Shift Roster Management */}
          <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Morning, Afternoon & Night Shift Roster
                </h3>
                <p className="text-xs text-slate-500">
                  Assign caretakers and residents to structured daily shifts
                </p>
              </div>
              <button
                onClick={() => setShowShiftModal(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                Create Shift
              </button>
            </div>

            {data.shifts.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No shifts scheduled yet. Create a Morning, Afternoon, or Night shift to assign
                caretakers and residents.
              </div>
            ) : (
              <div className="space-y-3">
                {data.shifts.map((shift) => (
                  <div
                    key={shift.id}
                    className="p-4 rounded-2xl border border-slate-200/80 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-slate-900">
                        {shift.shift_name} Shift ({shift.start_time} – {shift.end_time})
                      </span>
                      <span className="text-slate-500 tabular-nums">{shift.shift_date}</span>
                    </div>
                    <div className="text-slate-600">
                      <strong>Assigned Caretakers:</strong> {shift.assigned_caretaker_names}
                    </div>
                    <div className="text-slate-600">
                      <strong>Assigned Residents:</strong> {shift.assigned_resident_codes}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: MEDICINES & PRESCRIPTIONS
         ===================================================================== */}
      {activeTab === 'medicines' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Prescriptions & Doctor Review Reminders
                </h3>
                <p className="text-xs text-slate-500">
                  Manage active resident prescriptions and record doctor review consultations
                </p>
              </div>
              <button
                onClick={() => {
                  setPrescriptionForm((prev) => ({
                    ...prev,
                    resident_code: data.residents[0]?.resident_code || ''
                  }));
                  setShowPrescriptionModal(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                New Prescription
              </button>
            </div>

            {data.reviews.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No prescriptions created yet. Add a resident first, then click “New Prescription”.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3">Resident</th>
                      <th className="py-2.5 px-3">Medicine & Dosage</th>
                      <th className="py-2.5 px-3">Frequency</th>
                      <th className="py-2.5 px-3">Doctor</th>
                      <th className="py-2.5 px-3">Review Date</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.reviews.map((rev) => (
                      <tr key={rev.id}>
                        <td className="py-3 px-3 font-semibold text-slate-900">
                          {rev.resident_name} (Rm {rev.room_number})
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-800">{rev.medicine_name}</div>
                          <div className="text-slate-500">
                            {rev.dosage} • {rev.special_instructions}
                          </div>
                        </td>
                        <td className="py-3 px-3">{rev.frequency}</td>
                        <td className="py-3 px-3">{rev.doctor_name}</td>
                        <td className="py-3 px-3 tabular-nums font-medium">
                          {rev.review_date} ({rev.computed_status})
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            onClick={() => {
                              setReviewDecisionModal(rev);
                              setReviewDecisionForm({
                                discontinue: false,
                                dosage_update: rev.dosage,
                                next_review_date: rev.review_date,
                                next_end_date: rev.course_end_date,
                                doctor_decision_notes: ''
                              });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-teal-50 text-[#0F766E] font-semibold"
                          >
                            Log Doctor Review
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: INVENTORY, CSV BATCH IMPORT & BARCODE
         ===================================================================== */}
      {activeTab === 'inventory' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Stock Batch Import Through CSV
                  </h3>
                  <p className="text-xs text-slate-500">
                    Upload or paste CSV rows (
                    <code>medicine_name,batch_number,mfg_date,expiry_date,quantity,supplier</code>)
                  </p>
                </div>
                <button
                  onClick={() => setShowBatchModal(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  Manual Batch Entry
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  Upload .CSV File
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = (ev) => {
                        setCsvRawText(String(ev.target?.result || ''));
                      };
                      reader.readAsText(file);
                    }}
                  />
                </label>
                <button
                  onClick={() =>
                    setCsvRawText(
                      `medicine_name,batch_number,manufacturing_date,expiry_date,quantity,supplier_name\nAmlodipine 5mg,BATCH-AML-901,2026-06-10,2027-08-15,150,Belagavi Pharma\nMetformin 500mg,BATCH-MET-402,2026-06-01,2027-09-20,200,Karnatak Medicos`
                    )
                  }
                  className="px-3 py-2 rounded-xl bg-teal-50 text-[#0F766E] text-xs font-semibold"
                >
                  Load Sample CSV Template
                </button>
                <button
                  onClick={handlePreviewCsv}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                >
                  Validate & Preview CSV
                </button>
              </div>

              <textarea
                rows={4}
                value={csvRawText}
                onChange={(e) => setCsvRawText(e.target.value)}
                placeholder="medicine_name,batch_number,manufacturing_date,expiry_date,quantity,supplier_name"
                className="w-full p-3 rounded-2xl border border-slate-200 font-mono text-xs focus:outline-none focus:border-[#0F766E]"
              />

              {/* CSV Preview & Inline Validation Table */}
              {csvPreviewData && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-x-3">
                      <span>
                        Total: <strong>{csvPreviewData.summary.total}</strong>
                      </span>
                      <span className="text-emerald-700">
                        Valid: <strong>{csvPreviewData.summary.valid}</strong>
                      </span>
                      <span className="text-amber-700">
                        Duplicate: <strong>{csvPreviewData.summary.duplicate}</strong>
                      </span>
                      <span className="text-red-700">
                        Invalid: <strong>{csvPreviewData.summary.invalid}</strong>
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={handleRevalidateEditedCsv}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-semibold"
                      >
                        Re-validate Edits
                      </button>
                      <button
                        onClick={() => setShowCsvConfirmDialog(true)}
                        disabled={csvPreviewData.summary.valid === 0}
                        className="px-3.5 py-1.5 rounded-lg bg-[#0F766E] text-white font-semibold disabled:opacity-40"
                      >
                        Confirm Import ({csvPreviewData.summary.valid} Valid Rows)
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="p-2">Medicine</th>
                          <th className="p-2">Batch #</th>
                          <th className="p-2">Expiry Date</th>
                          <th className="p-2">Qty</th>
                          <th className="p-2">Validation Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {csvEditableRows.map((row, idx) => (
                          <tr key={idx}>
                            <td className="p-1.5">
                              <input
                                value={row.medicine_name}
                                onChange={(e) => {
                                  const next = [...csvEditableRows];
                                  next[idx].medicine_name = e.target.value;
                                  setCsvEditableRows(next);
                                }}
                                className="w-full px-2 py-1 border border-slate-200 rounded"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                value={row.batch_number}
                                onChange={(e) => {
                                  const next = [...csvEditableRows];
                                  next[idx].batch_number = e.target.value;
                                  setCsvEditableRows(next);
                                }}
                                className="w-full px-2 py-1 border border-slate-200 rounded"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="date"
                                value={row.expiry_date}
                                onChange={(e) => {
                                  const next = [...csvEditableRows];
                                  next[idx].expiry_date = e.target.value;
                                  setCsvEditableRows(next);
                                }}
                                className="px-2 py-1 border border-slate-200 rounded"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                value={row.quantity}
                                onChange={(e) => {
                                  const next = [...csvEditableRows];
                                  next[idx].quantity = Number(e.target.value);
                                  setCsvEditableRows(next);
                                }}
                                className="w-20 px-2 py-1 border border-slate-200 rounded"
                              />
                            </td>
                            <td className="p-1.5">
                              <span
                                className={`font-semibold ${
                                  row.status === 'VALID'
                                    ? 'text-emerald-700'
                                    : row.status === 'DUPLICATE'
                                    ? 'text-amber-700'
                                    : 'text-red-600'
                                }`}
                              >
                                {row.status}
                                {row.errors?.length ? `: ${row.errors.join(', ')}` : ''}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {csvImportSummary && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <strong>CSV Import Complete:</strong> {csvImportSummary.imported} of{' '}
                  {csvImportSummary.total} rows imported ({csvImportSummary.duplicate} duplicates
                  skipped, {csvImportSummary.invalid} invalid rows skipped).
                </div>
              )}
            </div>

            {/* Camera & Barcode Lookup Panel */}
            <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Barcode className="w-5 h-5 text-[#0F766E]" />
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Camera Medicine &amp; Batch Barcode Scanner
                    </h3>
                    <p className="text-xs text-slate-500">
                      Scan via camera or enter barcode / batch code to identify medicine &amp; stock
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCameraBarcodeModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-teal-800 transition shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  Launch Camera Scanner
                </button>
              </div>

              <form onSubmit={handleBarcodeLookup} className="flex gap-2">
                <input
                  value={barcodeQuery}
                  onChange={(e) => setBarcodeQuery(e.target.value)}
                  placeholder="Enter barcode, medicine code, or batch #..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                >
                  Lookup
                </button>
              </form>

              {barcodeResult && (
                <div className="p-4 rounded-2xl bg-[#FAF9F5] border border-teal-200 text-xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-emerald-700 font-bold text-[11px] uppercase">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Identified Medicine ({barcodeResult.medicine.medicine_code})
                      </div>
                      <div className="font-bold text-sm text-slate-900 mt-0.5">
                        {barcodeResult.medicine.name} ({barcodeResult.medicine.dosage_form})
                      </div>
                      <div className="text-slate-500">
                        Barcode: <code className="font-mono">{barcodeResult.medicine.barcode}</code>{' '}
                        • Category: {barcodeResult.medicine.category}
                      </div>
                    </div>
                    {barcodeResult.inventory && (
                      <div className="text-right">
                        <div className="text-sm font-bold text-[#0F766E] tabular-nums">
                          {barcodeResult.inventory.available_quantity} units
                        </div>
                        <div className="text-[11px] text-slate-500">Usable Stock</div>
                      </div>
                    )}
                  </div>

                  {barcodeResult.matchedBatch && (
                    <div className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div>
                        <span className="font-bold text-slate-800">
                          Batch {barcodeResult.matchedBatch.batch_number}
                        </span>{' '}
                        • Exp: {barcodeResult.matchedBatch.expiry_date} (Qty:{' '}
                        {barcodeResult.matchedBatch.quantity})
                      </div>
                      <span
                        className={`font-bold ${
                          barcodeResult.matchedBatch.batch_status === 'EXPIRED'
                            ? 'text-red-600'
                            : barcodeResult.matchedBatch.batch_status === 'EXPIRING_SOON'
                            ? 'text-amber-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {barcodeResult.matchedBatch.batch_status}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setBatchForm({
                          ...batchForm,
                          medicine_code: barcodeResult.medicine.medicine_code,
                          medicine_name: barcodeResult.medicine.name,
                          category: barcodeResult.medicine.category,
                          barcode: barcodeResult.medicine.barcode,
                          batch_number: `BATCH-${Date.now().toString().slice(-4)}`,
                        });
                        setShowBatchModal(true);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#0F766E] text-white font-semibold"
                    >
                      + Add Restock Batch for {barcodeResult.medicine.name}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Inventory Table */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Current Medicine Inventory &amp; Predictive Run-Out Dates
                </h3>
                <p className="text-xs text-slate-500">
                  Live non-expired stock levels, reorder thresholds, and projected depletion dates
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrintAdminReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition whitespace-nowrap shrink-0 no-print"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Inventory Status</span>
              </button>
            </div>
            {data.inventory.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No inventory items yet. Import a CSV above or click “Manual Batch Entry”.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3">Medicine</th>
                      <th className="py-2.5 px-3">Usable Stock</th>
                      <th className="py-2.5 px-3">Reorder Level</th>
                      <th className="py-2.5 px-3">Expired Excluded</th>
                      <th className="py-2.5 px-3">Est. Run-Out</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.inventory.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-3 px-3 font-semibold text-slate-900">
                          {inv.medicine_name}
                        </td>
                        <td className="py-3 px-3 font-bold tabular-nums">
                          {inv.available_quantity}
                        </td>
                        <td className="py-3 px-3 tabular-nums">{inv.min_stock_level}</td>
                        <td className="py-3 px-3 tabular-nums">{inv.expired_quantity}</td>
                        <td className="py-3 px-3 tabular-nums">
                          {inv.estimated_days_remaining} days ({inv.predicted_run_out_date})
                        </td>
                        <td className="py-3 px-3 font-semibold">
                          <span
                            className={inv.is_low_stock ? 'text-amber-700' : 'text-emerald-700'}
                          >
                            {inv.is_low_stock ? 'LOW STOCK' : 'SUFFICIENT'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 6: REORDERS & PREDICTIVE FORECASTING
         ===================================================================== */}
      {activeTab === 'reorders' && (
        <div className="space-y-6">
          {/* Interactive Predictive Horizon Simulator */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Predictive Stock Depletion Simulator
                </h3>
                <p className="text-xs text-slate-500">
                  Adjust the forecast horizon to project which medicines will need replenishment
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-slate-700 tabular-nums">
                  Horizon: {forecastHorizonDays} Days
                </span>
                <input
                  type="range"
                  min={7}
                  max={90}
                  value={forecastHorizonDays}
                  onChange={(e) => setForecastHorizonDays(Number(e.target.value))}
                  className="w-36 accent-[#0F766E]"
                />
              </div>
            </div>

            {data.inventory.length === 0 ? (
              <p className="text-xs text-slate-500">No inventory records to forecast.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {data.inventory.slice(0, 6).map((item) => {
                  const dailyUse = Math.max(1, item.daily_consumption_rate || 1);
                  const neededForHorizon = Math.ceil(dailyUse * forecastHorizonDays);
                  const shortfall = Math.max(0, neededForHorizon - item.available_quantity);
                  return (
                    <div key={item.id} className="p-4 rounded-2xl bg-slate-50 text-xs space-y-1">
                      <div className="font-bold text-slate-900">{item.medicine_name}</div>
                      <div className="text-slate-500">
                        Usable: <strong>{item.available_quantity}</strong> • {forecastHorizonDays}d
                        Demand: <strong>{neededForHorizon}</strong>
                      </div>
                      <div
                        className={`font-semibold ${
                          shortfall > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {shortfall > 0
                          ? `Projected Shortfall: ${shortfall} units`
                          : 'Stock covers horizon'}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Reorder Requests Table */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Medicine Reorder History & Approvals
            </h3>
            {data.reorders.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No reorder requests submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {data.reorders.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <div className="font-bold text-sm text-slate-900">
                        {req.medicine_name} — Qty: {req.requested_quantity}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Requested by {req.requested_by} • Approval:{' '}
                        <strong className="text-slate-800">{req.approval_status}</strong> • Order:{' '}
                        <strong className="text-[#0F766E]">{req.order_status}</strong>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {req.approval_status === 'Awaiting Approval' && (
                        <>
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/reorders/${req.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  action: 'APPROVE',
                                  requested_quantity: req.requested_quantity
                                })
                              });
                              notify('success', 'Reorder request approved');
                              await onRefresh();
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#0F766E] text-white font-semibold"
                          >
                            Approve
                          </button>
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/reorders/${req.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ action: 'REJECT' })
                              });
                              notify('info', 'Reorder request rejected');
                              await onRefresh();
                            }}
                            className="px-3 py-1.5 rounded-xl bg-red-50 text-red-600 font-semibold"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {req.order_status === 'Approved' && (
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/reorders/${req.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ action: 'MARK_ORDERED' })
                            });
                            notify('success', 'Marked as Ordered from supplier');
                            await onRefresh();
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#0284C7] text-white font-semibold"
                        >
                          Mark Ordered
                        </button>
                      )}
                      {(req.order_status === 'Approved' || req.order_status === 'Ordered') && (
                        <button
                          onClick={() => {
                            setDeliverReorderModal(req);
                            setDeliveryForm({
                              batch_number: `BATCH-${Date.now().toString().slice(-4)}`,
                              expiry_date: '2027-12-31',
                              received_quantity: req.requested_quantity
                            });
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold"
                        >
                          Record Delivery
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 7: SAFETY, GEOFENCING & INCIDENTS
         ===================================================================== */}
      {activeTab === 'safety' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Opt-In Geofence Configuration */}
          <div className="lg:col-span-6 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Opt-In Resident Geofence Safety Configuration
            </h3>
            <p className="text-xs text-slate-500">
              Configure safe campus boundaries for residents who have consented to location safety
              monitoring.
            </p>

            {data.residents.length === 0 ? (
              <p className="text-xs text-slate-500">
                Add a resident first to configure geofencing.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                <select
                  value={geofenceForm.resident_code}
                  onChange={(e) => {
                    const r = data.residents.find((x) => x.resident_code === e.target.value);
                    setGeofenceForm({
                      resident_code: e.target.value,
                      geofence_consent: r?.geofence_consent === 1,
                      safe_lat: r?.safe_lat || 15.8497,
                      safe_lng: r?.safe_lng || 74.4977,
                      safe_radius_m: r?.safe_radius_m || 150
                    });
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-200"
                >
                  <option value="">Select Resident...</option>
                  {data.residents.map((r) => (
                    <option key={r.resident_code} value={r.resident_code}>
                      {r.full_name} (Room {r.room_number}) —{' '}
                      {r.geofence_consent ? 'Opted In' : 'Disabled'}
                    </option>
                  ))}
                </select>

                {geofenceForm.resident_code && (
                  <>
                    <label className="flex items-center gap-2 font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={geofenceForm.geofence_consent}
                        onChange={(e) =>
                          setGeofenceForm({
                            ...geofenceForm,
                            geofence_consent: e.target.checked
                          })
                        }
                      />
                      Resident Consent Granted & Geofence Enabled
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-slate-500">Safe Latitude</label>
                        <input
                          type="number"
                          step="0.0001"
                          value={geofenceForm.safe_lat}
                          onChange={(e) =>
                            setGeofenceForm({
                              ...geofenceForm,
                              safe_lat: Number(e.target.value)
                            })
                          }
                          className="w-full p-2 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="text-slate-500">Safe Longitude</label>
                        <input
                          type="number"
                          step="0.0001"
                          value={geofenceForm.safe_lng}
                          onChange={(e) =>
                            setGeofenceForm({
                              ...geofenceForm,
                              safe_lng: Number(e.target.value)
                            })
                          }
                          className="w-full p-2 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="text-slate-500">Safe Radius (m)</label>
                        <input
                          type="number"
                          value={geofenceForm.safe_radius_m}
                          onChange={(e) =>
                            setGeofenceForm({
                              ...geofenceForm,
                              safe_radius_m: Number(e.target.value)
                            })
                          }
                          className="w-full p-2 rounded-lg border border-slate-200"
                        />
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch('/api/safety/geofence-config', {
                          method: 'PATCH',
                          body: JSON.stringify(geofenceForm)
                        });
                        notify('success', 'Saved geofence boundary settings');
                        await onRefresh();
                      }}
                      className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold"
                    >
                      Save Geofence Policy
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* SOS & Clinical Incidents Feed */}
          <div className="lg:col-span-6 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Resident SOS Requests & Clinical Incidents
            </h3>
            {data.assistanceRequests.length === 0 && data.incidents.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No SOS alerts or clinical incidents reported.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {data.assistanceRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-2xl bg-red-50/70 border border-red-200 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-bold text-red-900">
                        [{req.request_type}] {req.resident_name} (Room {req.room_number})
                      </div>
                      <div className="text-red-700">{req.message}</div>
                    </div>
                    <span className="font-bold text-red-800">{req.status}</span>
                  </div>
                ))}
                {data.incidents.map((inc) => (
                  <div key={inc.id} className="p-3.5 rounded-2xl bg-slate-50">
                    <div className="font-bold text-slate-900">
                      {inc.incident_type} ({inc.severity}) — {inc.resident_name}
                    </div>
                    <div className="text-slate-600 mt-0.5">{inc.description}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 8: GOOGLE SHEETS (15 STRUCTURED TABS)
         ===================================================================== */}
      {activeTab === 'sheets' && (
        <div className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200/80 shadow-xs space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
                Real Google Workspace OAuth Integration
              </span>
              <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                15-Tab Structured Google Sheets Live Database Sync
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Synchronize Users, Residents, Caretakers, Shifts, Medicines, Prescriptions,
                Medication Schedules, Medication Logs, Inventory, Stock Batches, Reorder Requests,
                Prescription Reviews, Shift Handovers, Notifications, and Audit Logs.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {!googleTokenState ? (
                <button
                  onClick={handleGoogleLogin}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span>Sign in with Google</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-emerald-700 font-semibold">
                    ✓ Signed in {googleUserEmail ? `(${googleUserEmail})` : ''}
                  </span>
                  <button
                    onClick={async () => {
                      await logoutGoogle();
                      setGoogleUserEmail(null);
                      setGoogleTokenState(null);
                      notify('info', 'Disconnected Google session');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-medium"
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Connection Status Banner */}
          <div className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs ${
            !googleTokenState
              ? 'bg-amber-50/70 border-amber-200'
              : 'bg-slate-50 border-slate-200/80'
          }`}>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong>Sync Status:</strong>{' '}
                <span
                  className={`font-bold ${
                    !data.sheetsStatus?.connected
                      ? 'text-slate-600'
                      : !googleTokenState
                      ? 'text-amber-800'
                      : 'text-[#0F766E]'
                  }`}
                >
                  {!data.sheetsStatus?.connected
                    ? 'NOT CONNECTED'
                    : !googleTokenState
                    ? 'READ-ONLY — SIGN IN WITH GOOGLE TO WRITE CHANGES'
                    : 'CONNECTED (READ & WRITE READY)'}
                </span>
              </div>
              {!googleTokenState && data.sheetsStatus?.connected && (
                <div className="text-amber-900">
                  The app can read rows from this sheet, but cannot add or update details until you
                  click <strong>Sign in with Google</strong> above using a Google account that has{' '}
                  <strong>Editor</strong> access to the spreadsheet.
                </div>
              )}
              {data.sheetsStatus?.spreadsheetId && (
                <div className="text-slate-600 space-y-0.5">
                  <div>
                    <strong>Target Spreadsheet ID:</strong>{' '}
                    <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">
                      {normalizeSpreadsheetId(data.sheetsStatus.spreadsheetId)}
                    </code>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 tabular-nums">
                    <span>
                      <strong>Last Pull (Sheet → App):</strong>{' '}
                      {data.sheetsStatus.lastPulledAt || data.sheetsStatus.lastSyncedAt || 'Never'}
                    </span>
                    <span>
                      <strong>Last Push (App → Sheet):</strong>{' '}
                      <span className={data.sheetsStatus.lastPushedAt ? 'text-[#0F766E] font-semibold' : 'text-amber-800 font-semibold'}>
                        {data.sheetsStatus.lastPushedAt || 'Not pushed yet'}
                      </span>
                    </span>
                  </div>
                </div>
              )}
              {data.sheetsStatus?.lastError && (
                <div className="p-2.5 mt-1 rounded-xl bg-red-50 border border-red-200 text-red-700 font-medium space-y-1">
                  <div>Last Error: {data.sheetsStatus.lastError}</div>
                  {data.sheetsStatus.lastError.toLowerCase().includes('insufficient') && (
                    <div className="text-[11px] text-red-800/90 font-normal">
                      Fix: Click <strong>Sign Out</strong> (if signed in), then click <strong>Sign in with Google</strong> and make sure to check the box for <strong>&ldquo;See, edit, create, and delete all your Google Sheets spreadsheets&rdquo;</strong>.
                    </div>
                  )}
                </div>
              )}
            </div>
            {data.sheetsStatus?.connected && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {data.sheetsStatus?.spreadsheetUrl && (
                  <a
                    href={data.sheetsStatus.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-[#0F766E] font-semibold hover:bg-teal-50 transition whitespace-nowrap shrink-0"
                  >
                    Open Google Sheet <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={isSyncingSheets}
                  onClick={() => setSheetsConfirmModal('recreate')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 font-semibold hover:bg-red-100 transition whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete &amp; Create Fresh
                </button>
                <button
                  type="button"
                  disabled={isSyncingSheets}
                  onClick={() => setSheetsConfirmModal('disconnect')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 font-semibold hover:bg-slate-100 transition whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  Disconnect
                </button>
              </div>
            )}
          </div>

          {/* Live Auto-Sync Control Row */}
          <div className="p-4 rounded-2xl border border-teal-200/80 bg-teal-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-slate-900">Automatic Push on App Edits:</strong>
                <span
                  className={`font-bold ${
                    autoSyncEnabled && googleSignedIn
                      ? autoSyncStatus === 'error'
                        ? 'text-red-600'
                        : 'text-[#0F766E]'
                      : 'text-slate-500'
                  }`}
                >
                  {autoSyncEnabled && googleSignedIn
                    ? autoSyncStatus === 'syncing'
                      ? 'SYNCING CHANGES...'
                      : autoSyncStatus === 'error'
                      ? 'SYNC ERROR — CLICK PUSH TO RETRY'
                      : autoSyncStatus === 'synced'
                      ? 'ON • LATEST EDITS SYNCED'
                      : 'ON • READY'
                    : 'OFF (MANUAL PUSH ONLY)'}
                </span>
              </div>
              <p className="text-slate-600">
                When enabled and signed in with Google, every resident, caretaker, prescription,
                inventory, and dose update automatically writes to your 15-tab Google Sheet. For
                security, sign in again after reloading the page to resume automatic writes.
              </p>
            </div>
            <div className="shrink-0">
              {autoSyncEnabled && googleSignedIn ? (
                <button
                  type="button"
                  onClick={() => {
                    onSetAutoSyncEnabled?.(false);
                    notify('info', 'Auto-sync turned off. Use “Push Records to Sheet” for manual updates.');
                  }}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 whitespace-nowrap"
                >
                  Turn Off Auto-Sync
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSyncingSheets || !data.sheetsStatus?.connected}
                  onClick={() => setSheetsConfirmModal('autosync')}
                  className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold hover:bg-teal-800 transition whitespace-nowrap disabled:opacity-50"
                >
                  Enable Auto-Sync
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl border border-teal-200 bg-teal-50/30 space-y-3">
              <h4 className="text-sm font-bold text-slate-900">
                Option 1: Create Fresh 15-Tab Spreadsheet
              </h4>
              <p className="text-xs text-slate-600">
                Creates a brand-new Google Spreadsheet owned by your Google account with all 15
                MediCare tabs, pushes all current local records immediately, and turns on Auto-Sync.
              </p>
              <button
                disabled={isSyncingSheets}
                onClick={() =>
                  setSheetsConfirmModal(data.sheetsStatus?.connected ? 'recreate' : 'create')
                }
                className="px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-teal-800 transition disabled:opacity-50"
              >
                {isSyncingSheets
                  ? 'Creating & Syncing...'
                  : data.sheetsStatus?.connected
                  ? 'Delete Previous & Create Fresh Sheet'
                  : 'Create Fresh 15-Tab Spreadsheet'}
              </button>
            </div>

            <div className="p-5 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  Option 2: Connect Existing Spreadsheet ID
                </h4>
              </div>
              <div className="flex gap-2">
                <input
                  value={connectSheetIdInput}
                  onChange={(e) => setConnectSheetIdInput(e.target.value)}
                  onBlur={() =>
                    setConnectSheetIdInput((prev) => normalizeSpreadsheetId(prev))
                  }
                  placeholder="Paste Google Spreadsheet ID or URL..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
                <button
                  disabled={isSyncingSheets || !normalizeSpreadsheetId(connectSheetIdInput)}
                  onClick={() => {
                    setConnectSheetIdInput((prev) => normalizeSpreadsheetId(prev));
                    setSheetsConfirmModal('connect');
                  }}
                  className="px-4 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold disabled:opacity-50"
                >
                  Connect &amp; Sync
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                Normalized ID:{' '}
                <code className="font-mono text-slate-700">
                  {normalizeSpreadsheetId(connectSheetIdInput) || 'None'}
                </code>
              </div>
              {(data.sheetsStatus?.spreadsheetId || normalizeSpreadsheetId(connectSheetIdInput)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={() => handlePullFromGoogleSheets(connectSheetIdInput)}
                    className="w-full py-2.5 px-3 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-teal-800 transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                    <span>Fetch Records from Sheet</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={() => setSheetsConfirmModal('push')}
                    className="w-full py-2.5 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition whitespace-nowrap"
                  >
                    Push Records to Sheet
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODALS
         ===================================================================== */}
      {qrModalResident && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Resident QR Identification Card</h3>
              <button
                onClick={() => setQrModalResident(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 rounded-2xl border-2 border-[#0F766E] bg-[#FAF9F5] text-center space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
                Anand Yatri Old Age Home • Belagavi
              </div>
              <div className="text-xl font-bold text-slate-900">{qrModalResident.full_name}</div>
              <div className="text-xs text-slate-600">
                ID: <strong>{qrModalResident.resident_code}</strong> • Room{' '}
                <strong>{qrModalResident.room_number}</strong>
              </div>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="Resident QR Code"
                  className="w-48 h-48 mx-auto rounded-xl border border-slate-200 bg-white p-2"
                />
              )}
              <div className="text-[11px] font-mono text-slate-500">
                Token: {qrModalResident.qr_token}
              </div>
              <p className="text-[11px] text-slate-400">
                Privacy Safe: Contains only non-sensitive random token.
              </p>
            </div>

            <div className="flex flex-wrap justify-between gap-2 no-print">
              <button
                onClick={() => handleRegenerateQr(qrModalResident)}
                className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
              >
                Regenerate Token
              </button>
              <div className="flex gap-2">
                {qrDataUrl && (
                  <a
                    href={qrDataUrl}
                    download={`${qrModalResident.resident_code}-QR.png`}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 text-[#0F766E] text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download PNG
                  </a>
                )}
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Card
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showResidentModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveResident}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingResident ? 'Edit Resident Profile' : 'Enroll New Resident'}
              </h3>
              <button
                type="button"
                onClick={() => setShowResidentModal(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="font-semibold text-slate-700">Full Name *</label>
                <input
                  required
                  value={residentForm.full_name}
                  onChange={(e) => setResidentForm({ ...residentForm, full_name: e.target.value })}
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  placeholder="e.g. Smt. Kamalabai Deshpande"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Age *</label>
                <input
                  type="number"
                  required
                  value={residentForm.age}
                  onChange={(e) =>
                    setResidentForm({ ...residentForm, age: Number(e.target.value) })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Room Number *</label>
                <input
                  required
                  value={residentForm.room_number}
                  onChange={(e) =>
                    setResidentForm({ ...residentForm, room_number: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Emergency Contact *</label>
                <input
                  required
                  value={residentForm.emergency_contact}
                  onChange={(e) =>
                    setResidentForm({ ...residentForm, emergency_contact: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Assigned Caretaker</label>
                <select
                  value={residentForm.assigned_caretaker_id}
                  onChange={(e) =>
                    setResidentForm({
                      ...residentForm,
                      assigned_caretaker_id: e.target.value
                    })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                >
                  <option value="">Unassigned</option>
                  {caretakersList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="font-semibold text-slate-700">Medical Conditions *</label>
                <input
                  required
                  value={residentForm.medical_info}
                  onChange={(e) =>
                    setResidentForm({ ...residentForm, medical_info: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  placeholder="Hypertension, Type 2 Diabetes"
                />
              </div>
              <div className="col-span-2">
                <label className="font-semibold text-slate-700">Allergies</label>
                <input
                  value={residentForm.allergies}
                  onChange={(e) =>
                    setResidentForm({ ...residentForm, allergies: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  placeholder="Sulfa drugs, Penicillin, or None known"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setShowResidentModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold"
              >
                {editingResident ? 'Save Changes' : 'Create & Generate QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showCaretakerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCaretaker}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingCaretaker ? 'Edit Caretaker Account' : 'Create Caretaker Account'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowCaretakerModal(false);
                  setEditingCaretaker(null);
                }}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="font-semibold text-slate-700">Full Name *</label>
              <input
                required
                value={caretakerForm.full_name}
                onChange={(e) =>
                  setCaretakerForm({ ...caretakerForm, full_name: e.target.value })
                }
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                placeholder="Sister Kavita Patil"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Login Email / Username *</label>
              <input
                required
                value={caretakerForm.username}
                onChange={(e) =>
                  setCaretakerForm({ ...caretakerForm, username: e.target.value })
                }
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                placeholder="kavita@anandyatri.org"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">
                {editingCaretaker ? 'New Password (leave blank to keep current)' : 'Password *'}
              </label>
              <input
                type="password"
                required={!editingCaretaker}
                value={caretakerForm.password}
                onChange={(e) =>
                  setCaretakerForm({ ...caretakerForm, password: e.target.value })
                }
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                placeholder={editingCaretaker ? 'Leave blank to keep existing' : 'care123'}
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Shift</label>
              <select
                value={caretakerForm.shift}
                onChange={(e) => setCaretakerForm({ ...caretakerForm, shift: e.target.value })}
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200 bg-white"
              >
                <option value="Morning (06:00 AM – 02:00 PM)">Morning (06:00 AM – 02:00 PM)</option>
                <option value="Afternoon (02:00 PM – 10:00 PM)">Afternoon (02:00 PM – 10:00 PM)</option>
                <option value="Night (10:00 PM – 06:00 AM)">Night (10:00 PM – 06:00 AM)</option>
              </select>
            </div>
            <div>
              <label className="font-semibold text-slate-700">Phone</label>
              <input
                value={caretakerForm.phone}
                onChange={(e) => setCaretakerForm({ ...caretakerForm, phone: e.target.value })}
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowCaretakerModal(false);
                  setEditingCaretaker(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold"
              >
                {editingCaretaker ? 'Save Changes' : 'Create Caretaker'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDeleteCaretaker && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="text-lg font-bold text-slate-900">Delete Caretaker Account?</h3>
            <p className="text-slate-600">
              Are you sure you want to permanently remove{' '}
              <strong>{confirmDeleteCaretaker.full_name}</strong> ({confirmDeleteCaretaker.username})?
              Any assigned residents will be unassigned and past medication logs will be kept for
              records.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteCaretaker(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteCaretaker}
                className="px-4 py-2 rounded-xl bg-red-600 text-white font-semibold"
              >
                Delete Caretaker
              </button>
            </div>
          </div>
        </div>
      )}

      {showShiftModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveShift}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Create Caretaker Shift</h3>
              <button
                type="button"
                onClick={() => setShowShiftModal(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700">Shift Type</label>
                <select
                  value={shiftForm.shift_name}
                  onChange={(e) => {
                    const name = e.target.value as 'Morning' | 'Afternoon' | 'Night';
                    const times = {
                      Morning: { start: '06:00', end: '14:00' },
                      Afternoon: { start: '14:00', end: '22:00' },
                      Night: { start: '22:00', end: '06:00' }
                    }[name];
                    setShiftForm({
                      ...shiftForm,
                      shift_name: name,
                      start_time: times.start,
                      end_time: times.end
                    });
                  }}
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                >
                  <option value="Morning">Morning (06:00 - 14:00)</option>
                  <option value="Afternoon">Afternoon (14:00 - 22:00)</option>
                  <option value="Night">Night (22:00 - 06:00)</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Shift Date</label>
                <input
                  type="date"
                  value={shiftForm.shift_date}
                  onChange={(e) => setShiftForm({ ...shiftForm, shift_date: e.target.value })}
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-700">Select Caretakers</label>
              <div className="mt-1 space-y-1 max-h-28 overflow-y-auto p-2 border border-slate-200 rounded-xl">
                {caretakersList.map((c) => (
                  <label key={c.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={shiftForm.caretaker_ids.includes(c.id)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...shiftForm.caretaker_ids, c.id]
                          : shiftForm.caretaker_ids.filter((id) => id !== c.id);
                        setShiftForm({ ...shiftForm, caretaker_ids: next });
                      }}
                    />
                    <span>{c.full_name}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="font-semibold text-slate-700">Assign Residents</label>
              <div className="mt-1 space-y-1 max-h-28 overflow-y-auto p-2 border border-slate-200 rounded-xl">
                {data.residents.map((r) => (
                  <label key={r.resident_code} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={shiftForm.resident_codes.includes(r.resident_code)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...shiftForm.resident_codes, r.resident_code]
                          : shiftForm.resident_codes.filter((c) => c !== r.resident_code);
                        setShiftForm({ ...shiftForm, resident_codes: next });
                      }}
                    />
                    <span>
                      {r.full_name} (Room {r.room_number})
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowShiftModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0284C7] text-white font-semibold"
              >
                Save Shift
              </button>
            </div>
          </form>
        </div>
      )}

      {showPrescriptionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePrescription}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Add Prescribed Medicine</h3>
              <button
                type="button"
                onClick={() => setShowPrescriptionModal(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="font-semibold text-slate-700">Resident *</label>
                <select
                  required
                  value={prescriptionForm.resident_code}
                  onChange={(e) =>
                    setPrescriptionForm({ ...prescriptionForm, resident_code: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                >
                  <option value="">Select Resident...</option>
                  {data.residents.map((r) => (
                    <option key={r.resident_code} value={r.resident_code}>
                      {r.full_name} (Room {r.room_number})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-slate-700">Existing or New Medicine *</label>
                <select
                  value={prescriptionForm.medicine_code}
                  onChange={(e) =>
                    setPrescriptionForm({ ...prescriptionForm, medicine_code: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                >
                  <option value="NEW">+ Enter New Medicine</option>
                  {data.medicines.map((m) => (
                    <option key={m.medicine_code} value={m.medicine_code}>
                      {m.name} ({m.medicine_code})
                    </option>
                  ))}
                </select>
              </div>
              {prescriptionForm.medicine_code === 'NEW' && (
                <div>
                  <label className="font-semibold text-slate-700">New Medicine Name *</label>
                  <input
                    required
                    value={prescriptionForm.new_medicine_name}
                    onChange={(e) =>
                      setPrescriptionForm({
                        ...prescriptionForm,
                        new_medicine_name: e.target.value
                      })
                    }
                    className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                    placeholder="Amlodipine 5mg"
                  />
                </div>
              )}
              <div>
                <label className="font-semibold text-slate-700">Dosage *</label>
                <input
                  required
                  value={prescriptionForm.dosage}
                  onChange={(e) =>
                    setPrescriptionForm({ ...prescriptionForm, dosage: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  placeholder="1 Tablet (5mg)"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Scheduled Timings *</label>
                <input
                  required
                  value={prescriptionForm.scheduled_timings}
                  onChange={(e) =>
                    setPrescriptionForm({
                      ...prescriptionForm,
                      scheduled_timings: e.target.value
                    })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  placeholder="Morning: 08:00 AM, Night: 08:00 PM"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Special Instructions</label>
                <input
                  value={prescriptionForm.special_instructions}
                  onChange={(e) =>
                    setPrescriptionForm({
                      ...prescriptionForm,
                      special_instructions: e.target.value
                    })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Prescribing Doctor *</label>
                <input
                  required
                  value={prescriptionForm.doctor_name}
                  onChange={(e) =>
                    setPrescriptionForm({ ...prescriptionForm, doctor_name: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Next Review Date *</label>
                <input
                  type="date"
                  required
                  value={prescriptionForm.review_date}
                  onChange={(e) =>
                    setPrescriptionForm({ ...prescriptionForm, review_date: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPrescriptionModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold"
              >
                Save Prescription
              </button>
            </div>
          </form>
        </div>
      )}

      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveBatch}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Add Medicine Stock Batch</h3>
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="font-semibold text-slate-700">Medicine Name *</label>
              <input
                required
                value={batchForm.medicine_name}
                onChange={(e) => setBatchForm({ ...batchForm, medicine_name: e.target.value })}
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                placeholder="Amlodipine 5mg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700">Batch Number *</label>
                <input
                  required
                  value={batchForm.batch_number}
                  onChange={(e) => setBatchForm({ ...batchForm, batch_number: e.target.value })}
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  placeholder="BATCH-2026-01"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Quantity *</label>
                <input
                  type="number"
                  required
                  value={batchForm.quantity}
                  onChange={(e) =>
                    setBatchForm({ ...batchForm, quantity: Number(e.target.value) })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Mfg Date</label>
                <input
                  type="date"
                  value={batchForm.manufacturing_date}
                  onChange={(e) =>
                    setBatchForm({ ...batchForm, manufacturing_date: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Expiry Date *</label>
                <input
                  type="date"
                  required
                  value={batchForm.expiry_date}
                  onChange={(e) => setBatchForm({ ...batchForm, expiry_date: e.target.value })}
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold"
              >
                Add Batch
              </button>
            </div>
          </form>
        </div>
      )}

      {showCsvConfirmDialog && csvPreviewData && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="text-lg font-bold text-slate-900">Confirm Stock Batch Import</h3>
            <p className="text-slate-600 leading-relaxed">
              You are about to import <strong>{csvPreviewData.summary.valid} valid batches</strong>{' '}
              into live inventory ({csvPreviewData.summary.duplicate} duplicate and{' '}
              {csvPreviewData.summary.invalid} invalid rows will be skipped).
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowCsvConfirmDialog(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmCsvImport}
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold"
              >
                Confirm & Import Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeactivateResident && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="text-lg font-bold text-slate-900">
              {confirmDeactivateResident.active === 1
                ? 'Deactivate Resident Record?'
                : 'Reactivate Resident Record?'}
            </h3>
            <p className="text-slate-600">
              Are you sure you want to update the active status for{' '}
              <strong>{confirmDeactivateResident.full_name}</strong>? Historical clinical logs will
              be preserved.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmDeactivateResident(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleToggleResidentActive}
                className="px-4 py-2 rounded-xl bg-red-600 text-white font-semibold"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {reviewDecisionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="text-lg font-bold text-slate-900">
              Doctor Consultation Review — {reviewDecisionModal.medicine_name}
            </h3>
            <div className="space-y-3">
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={reviewDecisionForm.discontinue}
                  onChange={(e) =>
                    setReviewDecisionForm({
                      ...reviewDecisionForm,
                      discontinue: e.target.checked
                    })
                  }
                />
                Discontinue Medicine
              </label>
              {!reviewDecisionForm.discontinue && (
                <div>
                  <label className="font-semibold text-slate-700">Updated Dosage</label>
                  <input
                    value={reviewDecisionForm.dosage_update}
                    onChange={(e) =>
                      setReviewDecisionForm({
                        ...reviewDecisionForm,
                        dosage_update: e.target.value
                      })
                    }
                    className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  />
                </div>
              )}
              <div>
                <label className="font-semibold text-slate-700">Next Review Date</label>
                <input
                  type="date"
                  value={reviewDecisionForm.next_review_date}
                  onChange={(e) =>
                    setReviewDecisionForm({
                      ...reviewDecisionForm,
                      next_review_date: e.target.value
                    })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Doctor Consultation Notes *</label>
                <textarea
                  rows={2}
                  value={reviewDecisionForm.doctor_decision_notes}
                  onChange={(e) =>
                    setReviewDecisionForm({
                      ...reviewDecisionForm,
                      doctor_decision_notes: e.target.value
                    })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  placeholder="Reviewed BP chart; continue current dosage."
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReviewDecisionModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await apiFetch(`/api/reviews/${reviewDecisionModal.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(reviewDecisionForm)
                  });
                  notify('success', 'Logged doctor review decision');
                  setReviewDecisionModal(null);
                  await onRefresh();
                }}
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold"
              >
                Save Review
              </button>
            </div>
          </div>
        </div>
      )}

      {deliverReorderModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="text-lg font-bold text-slate-900">
              Record Delivered Batch — {deliverReorderModal.medicine_name}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700">Batch Number</label>
                <input
                  value={deliveryForm.batch_number}
                  onChange={(e) =>
                    setDeliveryForm({ ...deliveryForm, batch_number: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Received Quantity</label>
                <input
                  type="number"
                  value={deliveryForm.received_quantity}
                  onChange={(e) =>
                    setDeliveryForm({
                      ...deliveryForm,
                      received_quantity: Number(e.target.value)
                    })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div className="col-span-2">
                <label className="font-semibold text-slate-700">Expiry Date</label>
                <input
                  type="date"
                  value={deliveryForm.expiry_date}
                  onChange={(e) =>
                    setDeliveryForm({ ...deliveryForm, expiry_date: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeliverReorderModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await apiFetch(`/api/reorders/${deliverReorderModal.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({
                      action: 'RECEIVE_DELIVERY',
                      ...deliveryForm
                    })
                  });
                  notify('success', 'Delivery recorded & inventory automatically updated');
                  setDeliverReorderModal(null);
                  await onRefresh();
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold"
              >
                Confirm Delivery
              </button>
            </div>
          </div>
        </div>
      )}

      {sheetsConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="text-lg font-bold text-slate-900">
              {sheetsConfirmModal === 'autosync'
                ? 'Enable Automatic Google Sheets Sync?'
                : sheetsConfirmModal === 'recreate'
                ? 'Delete Previous Sheet & Create Fresh?'
                : sheetsConfirmModal === 'disconnect'
                ? 'Disconnect Current Google Sheet?'
                : sheetsConfirmModal === 'create'
                ? 'Create Fresh 15-Tab Spreadsheet?'
                : 'Confirm Google Sheets Database Sync'}
            </h3>
            <p className="text-slate-600 leading-relaxed">
              {sheetsConfirmModal === 'create'
                ? 'This will create a brand-new 15-tab Google Spreadsheet in your Google Drive, write all current local MediCare records into it, and turn on Auto-Sync for this session.'
                : sheetsConfirmModal === 'recreate'
                ? `This will move the previous Google Spreadsheet (${normalizeSpreadsheetId(
                    data.sheetsStatus?.spreadsheetId || ''
                  ) || 'none'}) to your Google Drive Trash (if owned by your account), create a brand-new 15-tab spreadsheet owned by you, push all current local MediCare records into it, and turn on Auto-Sync. Your local residents, caretakers, and medicines stay completely safe.`
                : sheetsConfirmModal === 'disconnect'
                ? 'This will unlink the current Google Spreadsheet from MediCare without deleting any files in Google Drive or any local app records.'
                : sheetsConfirmModal === 'autosync'
                ? `This will immediately push your current local MediCare database and automatically update Google Spreadsheet (${normalizeSpreadsheetId(
                    connectSheetIdInput || data.sheetsStatus?.spreadsheetId || ''
                  )}) whenever you add, edit, or record data during this session.`
                : sheetsConfirmModal === 'push'
                ? `This will overwrite all 15 tabs in Google Spreadsheet (${normalizeSpreadsheetId(
                    connectSheetIdInput || data.sheetsStatus?.spreadsheetId || ''
                  )}) with your latest local MediCare database records.`
                : `This will ensure all 15 structured MediCare tabs exist in Google Spreadsheet (${normalizeSpreadsheetId(
                    connectSheetIdInput || data.sheetsStatus?.spreadsheetId || ''
                  )}) and synchronize the current live database records.`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setSheetsConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={() => executeGoogleSheetsAction(sheetsConfirmModal)}
                className={`px-4 py-2 rounded-xl text-white font-semibold ${
                  sheetsConfirmModal === 'recreate' || sheetsConfirmModal === 'disconnect'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#0F766E] hover:bg-teal-800'
                }`}
              >
                {sheetsConfirmModal === 'autosync'
                  ? 'Confirm & Enable Auto-Sync'
                  : sheetsConfirmModal === 'recreate'
                  ? 'Delete Old & Create Fresh'
                  : sheetsConfirmModal === 'disconnect'
                  ? 'Disconnect Sheet'
                  : sheetsConfirmModal === 'create'
                  ? 'Create Fresh Sheet'
                  : 'Confirm & Sync 15 Tabs'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Camera-Based Medicine & Batch Barcode Scanner Modal for Admin Inventory */}
      <CameraBarcodeScannerModal
        isOpen={showCameraBarcodeModal}
        onClose={() => setShowCameraBarcodeModal(false)}
        mode="admin_inventory"
        title="Admin Inventory Camera Barcode & Batch Scanner"
        subtitle="Scan a medicine strip barcode or batch code via camera to verify inventory stock, inspect batch expiry, or pre-fill a restock batch."
        medicines={data.medicines}
        batches={data.batches}
        apiFetch={apiFetch}
        onSelectResolvedMedicine={(resolved, scannedCode) => {
          setBarcodeResult(resolved);
          setBarcodeQuery(scannedCode);
          setBatchForm({
            ...batchForm,
            medicine_code: resolved.medicine.medicine_code || 'NEW',
            medicine_name: resolved.medicine.name || '',
            category: resolved.medicine.category || 'General Clinical',
            barcode: resolved.medicine.barcode || scannedCode,
            batch_number:
              resolved.matchedBatch?.batch_number ||
              `BATCH-${Date.now().toString().slice(-4)}`,
          });
          notify(
            'success',
            resolved.medicine.name
              ? `Verified ${resolved.medicine.name} via camera barcode scanner`
              : `Captured barcode ${scannedCode} for new stock entry`
          );
        }}
      />
    </div>
  );
};
