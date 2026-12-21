import React, { useState, useEffect } from 'react';
import {
  PhoneCall, ShieldAlert, Volume2, Sparkles, Clock,
  MapPin, HelpCircle, User, Globe
} from 'lucide-react';
import { AppStateData, Resident } from '../types';

interface ResidentWorkspaceProps {
  data: AppStateData;
  apiFetch: (url: string, options?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', text: string) => void;
  onOpenAiAssistant: (prompt?: string, residentCode?: string) => void;
}

export const ResidentWorkspace: React.FC<ResidentWorkspaceProps> = ({
  data,
  apiFetch,
  onRefresh,
  notify,
  onOpenAiAssistant
}) => {
  const [lang, setLang] = useState<'en' | 'kn'>('en');
  const [selectedResidentCode, setSelectedResidentCode] = useState<string>(
    data.residents[0]?.resident_code || ''
  );
  const [showSosConfirm, setShowSosConfirm] = useState(false);

  useEffect(() => {
    if (!selectedResidentCode && data.residents.length > 0) {
      setSelectedResidentCode(data.residents[0].resident_code);
    }
  }, [data.residents, selectedResidentCode]);

  const resident: Resident | null =
    data.residents.find((r) => r.resident_code === selectedResidentCode) ||
    data.residents[0] ||
    null;

  const mySchedules = resident
    ? data.schedules.filter((s) => s.resident_code === resident.resident_code)
    : [];
  const myPrescriptions = resident
    ? data.prescriptions.filter(
        (p) => p.resident_code === resident.resident_code && p.active === 1
      )
    : [];

  const speakText = (text: string) => {
    if (!('speechSynthesis' in window)) {
      notify('info', text);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'kn' ? 'kn-IN' : 'en-IN';
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  };

  const handleSendAssistance = async (
    type: 'SOS_EMERGENCY' | 'CALL_CARETAKER' | 'ASK_HELP',
    customMsg: string
  ) => {
    if (!resident) return;
    try {
      await apiFetch('/api/assistance', {
        method: 'POST',
        body: JSON.stringify({
          resident_code: resident.resident_code,
          resident_name: resident.full_name,
          room_number: resident.room_number,
          request_type: type,
          message: customMsg
        })
      });
      setShowSosConfirm(false);
      const confirmationText =
        lang === 'kn'
          ? 'ಸಹಾಯಕ್ಕಾಗಿ ಕೇರ್‌ಟೇಕರ್‌ಗೆ ಸಂದೇಶ ಕಳುಹಿಸಲಾಗಿದೆ.'
          : 'Your caretaker has been alerted and is on the way!';
      notify('success', confirmationText);
      speakText(confirmationText);
      await onRefresh();
    } catch (err: any) {
      notify('error', err.message || 'Could not send request');
    }
  };

  if (!resident) {
    return (
      <div className="bg-white rounded-3xl p-10 border border-slate-200 text-center space-y-4 max-w-2xl mx-auto my-8">
        <User className="w-14 h-14 text-[#0F766E] mx-auto" />
        <h2 className="text-2xl font-bold text-slate-900">
          {lang === 'kn' ? 'ನಿವಾಸಿಗಳ ವಿವರ ಲಭ್ಯವಿಲ್ಲ' : 'No Resident Profile Enrolled Yet'}
        </h2>
        <p className="text-lg text-slate-600">
          {lang === 'kn'
            ? 'ದಯವಿಟ್ಟು ಅಡ್ಮಿನ್ ಪ್ಯಾನೆಲ್‌ನಲ್ಲಿ ಮೊದಲ ನಿವಾಸಿಯನ್ನು ಸೇರಿಸಿ.'
            : 'Please ask the Administrator to enroll a resident profile first so your daily medicines and reminders appear here.'}
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Top Elderly-Friendly Header & Language Switcher */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-sm font-bold uppercase tracking-wider text-[#0F766E]">
            {lang === 'kn'
              ? 'ಆನಂದ ಯಾತ್ರಿ ವೃದ್ಧಾಶ್ರಮ, ಬೆಳಗಾವಿ'
              : 'Anand Yatri Old Age Home • Resident View'}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
            {lang === 'kn' ? `ನಮಸ್ಕಾರ, ${resident.full_name}` : `Namaskara, ${resident.full_name}`}
          </h1>
          <p className="text-base text-slate-600">
            {lang === 'kn'
              ? `ಕೊಠಡಿ ಸಂಖ್ಯೆ: ${resident.room_number} • ಕೇರ್‌ಟೇಕರ್: ${
                  resident.caretaker_name || 'ನಿಯೋಜಿಸಲಾಗಿಲ್ಲ'
                }`
              : `Room ${resident.room_number} • Assigned Caretaker: ${
                  resident.caretaker_name || 'Duty Nurse'
                }`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {data.residents.length > 1 && (
            <select
              value={resident.resident_code}
              onChange={(e) => setSelectedResidentCode(e.target.value)}
              className="px-4 py-3 rounded-2xl border border-slate-300 text-base font-bold bg-slate-50"
            >
              {data.residents.map((r) => (
                <option key={r.resident_code} value={r.resident_code}>
                  {r.full_name} (Rm {r.room_number})
                </option>
              ))}
            </select>
          )}

          <button
            onClick={() => setLang(lang === 'en' ? 'kn' : 'en')}
            className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-slate-900 text-white text-base font-bold"
          >
            <Globe className="w-5 h-5" />
            {lang === 'en' ? 'ಕನ್ನಡ (Kannada)' : 'English'}
          </button>
        </div>
      </div>

      {/* 4 Giant Action Buttons: Emergency SOS, Call Caretaker, Ask for Help, Voice Assistant */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          onClick={() => setShowSosConfirm(true)}
          className="p-6 rounded-3xl bg-[#DC2626] hover:bg-red-700 text-white text-left flex flex-col justify-between gap-4 shadow-md transition"
        >
          <ShieldAlert className="w-10 h-10" />
          <div>
            <div className="text-xl font-extrabold">
              {lang === 'kn' ? 'ತುರ್ತು ಸಹಾಯ (SOS)' : 'Emergency SOS'}
            </div>
            <div className="text-sm text-red-100 mt-1">
              {lang === 'kn' ? 'ತಕ್ಷಣ ಕೇರ್‌ಟೇಕರ್ ಕರೆಯಿರಿ' : 'Immediate medical help'}
            </div>
          </div>
        </button>

        <button
          onClick={() =>
            handleSendAssistance(
              'CALL_CARETAKER',
              `${resident.full_name} in Room ${resident.room_number} requested their caretaker.`
            )
          }
          className="p-6 rounded-3xl bg-[#0F766E] hover:bg-teal-800 text-white text-left flex flex-col justify-between gap-4 shadow-xs transition"
        >
          <PhoneCall className="w-10 h-10" />
          <div>
            <div className="text-xl font-bold">
              {lang === 'kn' ? 'ಕೇರ್‌ಟೇಕರ್ ಕರೆಯಿರಿ' : 'Call Caretaker'}
            </div>
            <div className="text-sm text-teal-100 mt-1">
              {lang === 'kn' ? 'ಕೊಠಡಿಗೆ ಸಿಬ್ಬಂದಿಯನ್ನು ಕರೆಯಿರಿ' : 'Ask nurse to visit room'}
            </div>
          </div>
        </button>

        <button
          onClick={() =>
            handleSendAssistance(
              'ASK_HELP',
              `${resident.full_name} needs assistance with water/meals/medicines in Room ${resident.room_number}.`
            )
          }
          className="p-6 rounded-3xl bg-[#0284C7] hover:bg-sky-700 text-white text-left flex flex-col justify-between gap-4 shadow-xs transition"
        >
          <HelpCircle className="w-10 h-10" />
          <div>
            <div className="text-xl font-bold">
              {lang === 'kn' ? 'ಸಹಾಯ ಕೇಳಿ' : 'Ask for Help'}
            </div>
            <div className="text-sm text-sky-100 mt-1">
              {lang === 'kn' ? 'ನೀರು, ಆಹಾರ ಅಥವಾ ಔಷಧಿ ಸಹಾಯ' : 'Water, meal or medicine help'}
            </div>
          </div>
        </button>

        <button
          onClick={() =>
            onOpenAiAssistant(
              lang === 'kn'
                ? 'ಇಂದು ನನ್ನ ಔಷಧಿಗಳ ಸಮಯ ಮತ್ತು ಸೂಚನೆಗಳನ್ನು ಸರಳವಾಗಿ ತಿಳಿಸಿ.'
                : 'Please tell me my medicine schedule for today in simple words.',
              resident.resident_code
            )
          }
          className="p-6 rounded-3xl bg-white border-2 border-[#0F766E] text-slate-900 hover:bg-teal-50 text-left flex flex-col justify-between gap-4 shadow-xs transition"
        >
          <Sparkles className="w-10 h-10 text-[#0F766E]" />
          <div>
            <div className="text-xl font-bold text-[#0F766E]">
              {lang === 'kn' ? 'ಧ್ವನಿ ಸಹಾಯಕ' : 'Voice Assistant'}
            </div>
            <div className="text-sm text-slate-600 mt-1">
              {lang === 'kn' ? 'ಮಾತನಾಡುವ ಮೂಲಕ ಪ್ರಶ್ನೆ ಕೇಳಿ' : 'Ask about your medicines'}
            </div>
          </div>
        </button>
      </div>

      {/* Simple Daily Schedule & Upcoming Reminders */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200/90 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">
              {lang === 'kn' ? 'ಇಂದಿನ ನನ್ನ ಔಷಧಿ ವೇಳಾಪಟ್ಟಿ' : 'My Daily Medicine Schedule'}
            </h2>
            <p className="text-base text-slate-600">
              {lang === 'kn'
                ? 'ನಿಮ್ಮ ಇಂದಿನ ಔಷಧಿಗಳ ಸಮಯ ಮತ್ತು ಆಹಾರ ಸೂಚನೆಗಳು'
                : 'Simple view of your medicines and meal instructions for today'}
            </p>
          </div>

          <button
            onClick={() => {
              if (mySchedules.length === 0) {
                speakText(
                  lang === 'kn'
                    ? 'ಇಂದು ಯಾವುದೇ ಔಷಧಿ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ.'
                    : 'You have no scheduled medicines for today.'
                );
                return;
              }
              const summary = mySchedules
                .map(
                  (s) =>
                    `${s.medicine_name}, ${s.dosage}, at ${s.scheduled_time}, ${s.special_instructions}`
                )
                .join('. ');
              speakText(`Hello ${resident.full_name}. Your medicines today are: ${summary}`);
            }}
            className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-teal-50 text-[#0F766E] font-bold text-base hover:bg-teal-100"
          >
            <Volume2 className="w-6 h-6" />
            {lang === 'kn' ? 'ಜೋರಾಗಿ ಓದಿ ಹೇಳಿ' : 'Read My Schedule Aloud'}
          </button>
        </div>

        {mySchedules.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-50 text-center space-y-2">
            <Clock className="w-10 h-10 text-slate-400 mx-auto" />
            <p className="text-lg font-bold text-slate-700">
              {lang === 'kn'
                ? 'ಇಂದು ಯಾವುದೇ ಔಷಧಿ ಸಮಯ ನಿಗದಿಯಾಗಿಲ್ಲ'
                : 'No medicine reminders scheduled for today'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {mySchedules.map((s) => {
              const isGiven = s.status === 'GIVEN';
              return (
                <div
                  key={s.id}
                  className={`p-6 rounded-3xl border-2 flex flex-col justify-between gap-4 ${
                    isGiven
                      ? 'bg-emerald-50/60 border-emerald-300'
                      : 'bg-[#FAF9F5] border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold uppercase text-[#0F766E]">
                        {s.slot} • {s.special_instructions}
                      </div>
                      <h3 className="text-2xl font-bold text-slate-900 mt-1">
                        {s.medicine_name}
                      </h3>
                      <p className="text-lg font-semibold text-slate-700 mt-0.5">{s.dosage}</p>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-extrabold text-[#0F766E] tabular-nums">
                        {s.scheduled_time}
                      </div>
                      <div
                        className={`text-sm font-bold mt-1 ${
                          isGiven ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {isGiven
                          ? lang === 'kn'
                            ? '✓ ತೆಗೆದುಕೊಳ್ಳಲಾಗಿದೆ'
                            : '✓ Taken'
                          : lang === 'kn'
                          ? 'ಬಾಕಿ ಇದೆ'
                          : 'Upcoming'}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() =>
                      speakText(
                        `${s.medicine_name}, ${s.dosage}, scheduled at ${s.scheduled_time}, ${s.special_instructions}.`
                      )
                    }
                    className="self-start flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-700"
                  >
                    <Volume2 className="w-4 h-4 text-[#0F766E]" />
                    {lang === 'kn' ? 'ಕೇಳಿ' : 'Listen'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* My Prescribed Medicines List */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200/90 shadow-xs space-y-4">
        <h2 className="text-xl font-bold text-slate-900">
          {lang === 'kn' ? 'ನನ್ನ ಎಲ್ಲಾ ಔಷಧಿಗಳು' : 'My Prescribed Medicines'}
        </h2>
        {myPrescriptions.length === 0 ? (
          <p className="text-base text-slate-500">
            {lang === 'kn' ? 'ಯಾವುದೇ ಔಷಧಿಗಳನ್ನು ಸೇರಿಸಲಾಗಿಲ್ಲ.' : 'No active prescriptions on file.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {myPrescriptions.map((p) => (
              <div key={p.id} className="p-5 rounded-2xl bg-slate-50 space-y-1">
                <div className="text-lg font-bold text-slate-900">{p.medicine_name}</div>
                <div className="text-base text-slate-700">
                  {p.dosage} • {p.frequency}
                </div>
                <div className="text-sm text-slate-500">
                  {p.special_instructions} • {p.doctor_name}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Opt-In Location Safety Card */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <MapPin className="w-5 h-5 text-[#0F766E]" />
            <span>
              {lang === 'kn'
                ? 'ಸುರಕ್ಷಿತ ಸ್ಥಳ ಮಾಹಿತಿ (ಐಚ್ಛಿಕ)'
                : 'Opt-In Campus Location Safety'}
            </span>
          </div>
          <p className="text-sm text-slate-600">
            {resident.geofence_consent === 1
              ? 'Location safety is active with your consent. Status: ' + resident.location_status
              : 'Optional safety feature: Share your campus check-in with caretakers during outdoor walks.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={async () => {
              await apiFetch('/api/safety/location-update', {
                method: 'POST',
                body: JSON.stringify({
                  resident_code: resident.resident_code,
                  latitude: resident.safe_lat || 15.8497,
                  longitude: resident.safe_lng || 74.4977,
                  is_manual_check: true,
                  actor_name: resident.full_name
                })
              });
              notify('success', 'Checked in safely inside Anand Yatri Campus');
              await onRefresh();
            }}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold"
          >
            Check In Safe
          </button>
        </div>
      </div>

      {/* Emergency SOS Confirmation Modal */}
      {showSosConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-8 text-center space-y-6 shadow-2xl">
            <ShieldAlert className="w-16 h-16 text-[#DC2626] mx-auto" />
            <h3 className="text-2xl font-bold text-slate-900">
              {lang === 'kn' ? 'ತುರ್ತು ಸಹಾಯ ಬೇಕೇ?' : 'Send Emergency SOS Alert?'}
            </h3>
            <p className="text-base text-slate-600">
              {lang === 'kn'
                ? 'ಇದು ತಕ್ಷಣವೇ ಎಲ್ಲಾ ಕೇರ್‌ಟೇಕರ್‌ಗಳಿಗೆ ಮತ್ತು ಅಡ್ಮಿನ್‌ಗೆ ತುರ್ತು ಸಂದೇಶ ಕಳುಹಿಸುತ್ತದೆ.'
                : 'This will immediately alert all on-duty caretakers and the Administrator to come to Room ' +
                  resident.room_number +
                  '.'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setShowSosConfirm(false)}
                className="py-4 rounded-2xl bg-slate-100 text-slate-800 text-lg font-bold"
              >
                {lang === 'kn' ? 'ರದ್ದುಮಾಡಿ' : 'Cancel'}
              </button>
              <button
                onClick={() =>
                  handleSendAssistance(
                    'SOS_EMERGENCY',
                    `URGENT SOS triggered by ${resident.full_name} in Room ${resident.room_number}!`
                  )
                }
                className="py-4 rounded-2xl bg-[#DC2626] text-white text-lg font-extrabold"
              >
                {lang === 'kn' ? 'ಹೌದು, ಕರೆಯಿರಿ' : 'Yes, Send SOS'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
