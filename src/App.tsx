import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ShieldCheck, UserCheck, HeartHandshake, Bell, Sparkles, WifiOff,
  Download, X, FileSpreadsheet
} from 'lucide-react';
import { AppStateData, UserAccount, MedicationScheduleItem } from './types';
import { AdminWorkspace, AdminTab } from './components/AdminWorkspace';
import { CaretakerWorkspace, CaretakerTab } from './components/CaretakerWorkspace';
import { ResidentWorkspace } from './components/ResidentWorkspace';
import { GeminiAssistantDrawer } from './components/GeminiAssistantDrawer';
import {
  saveOfflineStateSnapshot,
  loadOfflineStateSnapshot,
  enqueueOfflineDoseAction,
  getQueuedDoseActions,
  removeQueuedDoseActions
} from './utils/offlineSync';
import {
  getAccessToken,
  logoutGoogle,
  subscribeGoogleAuth
} from './utils/googleAuth';
import { shouldAutoPushSheet } from './utils/medicationLogic';

type WorkspaceMode = 'ADMIN' | 'CARETAKER' | 'RESIDENT';

export default function App() {
  const [data, setData] = useState<AppStateData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedDate, setSelectedDate] = useState<string>('2026-11-14');

  // Current Authenticated User & Active Interface Mode
  const [currentUser, setCurrentUser] = useState<UserAccount>({
    id: 1,
    username: 'admin@anandyatri.org',
    full_name: 'Dr. Vishwanath Kulkarni',
    role: 'admin',
    shift: 'Administration',
    phone: '+91 831-2408110',
    active: 1
  });
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('ADMIN');
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [caretakerTab, setCaretakerTab] = useState<CaretakerTab>('due_now');

  // Login Switch Modal
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginUsername, setLoginUsername] = useState('admin@anandyatri.org');
  const [loginPassword, setLoginPassword] = useState('admin123');

  // Notifications Drawer
  const [showNotifications, setShowNotifications] = useState(false);

  // Gemini AI Assistant Drawer
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);
  const [aiResidentCode, setAiResidentCode] = useState<string | undefined>(undefined);

  // Offline / PWA state
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [queuedCount, setQueuedCount] = useState<number>(0);
  const [deferredPwaPrompt, setDeferredPwaPrompt] = useState<any>(null);

  // Google Sheets Auto-Sync state (OAuth token remains strictly in memory via googleAuth.ts)
  const [googleSignedIn, setGoogleSignedIn] = useState<boolean>(Boolean(getAccessToken()));
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(false);
  const [autoSyncStatus, setAutoSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const autoSyncEnabledRef = useRef<boolean>(false);
  const syncTimerRef = useRef<number | null>(null);
  const isPushingSheetRef = useRef<boolean>(false);
  const pendingSheetPushRef = useRef<boolean>(false);

  useEffect(() => {
    autoSyncEnabledRef.current = autoSyncEnabled;
  }, [autoSyncEnabled]);

  useEffect(() => {
    const unsub = subscribeGoogleAuth((session) => {
      const signedIn = Boolean(session?.accessToken);
      setGoogleSignedIn(signedIn);
      if (!signedIn) {
        setAutoSyncEnabled(false);
        setAutoSyncStatus('idle');
      }
    });
    return () => unsub();
  }, []);

  // Toast Notification Banner
  const [toast, setToast] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const notify = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const runAutoPushToSheet = useCallback(async () => {
    const token = getAccessToken();
    if (!token || !autoSyncEnabledRef.current) return;

    if (isPushingSheetRef.current) {
      pendingSheetPushRef.current = true;
      return;
    }

    isPushingSheetRef.current = true;
    setAutoSyncStatus('syncing');
    try {
      const res = await fetch('/api/sheets/sync-push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-user-id': String(currentUser.id),
          'x-user-role': currentUser.role,
          'x-user-name': currentUser.full_name
        },
        body: JSON.stringify({})
      });
      const json = await res.json().catch(() => ({}));
      const errText = String(json.error || '');
      const needsReauth =
        res.status === 401 ||
        json.code === 'INSUFFICIENT_SCOPE' ||
        errText.toLowerCase().includes('insufficient authentication scopes') ||
        errText.toLowerCase().includes('missing google sheets edit permission');
      if (needsReauth) {
        await logoutGoogle();
        setAutoSyncEnabled(false);
        setAutoSyncStatus('error');
        const msg =
          errText ||
          'Google sign-in is missing Sheets edit permission. Sign in with Google again and check the edit permission box.';
        setData((prev) =>
          prev
            ? {
                ...prev,
                sheetsStatus: {
                  ...prev.sheetsStatus,
                  lastError: msg
                }
              }
            : prev
        );
        notify('error', msg);
        return;
      }
      if (!res.ok) {
        setAutoSyncStatus('error');
        setData((prev) =>
          prev
            ? {
                ...prev,
                sheetsStatus: {
                  ...prev.sheetsStatus,
                  lastError: errText || 'Auto-sync to Google Sheet failed'
                }
              }
            : prev
        );
        notify('error', errText || 'Auto-sync to Google Sheet failed');
        return;
      }
      if (json.sheetsStatus) {
        setData((prev) => (prev ? { ...prev, sheetsStatus: json.sheetsStatus } : prev));
      }
      setAutoSyncStatus('synced');
    } catch {
      setAutoSyncStatus('error');
    } finally {
      isPushingSheetRef.current = false;
      if (pendingSheetPushRef.current && autoSyncEnabledRef.current && getAccessToken()) {
        pendingSheetPushRef.current = false;
        void runAutoPushToSheet();
      }
    }
  }, [currentUser, notify]);

  const scheduleAutoPushToSheet = useCallback(() => {
    if (!autoSyncEnabledRef.current || !getAccessToken()) return;
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void runAutoPushToSheet();
    }, 800);
  }, [runAutoPushToSheet]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  // Authenticated API helper passing x-user-role and x-user-name
  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-user-id': String(currentUser.id),
        'x-user-role': currentUser.role,
        'x-user-name': currentUser.full_name,
        ...((options.headers as Record<string, string>) || {})
      };
      const res = await fetch(url, { ...options, headers });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }
      if (shouldAutoPushSheet(url, options.method)) {
        scheduleAutoPushToSheet();
      }
      return json;
    },
    [currentUser, scheduleAutoPushToSheet]
  );

  const fetchState = useCallback(async () => {
    try {
      const payload = (await apiFetch(`/api/state?date=${selectedDate}`)) as AppStateData;
      setData(payload);
      await saveOfflineStateSnapshot(payload);
      const q = await getQueuedDoseActions();
      setQueuedCount(q.length);
    } catch {
      const cached = await loadOfflineStateSnapshot<AppStateData>();
      if (cached?.payload) {
        setData(cached.payload);
      }
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selectedDate]);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  // Online / Offline & PWA install listener
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      const queued = await getQueuedDoseActions();
      if (queued.length > 0) {
        try {
          const res = await apiFetch('/api/doses/sync-offline', {
            method: 'POST',
            body: JSON.stringify({ items: queued })
          });
          await removeQueuedDoseActions(
            [...(res.syncedIds || []), ...(res.skippedDuplicates || [])]
          );
          await fetchState();
          notify('success', `Synchronized ${queued.length} offline dose records`);
        } catch {
          // retain in queue if network unstable
        }
      }
    };
    const handleOffline = () => setIsOnline(false);
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPwaPrompt(e);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, [apiFetch, fetchState, notify]);

  const handleRecordDoseWithOfflineFallback = async (
    schedule: MedicationScheduleItem,
    payload: {
      status: 'GIVEN' | 'MISSED' | 'REFUSED';
      notes: string;
      caretaker_id: number;
      caretaker_name: string;
    }
  ) => {
    const clientSyncId = `sync-${schedule.id}-${Date.now()}`;
    if (!navigator.onLine) {
      await enqueueOfflineDoseAction({
        client_sync_id: clientSyncId,
        schedule_id: schedule.id,
        resident_id: schedule.resident_code,
        medicine_id: schedule.medicine_code,
        status: payload.status,
        caretaker_id: payload.caretaker_id,
        caretaker_name: payload.caretaker_name,
        notes: payload.notes,
        administered_at: new Date().toISOString(),
        queued_at: new Date().toISOString()
      });
      const q = await getQueuedDoseActions();
      setQueuedCount(q.length);
      notify('info', 'Offline: Dose saved to local queue & will auto-sync when online.');
      return;
    }

    await apiFetch('/api/doses/record', {
      method: 'POST',
      body: JSON.stringify({
        schedule_id: schedule.id,
        ...payload,
        client_sync_id: clientSyncId,
        selectedDate
      })
    });
    notify('success', `Recorded dose as ${payload.status}`);
    await fetchState();
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginUsername, password: loginPassword })
      });
      setCurrentUser(res.user);
      setWorkspaceMode(res.user.role === 'admin' ? 'ADMIN' : 'CARETAKER');
      setShowLoginModal(false);
      notify('success', `Signed in as ${res.user.full_name} (${res.user.role})`);
    } catch (err: any) {
      notify('error', err.message || 'Invalid credentials');
    }
  };

  const handleSwitchWorkspace = (target: WorkspaceMode) => {
    if (target === 'ADMIN') {
      if (currentUser.role !== 'admin' && data) {
        const adminAccount = data.users.find((u) => u.role === 'admin') || {
          id: 1,
          username: 'admin@anandyatri.org',
          full_name: 'Dr. Vishwanath Kulkarni',
          role: 'admin' as const,
          shift: 'Administration',
          phone: '+91 831-2408110',
          active: 1
        };
        setCurrentUser(adminAccount);
      }
      setWorkspaceMode('ADMIN');
    } else if (target === 'CARETAKER') {
      if (data && currentUser.role !== 'caretaker') {
        const caretakerAccount = data.users.find((u) => u.role === 'caretaker');
        if (caretakerAccount) {
          setCurrentUser(caretakerAccount);
        }
      }
      setWorkspaceMode('CARETAKER');
    } else {
      setWorkspaceMode('RESIDENT');
    }
  };

  if (loading || !data) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center p-6">
        <div className="bg-white rounded-3xl p-8 border border-slate-200/80 shadow-xs text-center space-y-3 max-w-sm w-full">
          <div className="w-10 h-10 rounded-2xl bg-[#0F766E] text-white flex items-center justify-center mx-auto font-bold">
            M
          </div>
          <h2 className="text-lg font-bold text-slate-900">Loading MediCare Clinical Suite</h2>
          <p className="text-xs text-slate-500">Anand Yatri Old Age Home • Belagavi</p>
        </div>
      </div>
    );
  }

  const unreadNotifications = data.notifications.filter((n) => n.is_read === 0);

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-slate-900 flex flex-col">
      {/* TOP NAVIGATION HEADER */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#0F766E] text-white flex items-center justify-center font-extrabold text-lg shadow-xs">
              M
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base tracking-tight text-slate-900">
                  MediCare
                </span>
                <span className="text-xs font-semibold text-[#0F766E]">
                  Anand Yatri Old Age Home
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Smart Medication & Elderly Wellness Platform • Belagavi
              </p>
            </div>
          </div>

          {/* 3 Separate Role Interface Switcher (Admin Panel | Caretaker Panel | Resident Panel) */}
          <div className="flex items-center bg-slate-100 p-1 rounded-2xl border border-slate-200/70">
            <button
              onClick={() => handleSwitchWorkspace('ADMIN')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                workspaceMode === 'ADMIN'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>1. Admin Panel</span>
            </button>
            <button
              onClick={() => handleSwitchWorkspace('CARETAKER')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                workspaceMode === 'CARETAKER'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>2. Caretaker Panel</span>
            </button>
            <button
              onClick={() => handleSwitchWorkspace('RESIDENT')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                workspaceMode === 'RESIDENT'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <HeartHandshake className="w-4 h-4" />
              <span>3. Resident Panel</span>
            </button>
          </div>

          {/* Right Controls: Date Selector, AI Assistant, Notifications, Auth */}
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-slate-50"
            />

            <button
              onClick={() => {
                setAiInitialPrompt(undefined);
                setAiDrawerOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 text-[#0F766E] hover:bg-teal-100 text-xs font-bold transition"
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">Gemini AI</span>
            </button>

            <button
              onClick={() => setShowNotifications(!showNotifications)}
              className="relative p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
              title="Clinical Alerts & Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadNotifications.length}
                </span>
              )}
            </button>

            {deferredPwaPrompt && (
              <button
                onClick={async () => {
                  deferredPwaPrompt.prompt();
                  await deferredPwaPrompt.userChoice;
                  setDeferredPwaPrompt(null);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Install App
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setWorkspaceMode('ADMIN');
                setAdminTab('sheets');
              }}
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                !data?.sheetsStatus?.connected
                  ? 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  : !googleSignedIn
                  ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                  : autoSyncEnabled
                  ? autoSyncStatus === 'error'
                    ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
              title="Open Google Sheets sync settings"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>
                {!data?.sheetsStatus?.connected
                  ? 'Sheet: Not connected'
                  : !googleSignedIn
                  ? 'Sheet: Read-only'
                  : autoSyncEnabled
                  ? autoSyncStatus === 'syncing'
                    ? 'Sheet: Syncing...'
                    : autoSyncStatus === 'error'
                    ? 'Sheet: Sync Error'
                    : 'Sheet: Auto-Sync On'
                  : 'Sheet: Manual'}
              </span>
            </button>

            <button
              onClick={() => setShowLoginModal(true)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {currentUser.full_name.split(' ')[0]} ({currentUser.role.toUpperCase()})
            </button>
          </div>
        </div>
      </header>

      {/* TOAST FEEDBACK BANNER */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 text-xs font-medium">
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* OFFLINE QUEUE BANNER */}
      {(!isOnline || queuedCount > 0) && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4" />
          <span>
            {!isOnline
              ? 'Offline Mode Active — Dose logs are cached locally and will auto-sync.'
              : `${queuedCount} offline dose action(s) pending synchronization.`}
          </span>
        </div>
      )}

      {/* MAIN WORKSPACE CONTAINER */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {workspaceMode === 'ADMIN' && (
          <AdminWorkspace
            data={data}
            activeTab={adminTab}
            setActiveTab={setAdminTab}
            apiFetch={apiFetch}
            onRefresh={fetchState}
            notify={notify}
            autoSyncEnabled={autoSyncEnabled}
            autoSyncStatus={autoSyncStatus}
            googleSignedIn={googleSignedIn}
            onSetAutoSyncEnabled={(enabled) => {
              setAutoSyncEnabled(enabled);
              autoSyncEnabledRef.current = enabled;
              if (enabled && getAccessToken()) {
                void runAutoPushToSheet();
              }
            }}
            onOpenAiAssistant={(prompt) => {
              setAiInitialPrompt(prompt);
              setAiResidentCode(undefined);
              setAiDrawerOpen(true);
            }}
          />
        )}

        {workspaceMode === 'CARETAKER' && (
          <CaretakerWorkspace
            data={data}
            currentUser={currentUser}
            activeTab={caretakerTab}
            setActiveTab={setCaretakerTab}
            apiFetch={apiFetch}
            onRefresh={fetchState}
            notify={notify}
            onOpenAiAssistant={(prompt) => {
              setAiInitialPrompt(prompt);
              setAiResidentCode(undefined);
              setAiDrawerOpen(true);
            }}
            onRecordDoseWithOfflineFallback={handleRecordDoseWithOfflineFallback}
          />
        )}

        {workspaceMode === 'RESIDENT' && (
          <ResidentWorkspace
            data={data}
            apiFetch={apiFetch}
            onRefresh={fetchState}
            notify={notify}
            onOpenAiAssistant={(prompt, resCode) => {
              setAiInitialPrompt(prompt);
              setAiResidentCode(resCode);
              setAiDrawerOpen(true);
            }}
          />
        )}
      </main>

      {/* NOTIFICATIONS DRAWER */}
      {showNotifications && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="bg-white w-full max-w-md h-full p-6 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">
                  Clinical Alerts & Notifications ({unreadNotifications.length} unread)
                </h3>
                <button
                  onClick={() => setShowNotifications(false)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {data.notifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-12 text-center">
                  No active alerts or notifications.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-3.5 rounded-2xl border text-xs ${
                        n.is_read
                          ? 'bg-slate-50 border-slate-100 text-slate-500'
                          : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-bold ${
                            n.severity === 'critical'
                              ? 'text-red-600'
                              : n.severity === 'warning'
                              ? 'text-amber-600'
                              : 'text-[#0F766E]'
                          }`}
                        >
                          {n.title}
                        </span>
                        <span className="text-[10px] text-slate-400">{n.created_at}</span>
                      </div>
                      <p className="mt-1">{n.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {unreadNotifications.length > 0 && (
              <button
                onClick={async () => {
                  await apiFetch('/api/notifications/read-all', { method: 'POST' });
                  await fetchState();
                }}
                className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
              >
                Mark All Read
              </button>
            )}
          </div>
        </div>
      )}

      {/* STAFF LOGIN MODAL */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleLoginSubmit}
            className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Switch Staff Account</h3>
              <button
                type="button"
                onClick={() => setShowLoginModal(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="font-semibold text-slate-700">Email / Username</label>
              <input
                required
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full mt-1 p-2.5 rounded-xl border border-slate-200"
              />
            </div>
            <div className="text-[11px] text-slate-500">
              Default Admin: <code>admin@anandyatri.org</code> / <code>admin123</code>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowLoginModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white font-semibold"
              >
                Sign In
              </button>
            </div>
          </form>
        </div>
      )}

      {/* GEMINI AI ASSISTANT DRAWER */}
      <GeminiAssistantDrawer
        isOpen={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        roleMode={workspaceMode}
        residentCode={aiResidentCode}
        initialPrompt={aiInitialPrompt}
        apiFetch={apiFetch}
      />
    </div>
  );
}
