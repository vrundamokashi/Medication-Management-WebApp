import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  Cell,
  PieChart,
  Pie,
} from 'recharts';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Printer,
  Search,
  RefreshCw,
  Users,
  ArrowUpRight,
} from 'lucide-react';
import { Resident, MedicationScheduleItem } from '../types';
import {
  buildResidentOverviewChartData,
  ResidentOverviewChartRow,
} from '../utils/medicationLogic';

interface ResidentOverviewDashboardProps {
  residents: Resident[];
  schedules: MedicationScheduleItem[];
  selectedDate: string;
  isPullingSheets?: boolean;
  onPullFromGoogleSheets?: () => Promise<void>;
  onSelectResident: (residentCode: string) => void;
  onPrintReport: () => void;
}

export const ResidentOverviewDashboard: React.FC<ResidentOverviewDashboardProps> = ({
  residents,
  schedules,
  selectedDate,
  isPullingSheets = false,
  onPullFromGoogleSheets,
  onSelectResident,
  onPrintReport,
}) => {
  const [chartMode, setChartMode] = useState<'adherence_rate' | 'dose_breakdown'>('adherence_rate');
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const overviewData = useMemo(
    () => buildResidentOverviewChartData(residents, schedules),
    [residents, schedules]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return overviewData.chartRows.filter((row) => {
      if (tierFilter !== 'ALL' && row.statusTier !== tierFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.full_name.toLowerCase().includes(q) ||
        row.resident_code.toLowerCase().includes(q) ||
        row.room_number.toLowerCase().includes(q) ||
        row.caretaker_name.toLowerCase().includes(q)
      );
    });
  }, [overviewData.chartRows, tierFilter, searchQuery]);

  const { summary, tierDistribution } = overviewData;

  return (
    <section
      aria-label="Resident Overview Adherence Dashboard"
      className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-6 scroll-mt-24"
    >
      {/* Header Row */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-5 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0F766E]">
              Resident Overview • Recharts Clinical Telemetry
            </span>
            <span className="text-xs text-slate-300">•</span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">{selectedDate}</span>
          </div>
          <h3 className="text-xl font-bold text-slate-900 mt-1">
            Resident Medication Adherence Overview across All Residents
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Visual comparison of individual resident medication adherence rates, clinical target
            benchmarks (90%), and dose completion breakdown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 no-print">
          {onPullFromGoogleSheets && (
            <button
              type="button"
              disabled={isPullingSheets}
              onClick={onPullFromGoogleSheets}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 text-[#0F766E] border border-teal-200/80 text-xs font-semibold hover:bg-teal-100 transition whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isPullingSheets ? 'animate-spin' : ''}`} />
              <span>{isPullingSheets ? 'Fetching Sheet...' : 'Fetch from Google Sheet'}</span>
            </button>
          )}

          <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 shrink-0">
            <button
              type="button"
              onClick={() => setChartMode('adherence_rate')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                chartMode === 'adherence_rate'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Adherence Rate (%)
            </button>
            <button
              type="button"
              onClick={() => setChartMode('dose_breakdown')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                chartMode === 'dose_breakdown'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dose Breakdown
            </button>
          </div>

          <button
            type="button"
            onClick={onPrintReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Summary Metric Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/60">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Enrolled Residents</span>
            <Users className="w-4 h-4 text-[#0F766E]" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
            {summary.totalResidents}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {summary.totalScheduled} total scheduled doses
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/60">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Mean Facility Adherence</span>
            <Activity className="w-4 h-4 text-[#0F766E]" />
          </div>
          <div className="text-2xl font-bold text-[#0F766E] tabular-nums mt-1.5">
            {summary.averageAdherenceRate}%
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Target benchmark: 90%
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/60">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Optimal Adherence (≥85%)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums mt-1.5">
            {summary.optimalCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {summary.totalGiven} doses administered
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/60">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Needs Attention (&lt;65%)</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div
            className={`text-2xl font-bold tabular-nums mt-1.5 ${
              summary.attentionCount > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {summary.attentionCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {summary.totalMissed + summary.totalRefused} missed / refused
          </div>
        </div>
      </div>

      {/* Recharts Visualizations Grid */}
      {overviewData.chartRows.length === 0 ? (
        <div className="py-12 px-6 rounded-2xl bg-slate-50/70 border border-dashed border-slate-200 text-center space-y-3">
          <BarChart3 className="w-9 h-9 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-slate-800">
              No Resident Adherence Records Loaded Yet
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Enroll a resident or click “Fetch from Google Sheet” above to pull existing residents
              and medication schedules from your connected Google Spreadsheet.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Primary Recharts Bar Chart (8 cols) */}
          <div className="lg:col-span-8 p-5 rounded-2xl bg-slate-50/60 border border-slate-200/70 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  {chartMode === 'adherence_rate'
                    ? 'Medication Adherence Rate (%) by Resident'
                    : 'Scheduled Dose Status Breakdown by Resident'}
                </h4>
                <p className="text-xs text-slate-500">
                  {chartMode === 'adherence_rate'
                    ? 'Bars colored by clinical adherence tier against the 90% target line'
                    : 'Stacked count of Given, Pending, Missed, and Refused doses per resident'}
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" /> Optimal ≥85%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706]" /> 65–84%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626]" /> &lt;65%
                </span>
              </div>
            </div>

            <div className="w-full h-72" style={{ minHeight: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'adherence_rate' ? (
                  <BarChart
                    data={filteredRows}
                    margin={{ top: 12, right: 20, left: 0, bottom: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="short_name"
                      tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(val) => `${val}%`}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E2E8F0',
                        borderRadius: '12px',
                        fontSize: '12px',
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                      }}
                      formatter={(value: any, _name: any, item: any) => {
                        const row = item?.payload as ResidentOverviewChartRow | undefined;
                        if (!row) return [`${value}%`, 'Adherence Rate'];
                        return [
                          `${value}% (${row.givenCount}/${row.totalScheduled} doses given • ${row.statusTier})`,
                          'Adherence Rate',
                        ];
                      }}
                    />
                    <ReferenceLine
                      y={90}
                      stroke="#0F766E"
                      strokeDasharray="4 4"
                      label={{
                        value: '90% Target',
                        position: 'insideTopRight',
                        fill: '#0F766E',
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    />
                    <Bar
                      dataKey="adherenceRate"
                      name="Adherence Rate (%)"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={54}
                      minPointSize={6}
                      onClick={(barData: any) => {
                        if (barData?.resident_code) {
                          onSelectResident(barData.resident_code);
                        }
                      }}
                    >
                      {filteredRows.map((entry) => (
                        <Cell
                          key={entry.resident_code}
                          fill={entry.fillColor}
                          className="cursor-pointer"
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <BarChart
                    data={filteredRows}
                    margin={{ top: 12, right: 20, left: 0, bottom: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="short_name"
                      tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E2E8F0',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                    <Bar
                      dataKey="givenCount"
                      name="Given"
                      stackId="doses"
                      fill="#0F766E"
                      radius={[0, 0, 0, 0]}
                      maxBarSize={54}
                    />
                    <Bar
                      dataKey="pendingCount"
                      name="Pending"
                      stackId="doses"
                      fill="#0284C7"
                      maxBarSize={54}
                    />
                    <Bar
                      dataKey="missedCount"
                      name="Missed"
                      stackId="doses"
                      fill="#D97706"
                      maxBarSize={54}
                    />
                    <Bar
                      dataKey="refusedCount"
                      name="Refused"
                      stackId="doses"
                      fill="#DC2626"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={54}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Secondary Recharts Pie/Donut Distribution Card (4 cols) */}
          <div className="lg:col-span-4 p-5 rounded-2xl bg-slate-50/60 border border-slate-200/70 flex flex-col justify-between">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Resident Adherence Tier Distribution
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Share of residents by clinical adherence category
              </p>
            </div>

            <div className="w-full h-52 my-2" style={{ minHeight: 200 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      tierDistribution.length > 0
                        ? tierDistribution
                        : [{ name: 'No Data', value: 1, color: '#CBD5E1' }]
                    }
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={76}
                    paddingAngle={3}
                  >
                    {(tierDistribution.length > 0
                      ? tierDistribution
                      : [{ name: 'No Data', value: 1, color: '#CBD5E1' }]
                    ).map((entry, idx) => (
                      <Cell key={`tier-${idx}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200/70 text-xs">
              {[
                {
                  label: 'Optimal (≥85%)',
                  count: summary.optimalCount,
                  color: 'bg-[#0F766E]',
                },
                {
                  label: 'Moderate (65–84%)',
                  count: summary.moderateCount,
                  color: 'bg-[#D97706]',
                },
                {
                  label: 'Attention (<65%)',
                  count: summary.attentionCount,
                  color: 'bg-[#DC2626]',
                },
                {
                  label: 'No Doses Logged',
                  count: summary.noDataCount,
                  color: 'bg-slate-500',
                },
              ].map((tier) => (
                <button
                  key={tier.label}
                  type="button"
                  onClick={() =>
                    setTierFilter((prev) => (prev === tier.label ? 'ALL' : tier.label))
                  }
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl transition ${
                    tierFilter === tier.label
                      ? 'bg-teal-50 text-[#0F766E] font-bold'
                      : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-xs ${tier.color}`} />
                    <span>{tier.label}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{tier.count}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Filter & Resident Adherence Directory Table */}
      {overviewData.chartRows.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                Resident Adherence Roster ({filteredRows.length})
              </h4>
              {tierFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setTierFilter('ALL')}
                  className="text-xs font-semibold text-[#0F766E] hover:underline no-print"
                >
                  Clear filter ({tierFilter})
                </button>
              )}
            </div>

            <div className="relative w-full sm:w-64 no-print">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by resident, room, ID..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-3 font-semibold">Resident</th>
                  <th className="py-2.5 px-3 font-semibold">Room</th>
                  <th className="py-2.5 px-3 font-semibold">Assigned Caretaker</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Given</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Pending</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Missed / Refused</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Adherence Rate</th>
                  <th className="py-2.5 px-3 font-semibold">Clinical Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right no-print">Dossier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => (
                  <tr
                    key={row.resident_code}
                    onClick={() => onSelectResident(row.resident_code)}
                    className="hover:bg-teal-50/40 cursor-pointer transition"
                  >
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900">{row.full_name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {row.resident_code}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-700 tabular-nums">
                      {row.room_number}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{row.caretaker_name}</td>
                    <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 tabular-nums">
                      {row.givenCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-sky-700 tabular-nums">
                      {row.pendingCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-red-600 tabular-nums">
                      {row.missedCount + row.refusedCount}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span className="font-bold text-slate-900 tabular-nums">
                        {row.adherenceRate}%
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          row.statusTier === 'Optimal (≥85%)'
                            ? 'text-emerald-700'
                            : row.statusTier === 'Moderate (65–84%)'
                            ? 'text-amber-700'
                            : row.statusTier === 'Attention (<65%)'
                            ? 'text-red-600'
                            : 'text-slate-500'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {row.statusTier}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right no-print">
                      <span className="inline-flex items-center gap-1 text-[#0F766E] font-semibold hover:underline">
                        Open <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
