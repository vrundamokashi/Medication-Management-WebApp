import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  QrCode, CheckCircle2, Clock, Pill, Package, Sparkles, Search, Camera, FileText, Barcode, AlertTriangle
} from 'lucide-react';
import { AppStateData, Resident, MedicationScheduleItem, UserAccount } from '../types';
import {
  CameraBarcodeScannerModal,
  BarcodeLookupResponse
} from './CameraBarcodeScannerModal';

export type CaretakerTab = 'due_now' | 'record_dose' | 'handover' | 'stock';

interface CaretakerWorkspaceProps {
  data: AppStateData;
  currentUser: UserAccount;
  activeTab: CaretakerTab;
  setActiveTab: (tab: CaretakerTab) => void;
  apiFetch: (url: string, options?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', text: string) => void;
  onOpenAiAssistant: (prompt?: string) => void;
  onRecordDoseWithOfflineFallback: (
    schedule: MedicationScheduleItem,
    payload: {
      status: 'GIVEN' | 'MISSED' | 'REFUSED';
      notes: string;
      caretaker_id: number;
      caretaker_name: string;
    }
  ) => Promise<void>;
}

export const CaretakerWorkspace: React.FC<CaretakerWorkspaceProps> = ({
  data,
  currentUser,
  activeTab,
  setActiveTab,
  apiFetch,
  onRefresh,
  notify,
  onOpenAiAssistant,
  onRecordDoseWithOfflineFallback
}) => {
  const [lookupMode, setLookupMode] = useState<'qr' | 'manual'>('qr');
  const [qrInputToken, setQrInputToken] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [manualSearchQuery, setManualSearchQuery] = useState('');
  const [activeResident, setActiveResident] = useState<Resident | null>(
    data.residents[0] || null
  );

  // Dose Recording Form State
  const [selectedScheduleId, setSelectedScheduleId] = useState<number | null>(null);
  const [doseStatus, setDoseStatus] = useState<'GIVEN' | 'MISSED' | 'REFUSED'>('GIVEN');
  const [doseRemarks, setDoseRemarks] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  // Camera Medicine & Batch Barcode Verification State
  const [showMedicineBarcodeModal, setShowMedicineBarcodeModal] = useState(false);
  const [verifiedBarcodeInfo, setVerifiedBarcodeInfo] = useState<{
    scannedCode: string;
    result: BarcodeLookupResponse;
  } | null>(null);

  // Handover & Incident State
  const [handoverNotes, setHandoverNotes] = useState('');
  const [criticalResidentNotes, setCriticalResidentNotes] = useState('');
  const [incidentForm, setIncidentForm] = useState({
    resident_code: '',
    incident_type: 'Clinical Observation',
    severity: 'warning',
    description: ''
  });

  // Stock Request State
  const [stockRequestForm, setStockRequestForm] = useState({
    medicine_code: '',
    requested_quantity: 100,
    notes: 'Running low during daily rounds'
  });

  useEffect(() => {
    if (!activeResident && data.residents.length > 0) {
      setActiveResident(data.residents[0]);
    }
  }, [data.residents, activeResident]);

  useEffect(() => {
    if (!cameraActive) {
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach((t) => t.stop());
      }
      return;
    }
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' } })
      .then((stream) => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        setCameraActive(false);
        notify('info', 'Camera permission unavailable in preview; use QR token input below.');
      });
  }, [cameraActive, notify]);

  const myShift = useMemo(() => {
    return (
      data.shifts.find((s) =>
        s.assigned_caretaker_names
          .toLowerCase()
          .includes(currentUser.full_name.toLowerCase())
      ) ||
      data.shifts[0] ||
      null
    );
  }, [data.shifts, currentUser.full_name]);

  const myResidents = useMemo(() => {
    const assigned = data.residents.filter(
      (r) => r.assigned_caretaker_id === currentUser.id
    );
    return assigned.length > 0 ? assigned : data.residents;
  }, [data.residents, currentUser.id]);

  const activeResidentSchedules = useMemo(() => {
    if (!activeResident) return [];
    return data.schedules.filter((s) => s.resident_code === activeResident.resident_code);
  }, [data.schedules, activeResident]);

  useEffect(() => {
    if (activeResidentSchedules.length > 0) {
      const firstPending =
        activeResidentSchedules.find((s) => s.status === 'PENDING') ||
        activeResidentSchedules[0];
      setSelectedScheduleId(firstPending.id);
    } else {
      setSelectedScheduleId(null);
    }
    setDuplicateWarning(null);
  }, [activeResidentSchedules]);

  const handleLookupQrToken = async (tokenToLookup?: string) => {
    const token = (tokenToLookup ?? qrInputToken).trim();
    if (!token) {
      notify('error', 'Enter or scan a valid Resident QR token');
      return;
    }
    try {
      const res = await apiFetch(`/api/residents/lookup-qr/${encodeURIComponent(token)}`);
      setActiveResident(res.resident);
      setCameraActive(false);
      setActiveTab('record_dose');
      notify('success', `Identified ${res.resident.full_name} (Room ${res.resident.room_number})`);
    } catch (err: any) {
      notify('error', err.message || 'Invalid QR token');
    }
  };

  const handleSubmitRecordDose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeResident || !selectedScheduleId) {
      notify('error', 'Select a resident and scheduled dose first');
      return;
    }
    if ((doseStatus === 'MISSED' || doseStatus === 'REFUSED') && !doseRemarks.trim()) {
      notify('error', 'Please enter a brief clinical reason when a dose is Missed or Refused.');
      return;
    }

    const targetSchedule = activeResidentSchedules.find((s) => s.id === selectedScheduleId);
    if (!targetSchedule) return;

    if (targetSchedule.status !== 'PENDING') {
      setDuplicateWarning(
        `Warning: This dose (${targetSchedule.medicine_name} at ${targetSchedule.scheduled_time}) was already recorded as ${targetSchedule.status} by ${targetSchedule.caretaker_name || 'staff'}. Duplicate administration is blocked for patient safety.`
      );
      notify('error', 'Duplicate dose blocked: Dose was already recorded.');
      return;
    }

    try {
      await onRecordDoseWithOfflineFallback(targetSchedule, {
        status: doseStatus,
        notes: doseRemarks.trim(),
        caretaker_id: currentUser.id,
        caretaker_name: currentUser.full_name
      });
      setDoseRemarks('');
      setDuplicateWarning(null);
    } catch (err: any) {
      notify('error', err.message || 'Failed to record dose');
    }
  };

  const handleQuickDoseMark = async (
    sched: MedicationScheduleItem,
    status: 'GIVEN' | 'MISSED' | 'REFUSED'
  ) => {
    let notes = 'Administered on schedule';
    if (status === 'MISSED' || status === 'REFUSED') {
      notes = `Marked ${status.toLowerCase()} during caretaker shift round`;
    }
    await onRecordDoseWithOfflineFallback(sched, {
      status,
      notes,
      caretaker_id: currentUser.id,
      caretaker_name: currentUser.full_name
    });
  };

  const pendingDoses = data.schedules.filter((s) => s.status === 'PENDING');
  const missedDoses = data.schedules.filter(
    (s) => s.status === 'MISSED' || s.status === 'REFUSED'
  );
  const completedDoses = data.schedules.filter((s) => s.status === 'GIVEN');
  const openSosAlerts = data.assistanceRequests.filter((a) => a.status === 'Pending');

  return (
    <div className="space-y-6">
      {/* Urgent Resident SOS Alert Banner if any open */}
      {openSosAlerts.length > 0 && (
        <div className="bg-red-600 text-white rounded-3xl p-5 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-red-100">
              Urgent Resident Assistance Request ({openSosAlerts.length})
            </div>
            {openSosAlerts.map((sos) => (
              <div key={sos.id} className="text-base font-bold">
                {sos.resident_name} (Room {sos.room_number}) — {sos.request_type}: “{sos.message}”
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            {openSosAlerts.map((sos) => (
              <button
                key={sos.id}
                onClick={async () => {
                  await apiFetch(`/api/assistance/${sos.id}/respond`, {
                    method: 'PATCH',
                    body: JSON.stringify({ responded_by: currentUser.full_name })
                  });
                  notify('success', `Responded to ${sos.resident_name}`);
                  await onRefresh();
                }}
                className="px-4 py-2.5 rounded-2xl bg-white text-red-700 font-bold text-sm hover:bg-red-50"
              >
                Mark Responded
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Caretaker Navigation Bar (Large Touch Targets) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { id: 'due_now', label: 'Due Now & Shift', icon: Clock, count: pendingDoses.length },
          { id: 'record_dose', label: 'Scan QR / Record Dose', icon: QrCode },
          { id: 'handover', label: 'Shift Handover & Incidents', icon: FileText },
          { id: 'stock', label: 'Check Stock & Request', icon: Package }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as CaretakerTab)}
              className={`flex items-center justify-between p-4 rounded-2xl font-bold text-sm transition border ${
                active
                  ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                  : 'bg-white text-slate-800 border-slate-200 hover:bg-teal-50/40'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Icon className="w-5 h-5" />
                <span>{tab.label}</span>
              </div>
              {tab.count !== undefined && (
                <span
                  className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded-lg ${
                    active ? 'bg-teal-800 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          TAB 1: DUE NOW, ASSIGNED RESIDENTS & SHIFT SUMMARY
         ===================================================================== */}
      {activeTab === 'due_now' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
                Active Caretaker Workspace • {currentUser.full_name}
              </span>
              <h2 className="text-2xl font-bold text-slate-900">
                {myShift
                  ? `${myShift.shift_name} Shift (${myShift.start_time} – ${myShift.end_time})`
                  : currentUser.shift || 'Daily Medication Round'}
              </h2>
              <p className="text-sm text-slate-600">
                Assigned Residents: <strong>{myResidents.length}</strong> • Doses Pending:{' '}
                <strong className="text-amber-700">{pendingDoses.length}</strong> • Completed:{' '}
                <strong className="text-emerald-700">{completedDoses.length}</strong> • Missed:{' '}
                <strong className="text-red-600">{missedDoses.length}</strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => {
                  setLookupMode('qr');
                  setActiveTab('record_dose');
                }}
                className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#0F766E] text-white font-bold text-sm hover:bg-teal-800 transition"
              >
                <QrCode className="w-5 h-5" />
                Quick QR Scanner
              </button>
              <button
                onClick={() => {
                  setLookupMode('manual');
                  setActiveTab('record_dose');
                }}
                className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#0284C7] text-white font-bold text-sm hover:bg-sky-700 transition"
              >
                <CheckCircle2 className="w-5 h-5" />
                Record Dose
              </button>
              <button
                onClick={() => {
                  setActiveTab('record_dose');
                  setShowMedicineBarcodeModal(true);
                }}
                className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 transition"
              >
                <Barcode className="w-5 h-5" />
                Scan Medicine Barcode
              </button>
              <button
                onClick={() =>
                  onOpenAiAssistant(
                    'Show me a quick summary of pending doses, special meal instructions, and handover priorities for my shift.'
                  )
                }
                className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-teal-50 text-[#0F766E] font-bold text-sm"
              >
                <Sparkles className="w-5 h-5" />
                Ask AI Shift Helper
              </button>
            </div>
          </div>

          {/* Pending & Due Now Doses (1-Click Administration Cards) */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Medicines Due Now & Upcoming ({pendingDoses.length})
            </h3>

            {data.schedules.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Pill className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-base font-bold text-slate-700">
                  No medication schedules due right now
                </p>
                <p className="text-sm text-slate-500">
                  Once the Administrator assigns residents and prescriptions, due doses appear here
                  for 1-tap recording.
                </p>
              </div>
            ) : pendingDoses.length === 0 ? (
              <div className="p-6 rounded-2xl bg-emerald-50 text-emerald-900 text-center font-semibold">
                All {completedDoses.length} scheduled doses for today have been recorded!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pendingDoses.map((sched) => (
                  <div
                    key={sched.id}
                    className="p-5 rounded-2xl border border-slate-200/90 bg-[#FAF9F5] flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-xs font-bold uppercase text-[#0F766E]">
                          Room {sched.room_number} • {sched.slot} ({sched.scheduled_time})
                        </span>
                        <h4 className="text-lg font-bold text-slate-900 mt-0.5">
                          {sched.resident_name}
                        </h4>
                        <p className="text-sm font-semibold text-slate-800 mt-1">
                          {sched.medicine_name} — {sched.dosage}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Instruction: <strong>{sched.special_instructions}</strong> • Route:{' '}
                          {sched.route}
                        </p>
                        {sched.allergies && sched.allergies !== 'None known' && (
                          <p className="text-xs font-bold text-red-600 mt-1">
                            Allergy Alert: {sched.allergies}
                          </p>
                        )}
                      </div>
                      <span className="text-lg font-bold text-[#0F766E] tabular-nums">
                        {sched.scheduled_time}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70">
                      <button
                        onClick={() => handleQuickDoseMark(sched, 'GIVEN')}
                        className="py-2.5 px-3 rounded-xl bg-[#0F766E] text-white font-bold text-xs hover:bg-teal-800 transition"
                      >
                        ✓ Mark Given
                      </button>
                      <button
                        onClick={() => {
                          const r = data.residents.find(
                            (x) => x.resident_code === sched.resident_code
                          );
                          if (r) setActiveResident(r);
                          setSelectedScheduleId(sched.id);
                          setDoseStatus('MISSED');
                          setActiveTab('record_dose');
                        }}
                        className="py-2.5 px-3 rounded-xl bg-amber-100 text-amber-900 font-bold text-xs hover:bg-amber-200 transition"
                      >
                        Missed
                      </button>
                      <button
                        onClick={() => {
                          const r = data.residents.find(
                            (x) => x.resident_code === sched.resident_code
                          );
                          if (r) setActiveResident(r);
                          setSelectedScheduleId(sched.id);
                          setDoseStatus('REFUSED');
                          setActiveTab('record_dose');
                        }}
                        className="py-2.5 px-3 rounded-xl bg-red-100 text-red-800 font-bold text-xs hover:bg-red-200 transition"
                      >
                        Refused
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: RECORD DOSE MODULE (QR SCANNER + MANUAL SEARCH)
         ===================================================================== */}
      {activeTab === 'record_dose' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-5">
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl">
              <button
                onClick={() => setLookupMode('qr')}
                className={`py-2.5 rounded-xl text-xs font-bold transition ${
                  lookupMode === 'qr' ? 'bg-white text-[#0F766E] shadow-xs' : 'text-slate-600'
                }`}
              >
                Option 1: Scan QR Code
              </button>
              <button
                onClick={() => setLookupMode('manual')}
                className={`py-2.5 rounded-xl text-xs font-bold transition ${
                  lookupMode === 'manual' ? 'bg-white text-[#0F766E] shadow-xs' : 'text-slate-600'
                }`}
              >
                Option 2: Manual Search
              </button>
            </div>

            {lookupMode === 'qr' ? (
              <div className="space-y-4">
                <div className="p-5 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-3">
                  <QrCode className="w-10 h-10 text-[#0F766E] mx-auto" />
                  <h4 className="text-sm font-bold text-slate-900">
                    Scan Resident Bedside / Wristband QR Badge
                  </h4>
                  <p className="text-xs text-slate-500">
                    Use device camera or enter/tap a resident’s unique <code>MC-QR-...</code> token
                    below.
                  </p>
                  {cameraActive ? (
                    <div className="space-y-2">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        className="w-full h-44 bg-black rounded-xl object-cover"
                      />
                      <button
                        onClick={() => setCameraActive(false)}
                        className="px-4 py-2 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold"
                      >
                        Stop Camera
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setCameraActive(true)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold"
                    >
                      <Camera className="w-4 h-4" />
                      Open Camera QR Scanner
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    value={qrInputToken}
                    onChange={(e) => setQrInputToken(e.target.value)}
                    placeholder="Enter or scan token (e.g. MC-QR-...)..."
                    className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                  <button
                    onClick={() => handleLookupQrToken()}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    Verify QR
                  </button>
                </div>

                {data.residents.length > 0 && (
                  <div className="space-y-1.5 pt-2">
                    <span className="text-[11px] font-semibold uppercase text-slate-400">
                      Quick-Scan Enrolled Resident Badges:
                    </span>
                    <div className="space-y-1.5">
                      {data.residents.map((r) => (
                        <button
                          key={r.resident_code}
                          onClick={() => {
                            setQrInputToken(r.qr_token);
                            handleLookupQrToken(r.qr_token);
                          }}
                          className="w-full p-2.5 rounded-xl bg-teal-50/70 hover:bg-teal-100 text-left flex items-center justify-between text-xs"
                        >
                          <span className="font-bold text-slate-900">
                            {r.full_name} (Room {r.room_number})
                          </span>
                          <span className="font-mono text-[#0F766E]">{r.qr_token}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    value={manualSearchQuery}
                    onChange={(e) => setManualSearchQuery(e.target.value)}
                    placeholder="Search by Resident Name, ID or Room Number..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {data.residents
                    .filter(
                      (r) =>
                        !manualSearchQuery.trim() ||
                        r.full_name.toLowerCase().includes(manualSearchQuery.toLowerCase()) ||
                        r.room_number.toLowerCase().includes(manualSearchQuery.toLowerCase()) ||
                        r.resident_code.toLowerCase().includes(manualSearchQuery.toLowerCase())
                    )
                    .map((r) => (
                      <button
                        key={r.resident_code}
                        onClick={() => setActiveResident(r)}
                        className={`w-full p-3 rounded-2xl text-left transition border ${
                          activeResident?.resident_code === r.resident_code
                            ? 'bg-teal-50 border-[#0F766E]'
                            : 'bg-slate-50 border-transparent hover:bg-slate-100'
                        }`}
                      >
                        <div className="font-bold text-sm text-slate-900">{r.full_name}</div>
                        <div className="text-xs text-slate-500">
                          {r.resident_code} • Room {r.room_number} • Allergies: {r.allergies}
                        </div>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Selected Resident Profile & Dose Recording Form */}
          <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-5">
            {!activeResident ? (
              <div className="py-16 text-center text-sm text-slate-500">
                Scan a resident QR code or search on the left to record a dose.
              </div>
            ) : (
              <>
                <div className="p-4 rounded-2xl bg-[#FAF9F5] border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-[#0F766E]">
                      {activeResident.resident_code} • Room {activeResident.room_number}
                    </span>
                    <h3 className="text-xl font-bold text-slate-900">{activeResident.full_name}</h3>
                    <p className="text-xs text-slate-600">
                      Conditions: {activeResident.medical_info || 'None'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-bold">
                    Allergies: {activeResident.allergies || 'None'}
                  </div>
                </div>

                {duplicateWarning && (
                  <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-800 font-semibold">
                    {duplicateWarning}
                  </div>
                )}

                {/* Camera Barcode Medicine & Batch Verification Bar */}
                <div className="p-4 rounded-2xl bg-teal-50/70 border border-teal-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F766E]">
                      <Barcode className="w-4 h-4" />
                      <span>Bedside Medicine &amp; Batch Barcode Verification</span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Scan the medicine strip barcode or batch number to automatically match the
                      scheduled dose and verify non-expired stock.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMedicineBarcodeModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-teal-800 transition shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                    Scan Medicine / Batch Barcode
                  </button>
                </div>

                {verifiedBarcodeInfo && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
                      verifiedBarcodeInfo.result.matchedBatch?.batch_status === 'EXPIRED'
                        ? 'bg-red-50 border-red-300 text-red-900'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {verifiedBarcodeInfo.result.matchedBatch?.batch_status === 'EXPIRED' ? (
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      <div>
                        <div className="font-bold">
                          Barcode Verified: {verifiedBarcodeInfo.result.medicine.name} (
                          {verifiedBarcodeInfo.result.medicine.medicine_code})
                        </div>
                        <div className="text-[11px]">
                          {verifiedBarcodeInfo.result.matchedBatch
                            ? `Batch ${verifiedBarcodeInfo.result.matchedBatch.batch_number} • Expiry: ${verifiedBarcodeInfo.result.matchedBatch.expiry_date} (${verifiedBarcodeInfo.result.matchedBatch.batch_status})`
                            : `Usable Stock: ${
                                verifiedBarcodeInfo.result.inventory?.available_quantity ?? 0
                              } units`}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setVerifiedBarcodeInfo(null)}
                      className="text-[11px] underline font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                )}

                <form onSubmit={handleSubmitRecordDose} className="space-y-4">
                  <div>
                    <label className="text-xs font-bold text-slate-700">
                      Select Scheduled Medicine Dose
                    </label>
                    {activeResidentSchedules.length === 0 ? (
                      <p className="text-xs text-slate-500 mt-2">
                        No scheduled doses found for {activeResident.full_name} today.
                      </p>
                    ) : (
                      <div className="space-y-2 mt-2">
                        {activeResidentSchedules.map((s) => (
                          <label
                            key={s.id}
                            className={`flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer text-xs ${
                              selectedScheduleId === s.id
                                ? 'border-[#0F766E] bg-teal-50/60'
                                : 'border-slate-200 bg-white'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <input
                                type="radio"
                                name="schedule_id"
                                checked={selectedScheduleId === s.id}
                                onChange={() => {
                                  setSelectedScheduleId(s.id);
                                  setDuplicateWarning(null);
                                }}
                              />
                              <div>
                                <div className="font-bold text-sm text-slate-900">
                                  {s.scheduled_time} — {s.medicine_name} ({s.dosage})
                                </div>
                                <div className="text-slate-500">{s.special_instructions}</div>
                              </div>
                            </div>
                            <span
                              className={`font-bold ${
                                s.status === 'PENDING'
                                  ? 'text-amber-700'
                                  : s.status === 'GIVEN'
                                  ? 'text-emerald-700'
                                  : 'text-red-600'
                              }`}
                            >
                              {s.status}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700">Administration Status</label>
                    <div className="grid grid-cols-3 gap-2 mt-1.5">
                      {(['GIVEN', 'MISSED', 'REFUSED'] as const).map((st) => (
                        <button
                          type="button"
                          key={st}
                          onClick={() => setDoseStatus(st)}
                          className={`py-2.5 rounded-xl font-bold text-xs border transition ${
                            doseStatus === st
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700">
                      Caretaker Remarks / Clinical Notes{' '}
                      {(doseStatus === 'MISSED' || doseStatus === 'REFUSED') && '*'}
                    </label>
                    <textarea
                      rows={2}
                      value={doseRemarks}
                      onChange={(e) => setDoseRemarks(e.target.value)}
                      placeholder="Enter administration notes (required if Missed or Refused)..."
                      className="w-full mt-1 p-3 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={!selectedScheduleId}
                    className="w-full py-3.5 rounded-2xl bg-[#0F766E] text-white font-bold text-sm hover:bg-teal-800 transition disabled:opacity-40"
                  >
                    Confirm & Record Medication Dose
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: SMART SHIFT HANDOVER & INCIDENT REPORTING
         ===================================================================== */}
      {activeTab === 'handover' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-slate-900">Submit Smart Shift Handover</h3>
            <div className="p-4 rounded-2xl bg-teal-50/70 text-xs space-y-1 text-slate-700">
              <div>
                <strong>Auto-Compiled Shift Metrics:</strong>
              </div>
              <div>
                • Completed Doses: <strong>{completedDoses.length}</strong> | Pending:{' '}
                <strong>{pendingDoses.length}</strong> | Missed/Refused:{' '}
                <strong>{missedDoses.length}</strong>
              </div>
              <div>
                • Low-Stock Alerts: <strong>{data.kpis.lowStockCount}</strong>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700">Resident Observations *</label>
                <textarea
                  rows={2}
                  value={criticalResidentNotes}
                  onChange={(e) => setCriticalResidentNotes(e.target.value)}
                  placeholder="Note any resident BP changes, sleep issues, or special care..."
                  className="w-full mt-1 p-3 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700">
                  Follow-up Instructions for Next Shift *
                </label>
                <textarea
                  rows={2}
                  value={handoverNotes}
                  onChange={(e) => setHandoverNotes(e.target.value)}
                  placeholder="Instructions for incoming caretaker..."
                  className="w-full mt-1 p-3 rounded-xl border border-slate-200"
                />
              </div>
              <button
                onClick={async () => {
                  await apiFetch('/api/handovers', {
                    method: 'POST',
                    body: JSON.stringify({
                      caretaker_id: currentUser.id,
                      caretaker_name: currentUser.full_name,
                      shift_name: myShift?.shift_name || currentUser.shift || 'Morning Shift',
                      resident_observations: criticalResidentNotes,
                      stock_issues: `${data.kpis.lowStockCount} low stock items`,
                      followup_instructions: handoverNotes
                    })
                  });
                  setHandoverNotes('');
                  setCriticalResidentNotes('');
                  notify('success', 'Shift handover logged for incoming staff');
                  await onRefresh();
                }}
                className="w-full py-3 rounded-2xl bg-[#0F766E] text-white font-bold text-xs"
              >
                Submit Shift Handover
              </button>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-100">
              <h4 className="text-xs font-bold uppercase text-slate-400">Recent Shift Handovers</h4>
              {data.handovers.map((h) => (
                <div
                  key={h.id}
                  className="p-3.5 rounded-2xl bg-slate-50 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {h.caretaker_name} ({h.shift_name})
                    </div>
                    <div className="text-slate-600">
                      {h.resident_observations} — {h.followup_instructions}
                    </div>
                  </div>
                  {!h.acknowledged_by ? (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/handovers/${h.id}/acknowledge`, {
                          method: 'PATCH',
                          body: JSON.stringify({ acknowledged_by: currentUser.full_name })
                        });
                        notify('success', 'Handover acknowledged');
                        await onRefresh();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#0284C7] text-white font-bold"
                    >
                      Acknowledge
                    </button>
                  ) : (
                    <span className="text-emerald-700 font-semibold">
                      Ack by {h.acknowledged_by}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4 text-xs">
            <h3 className="text-base font-bold text-slate-900">
              Log Resident Incident / Observation
            </h3>
            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700">Resident</label>
                <select
                  value={incidentForm.resident_code}
                  onChange={(e) =>
                    setIncidentForm({ ...incidentForm, resident_code: e.target.value })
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
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700">Incident Type</label>
                  <select
                    value={incidentForm.incident_type}
                    onChange={(e) =>
                      setIncidentForm({ ...incidentForm, incident_type: e.target.value })
                    }
                    className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  >
                    <option value="Clinical Observation">Clinical Observation</option>
                    <option value="Medication Refusal">Medication Refusal</option>
                    <option value="Fall">Fall Incident</option>
                    <option value="SOS Emergency">Emergency Escalation</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700">Severity</label>
                  <select
                    value={incidentForm.severity}
                    onChange={(e) => setIncidentForm({ ...incidentForm, severity: e.target.value })}
                    className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                  >
                    <option value="info">Info</option>
                    <option value="warning">Warning</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="font-bold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={incidentForm.description}
                  onChange={(e) =>
                    setIncidentForm({ ...incidentForm, description: e.target.value })
                  }
                  className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <button
                onClick={async () => {
                  const resObj = data.residents.find(
                    (r) => r.resident_code === incidentForm.resident_code
                  );
                  if (!resObj || !incidentForm.description) {
                    notify('error', 'Select resident and enter description');
                    return;
                  }
                  await apiFetch('/api/incidents', {
                    method: 'POST',
                    body: JSON.stringify({
                      ...incidentForm,
                      resident_name: resObj.full_name,
                      reported_by: currentUser.full_name
                    })
                  });
                  setIncidentForm({ ...incidentForm, description: '' });
                  notify('success', 'Incident logged & administrator notified');
                  await onRefresh();
                }}
                className="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold"
              >
                Submit Incident Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: STOCK AVAILABILITY & REPLENISHMENT REQUEST
         ===================================================================== */}
      {activeTab === 'stock' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-slate-900">Medicine Stock Availability</h3>
            {data.inventory.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No inventory items yet.</p>
            ) : (
              <div className="space-y-2.5">
                {data.inventory.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3.5 rounded-2xl bg-slate-50 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{inv.medicine_name}</div>
                      <div className="text-slate-500">Location: {inv.storage_location}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-sm tabular-nums">
                        {inv.available_quantity} units
                      </div>
                      <span
                        className={
                          inv.is_low_stock ? 'text-amber-700 font-semibold' : 'text-emerald-700'
                        }
                      >
                        {inv.is_low_stock ? 'Low Stock' : 'Available'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4 text-xs">
            <h3 className="text-base font-bold text-slate-900">Request Medicine Replenishment</h3>
            <div>
              <label className="font-bold text-slate-700">Select Medicine</label>
              <select
                value={stockRequestForm.medicine_code}
                onChange={(e) =>
                  setStockRequestForm({ ...stockRequestForm, medicine_code: e.target.value })
                }
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
              >
                <option value="">Choose Medicine...</option>
                {data.medicines.map((m) => (
                  <option key={m.medicine_code} value={m.medicine_code}>
                    {m.name} ({m.medicine_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-700">Requested Quantity</label>
              <input
                type="number"
                value={stockRequestForm.requested_quantity}
                onChange={(e) =>
                  setStockRequestForm({
                    ...stockRequestForm,
                    requested_quantity: Number(e.target.value)
                  })
                }
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700">Reason / Urgency</label>
              <input
                value={stockRequestForm.notes}
                onChange={(e) =>
                  setStockRequestForm({ ...stockRequestForm, notes: e.target.value })
                }
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
              />
            </div>
            <button
              onClick={async () => {
                if (!stockRequestForm.medicine_code) {
                  notify('error', 'Please select a medicine');
                  return;
                }
                await apiFetch('/api/reorders', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...stockRequestForm,
                    requested_by: currentUser.full_name
                  })
                });
                notify('success', 'Submitted stock request to Administrator');
                await onRefresh();
              }}
              className="w-full py-3 rounded-2xl bg-[#0F766E] text-white font-bold"
            >
              Submit Stock Request
            </button>
          </div>
        </div>
      )}

      {/* Camera Medicine & Batch Barcode Scanner Modal for Caretaker */}
      <CameraBarcodeScannerModal
        isOpen={showMedicineBarcodeModal}
        onClose={() => setShowMedicineBarcodeModal(false)}
        mode="caretaker_dose"
        title="Caretaker Medicine & Batch Barcode Verification"
        subtitle="Scan the medicine barcode or batch number before administering a dose to verify the right medicine, non-expired batch, and scheduled resident dose."
        medicines={data.medicines}
        batches={data.batches}
        apiFetch={apiFetch}
        onSelectResolvedMedicine={(resolved, scannedCode) => {
          setVerifiedBarcodeInfo({ scannedCode, result: resolved });

          // Also pre-select in stock request form if on stock tab
          setStockRequestForm((prev) => ({
            ...prev,
            medicine_code: resolved.medicine.medicine_code,
          }));

          if (resolved.matchedBatch?.batch_status === 'EXPIRED') {
            notify(
              'error',
              `SAFETY ALERT: Scanned batch ${resolved.matchedBatch.batch_number} for ${resolved.medicine.name} is EXPIRED (${resolved.matchedBatch.expiry_date}). Do NOT administer!`
            );
            return;
          }

          // Match against activeResident's schedules first, or any resident's pending schedule for this medicine
          const matchingForActive = activeResidentSchedules.find(
            (s) =>
              s.medicine_code === resolved.medicine.medicine_code && s.status === 'PENDING'
          ) || activeResidentSchedules.find(
            (s) => s.medicine_code === resolved.medicine.medicine_code
          );

          if (matchingForActive) {
            setSelectedScheduleId(matchingForActive.id);
            setDoseStatus('GIVEN');
            setDoseRemarks(
              resolved.matchedBatch
                ? `Verified via barcode (${scannedCode}, Batch ${resolved.matchedBatch.batch_number})`
                : `Verified via barcode (${scannedCode})`
            );
            notify(
              'success',
              `Matched ${resolved.medicine.name} for ${activeResident?.full_name}`
            );
          } else {
            // Check if another resident has this medicine scheduled today
            const otherSched = data.schedules.find(
              (s) =>
                s.medicine_code === resolved.medicine.medicine_code &&
                s.status === 'PENDING'
            ) || data.schedules.find(
              (s) => s.medicine_code === resolved.medicine.medicine_code
            );

            if (otherSched) {
              const targetRes = data.residents.find(
                (r) => r.resident_code === otherSched.resident_code
              );
              if (targetRes) {
                setActiveResident(targetRes);
              }
              setSelectedScheduleId(otherSched.id);
              setDoseStatus('GIVEN');
              setDoseRemarks(
                resolved.matchedBatch
                  ? `Verified via barcode (${scannedCode}, Batch ${resolved.matchedBatch.batch_number})`
                  : `Verified via barcode (${scannedCode})`
              );
              notify(
                'success',
                `Identified ${resolved.medicine.name} — switched to ${otherSched.resident_name}'s due dose`
              );
            } else {
              notify(
                'info',
                `Verified ${resolved.medicine.name} (${resolved.medicine.medicine_code}), but no dose is scheduled for it today.`
              );
            }
          }
        }}
      />
    </div>
  );
};
