import { forwardRef } from 'react';
import { HiOutlineInformationCircle } from 'react-icons/hi';
import ReportChart from './ReportChart';
import ReportTable from './ReportTable';
import { formatKpi, formatValue, reportMeta } from './format';
import { isPeriodChart } from './chartData';

const TONES = { good: 'text-emerald-700', bad: 'text-red-600', warn: 'text-amber-700' };
const TONE_BAR = { good: 'bg-emerald-500', bad: 'bg-red-500', warn: 'bg-amber-500' };

function KpiTile({ kpi }) {
  const text = kpi.format === 'text';
  const full = formatValue(kpi.value, kpi.format);
  const shown = formatKpi(kpi.value, kpi.format);
  return (
    <div className="relative bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 sm:p-4 min-w-0 overflow-hidden">
      {TONE_BAR[kpi.tone] && <span aria-hidden="true" className={`absolute left-0 top-3 bottom-3 w-1 rounded-r ${TONE_BAR[kpi.tone]}`} />}
      <p className="text-xs sm:text-[13px] font-semibold text-slate-500 leading-snug">{kpi.label}</p>
      <p className={`mt-1 font-extrabold tracking-tight break-words ${text ? 'text-base sm:text-lg leading-snug' : 'text-xl sm:text-2xl tabular-nums'} ${TONES[kpi.tone] || 'text-secondary'}`}
        title={full !== shown ? full : undefined}>
        {shown}
        {full !== shown && <span className="sr-only"> ({full})</span>}
      </p>
      {kpi.hint && <p className="mt-1 text-xs text-slate-500 leading-snug">{kpi.hint}</p>}
    </div>
  );
}

/**
 * Any report in the API's shape: header, KPI tiles, charts, tables (each with its CSV), and notes.
 * The ref is the box the print view copies the chart drawings from. onCsv is null while newer figures load (the
 * tables' Download CSV buttons wait for them).
 */
const ReportView = forwardRef(function ReportView({ report, storeText, periodText, onCsv }, ref) {
  const kpis = Array.isArray(report.kpis) ? report.kpis : [];
  const charts = Array.isArray(report.charts) ? report.charts : [];
  const tables = Array.isArray(report.tables) ? report.tables : [];
  const notes = Array.isArray(report.notes) ? report.notes.filter(Boolean) : [];
  const nothing = !kpis.length && !charts.length && !tables.length;

  return (
    <div ref={ref} className="space-y-4 sm:space-y-5">
      <header>
        <h2 className="text-xl sm:text-2xl font-extrabold text-secondary tracking-tight">{report.title}</h2>
        {report.description && <p className="mt-1 text-sm text-slate-600 max-w-3xl">{report.description}</p>}
        <p className="mt-1.5 text-xs sm:text-sm text-slate-500">{reportMeta(report, { storeText, periodText })}</p>
      </header>

      {nothing && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center">
          <p className="text-slate-700 font-medium">No figures for this report yet</p>
          <p className="text-sm text-slate-500 mt-1">Try other dates, or come back once there are orders.</p>
        </div>
      )}

      {kpis.length > 0 && (
        <ul className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3" aria-label="Key figures">
          {kpis.map(k => <li key={k.key} className="min-w-0 grid"><KpiTile kpi={k} /></li>)}
        </ul>
      )}

      {charts.length > 0 && (
        <div className={`grid gap-4 ${charts.length > 1 ? 'lg:grid-cols-2' : ''}`}>
          {charts.map(c => (
            <ReportChart key={c.key} chart={c} wide={charts.length > 1 && isPeriodChart(c) && (c.data || []).length > 16} />
          ))}
        </div>
      )}

      {tables.map(t => <ReportTable key={t.key} table={t} onCsv={onCsv} />)}

      {notes.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
          <h3 className="flex items-center gap-1.5 font-bold text-secondary mb-2">
            <HiOutlineInformationCircle className="w-5 h-5 text-slate-400" aria-hidden="true" />Notes
          </h3>
          <ul className="list-disc pl-5 space-y-1 text-sm text-slate-600">
            {notes.map((n, i) => <li key={i}>{n}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
});

export default ReportView;
