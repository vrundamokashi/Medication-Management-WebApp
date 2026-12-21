import React, { useState, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Sparkles,
  UserCheck,
  FileText,
  ChevronRight,
  ShieldAlert,
} from 'lucide-react';
import { Resident, MedicationScheduleItem } from '../types';
import {
  analyzeResidentAdherencePatterns,
  ResidentAdherencePattern,
} from '../utils/medicationLogic';

interface ResidentAdherenceAnalyticsProps {
  residents: Resident[];
  schedules: MedicationScheduleItem[];
  onSelectResident?: (residentCode: string) => void;
  onAskAiPatternAnalysis?: (prompt: string) => void;
}

export const ResidentAdherenceAnalytics: React.FC<ResidentAdherenceAnalyticsProps> = ({
  residents,
  schedules,
  onSelectResident,
  onAskAiPatternAnalysis,
}) => {
  const reports = useMemo(
    () => analyzeResidentAdherencePatterns(residents, schedules),
    [residents, schedules]
  );

  const [selectedResidentCode, setSelectedResidentCode] = useState<string | null>(null);
  const [riskFilter, setRiskFilter] = useState<'ALL' | 'HIGH_RISK' | 'MISSED_OR_REFUSED'>('ALL');

  const activeReport: ResidentAdherencePattern | null = useMemo(() => {
    if (reports.length === 0) return null;
    if (selectedResidentCode) {
      const found = reports.find((r) => r.resident_code === selectedResidentCode);
      if (found) return found;
    }
    // Default to resident with most missed/refused doses or first resident
    const withIssues = reports.find((r) => r.missedCount + r.refusedCount > 0);
    return withIssues || reports[0];
  }, [reports, selectedResidentCode]);

  const filteredReports = useMemo(() => {
    if (riskFilter === 'HIGH_RISK') {
      return reports.filter((r) => r.riskLevel === 'HIGH_RISK' || r.riskLevel === 'MODERATE');
    }
    if (riskFilter === 'MISSED_OR_REFUSED') {
      return reports.filter((r) => r.missedCount + r.refusedCount > 0);
    }
    return reports;
  }, [reports, riskFilter]);

  const facilitySummary = useMemo(() => {
    const highRiskCount = reports.filter((r) => r.riskLevel === 'HIGH_RISK').length;
    const moderateCount = reports.filter((r) => r.riskLevel === 'MODERATE').length;
    const excellentCount = reports.filter((r) => r.riskLevel === 'EXCELLENT').length;
    const totalMissed = reports.reduce((acc, r) => acc + r.missedCount, 0);
    const totalRefused = reports.reduce((acc, r) => acc + r.refusedCount, 0);
    return { highRiskCount, moderateCount, excellentCount, totalMissed, totalRefused };
  }, [reports]);

  const getRiskBadge = (risk: ResidentAdherencePattern['riskLevel']) => {
    switch (risk) {
      case 'EXCELLENT':
        return (
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
            EXCELLENT (≥85%)
          </span>
        );
      case 'MODERATE':
        return (
          <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
            MODERATE RISK (65–84%)
          </span>
        );
      case 'HIGH_RISK':
        return (
          <span className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold">
            ATTENTION NEEDED (&lt;65%)
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold">
            NO LOGS YET
          </span>
        );
    }
  };

  return (
    <div
      data-testid="resident-adherence-analytics"
      className="bg-white rounded-3xl p-6 md:p-7 border border-slate-200/80 shadow-xs space-y-6"
    >
      {/* Header & Summary Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
              Clinical Adherence Intelligence
            </span>
            {facilitySummary.totalMissed + facilitySummary.totalRefused > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-700 text-[11px] font-bold tabular-nums">
                {facilitySummary.totalMissed} Missed • {facilitySummary.totalRefused} Refused
              </span>
            )}
          </div>
          <h3 className="text-xl font-bold text-slate-900">
            Resident Medication Adherence Score &amp; Missed/Refused Pattern Monitor
          </h3>
          <p className="text-xs text-slate-500">
            Calculated from live recorded administration logs — automatically highlights recurring
            shift-slot gaps, refused medicines, and caretaker clinical notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs">
            {[
              { id: 'ALL', label: `All Residents (${reports.length})` },
              {
                id: 'MISSED_OR_REFUSED',
                label: `Missed / Refused (${
                  reports.filter((r) => r.missedCount + r.refusedCount > 0).length
                })`,
              },
              {
                id: 'HIGH_RISK',
                label: `At-Risk (${facilitySummary.highRiskCount + facilitySummary.moderateCount})`,
              },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setRiskFilter(f.id as any)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                  riskFilter === f.id
                    ? 'bg-white text-[#0F766E] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {onAskAiPatternAnalysis && (
            <button
              onClick={() =>
                onAskAiPatternAnalysis(
                  'Analyze resident medication adherence scores and highlight any patterns of missed or refused doses across morning, afternoon, evening, or night shifts.'
                )
              }
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 text-[#0F766E] text-xs font-bold hover:bg-teal-100 transition"
            >
              <Sparkles className="w-4 h-4" />
              AI Pattern Review
            </button>
          )}
        </div>
      </div>

      {/* Empty State when 0 Residents */}
      {reports.length === 0 ? (
        <div className="py-12 px-6 text-center bg-[#FAF9F5] rounded-2xl border border-dashed border-slate-200 space-y-2">
          <Activity className="w-9 h-9 text-slate-400 mx-auto" />
          <h4 className="text-sm font-bold text-slate-800">
            No Resident Adherence Scores Available Yet
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Enroll residents, assign prescriptions, and record medication doses (Given, Missed, or
            Refused) to automatically compute adherence scores and clinical pattern alerts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Resident Adherence Score Cards List */}
          <div className="lg:col-span-5 space-y-3 max-h-[540px] overflow-y-auto pr-1">
            {filteredReports.length === 0 ? (
              <div className="p-8 rounded-2xl bg-slate-50 text-center text-xs text-slate-500">
                No residents match the selected adherence filter.
              </div>
            ) : (
              filteredReports.map((rep) => {
                const isSelected = activeReport?.resident_code === rep.resident_code;
                const total = Math.max(1, rep.totalScheduled);
                const givenPct = Math.round((rep.givenCount / total) * 100);
                const missedPct = Math.round((rep.missedCount / total) * 100);
                const refusedPct = Math.round((rep.refusedCount / total) * 100);

                return (
                  <div
                    key={rep.resident_code}
                    onClick={() => setSelectedResidentCode(rep.resident_code)}
                    className={`p-4 rounded-2xl border transition cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/50 border-[#0F766E] shadow-xs'
                        : 'bg-[#FAF9F5] border-slate-200/80 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{rep.full_name}</span>
                          <span className="text-xs text-slate-500">Room {rep.room_number}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          ID: {rep.resident_code}
                        </div>
                      </div>

                      <div className="text-right">
                        <div
                          className={`text-xl font-bold tabular-nums ${
                            rep.riskLevel === 'HIGH_RISK'
                              ? 'text-[#DC2626]'
                              : rep.riskLevel === 'MODERATE'
                              ? 'text-[#D97706]'
                              : 'text-[#0F766E]'
                          }`}
                        >
                          {rep.adherenceScore}%
                        </div>
                        <div className="text-[10px] font-semibold uppercase text-slate-400">
                          Adherence Score
                        </div>
                      </div>
                    </div>

                    {/* Multi-Segment Stacked Adherence Bar (Given / Missed / Refused / Pending) */}
                    <div className="mt-3 space-y-1.5">
                      <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden flex">
                        {rep.givenCount > 0 && (
                          <div
                            style={{ width: `${givenPct}%` }}
                            className="h-full bg-[#0F766E]"
                            title={`Given: ${rep.givenCount}`}
                          />
                        )}
                        {rep.missedCount > 0 && (
                          <div
                            style={{ width: `${missedPct}%` }}
                            className="h-full bg-[#D97706]"
                            title={`Missed: ${rep.missedCount}`}
                          />
                        )}
                        {rep.refusedCount > 0 && (
                          <div
                            style={{ width: `${refusedPct}%` }}
                            className="h-full bg-[#DC2626]"
                            title={`Refused: ${rep.refusedCount}`}
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <div className="flex items-center gap-2.5">
                          <span className="text-emerald-700 font-semibold">
                            ✓ {rep.givenCount} Given
                          </span>
                          <span
                            className={
                              rep.missedCount > 0
                                ? 'text-amber-700 font-bold'
                                : 'text-slate-400'
                            }
                          >
                            • {rep.missedCount} Missed
                          </span>
                          <span
                            className={
                              rep.refusedCount > 0
                                ? 'text-red-700 font-bold'
                                : 'text-slate-400'
                            }
                          >
                            • {rep.refusedCount} Refused
                          </span>
                        </div>
                        <span className="text-slate-500">{rep.pendingCount} Pending</span>
                      </div>
                    </div>

                    {/* Highlight first pattern alert directly on the card if present */}
                    {rep.missedCount + rep.refusedCount > 0 && rep.patternHighlights[0] && (
                      <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center gap-1.5 text-[11px] text-red-700 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-600" />
                        <span className="truncate">{rep.patternHighlights[0]}</span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Column: Selected Resident Deep-Dive Pattern Intelligence */}
          <div className="lg:col-span-7 bg-[#FAF9F5] rounded-3xl p-5 md:p-6 border border-slate-200/90 space-y-5">
            {activeReport ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/80">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-lg font-bold text-slate-900">{activeReport.full_name}</h4>
                      {getRiskBadge(activeReport.riskLevel)}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Room {activeReport.room_number} ({activeReport.resident_code})
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-2xl font-bold text-slate-900 tabular-nums">
                        {activeReport.adherenceScore}%
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {activeReport.givenCount} of {activeReport.totalScheduled} doses given
                      </div>
                    </div>
                    {onSelectResident && (
                      <button
                        onClick={() => onSelectResident(activeReport.resident_code)}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-[#0F766E] hover:bg-teal-50 transition"
                      >
                        Full Profile
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Detected Missed / Refused Pattern Highlights */}
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-[#0F766E]" />
                    Detected Adherence &amp; Missed/Refused Patterns
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {activeReport.patternHighlights.map((pattern: string, idx: number) => {
                      const hasIssue =
                        activeReport.missedCount + activeReport.refusedCount > 0;
                      return (
                        <div
                          key={idx}
                          className={`p-3 rounded-2xl border text-xs font-medium flex items-start gap-2.5 ${
                            hasIssue
                              ? 'bg-amber-50/90 border-amber-200 text-amber-950'
                              : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                          }`}
                        >
                          {hasIssue ? (
                            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                          )}
                          <span>{pattern}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Shift Slot Adherence Breakdown (Morning / Afternoon / Evening / Night) */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#0284C7]" />
                    Time-of-Day Slot Adherence Matrix
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {activeReport.slotBreakdown.map((sb) => {
                      const hasMissedOrRefused = sb.missed + sb.refused > 0;
                      return (
                        <div
                          key={sb.slot}
                          className={`p-3 rounded-2xl border bg-white space-y-1.5 ${
                            hasMissedOrRefused
                              ? 'border-red-200 ring-1 ring-red-100'
                              : 'border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800">{sb.slot}</span>
                            <span
                              className={`text-xs font-bold tabular-nums ${
                                hasMissedOrRefused
                                  ? 'text-red-600'
                                  : sb.total > 0
                                  ? 'text-[#0F766E]'
                                  : 'text-slate-400'
                              }`}
                            >
                              {sb.total > 0 ? `${sb.adherencePercent}%` : '—'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            Given: <strong>{sb.given}</strong>/{sb.total}
                          </div>
                          {hasMissedOrRefused ? (
                            <div className="text-[11px] font-semibold text-red-700 tabular-nums">
                              {sb.missed > 0 ? `${sb.missed} Missed ` : ''}
                              {sb.refused > 0 ? `${sb.refused} Refused` : ''}
                            </div>
                          ) : (
                            <div className="text-[11px] text-emerald-700">
                              {sb.total > 0 ? 'No missed doses' : 'Unscheduled'}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Missed or Refused Dose Log Details with Caretaker Notes */}
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-slate-600" />
                    Recorded Missed &amp; Refused Dose Clinical Log (
                    {activeReport.missedOrRefusedEvents.length})
                  </div>

                  {activeReport.missedOrRefusedEvents.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-white border border-slate-200/70 text-xs text-slate-500 flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      <span>
                        Zero missed or refused medication doses recorded for {activeReport.full_name}.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {activeReport.missedOrRefusedEvents.map((ev, idx: number) => (
                        <div
                          key={idx}
                          className="p-3.5 rounded-2xl bg-white border border-red-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                                  ev.status === 'REFUSED'
                                    ? 'bg-red-100 text-red-800'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {ev.status}
                              </span>
                              <span className="font-bold text-slate-900">
                                {ev.medicine_name}
                              </span>
                              <span className="text-slate-500">
                                • {ev.slot} ({ev.scheduled_time})
                              </span>
                            </div>
                            <div className="text-slate-700">
                              <strong>Caretaker Reason:</strong> “{ev.reason}”
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
