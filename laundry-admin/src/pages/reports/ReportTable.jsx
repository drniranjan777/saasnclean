import { useState } from 'react';
import { HiOutlineDownload } from 'react-icons/hi';
import { statusBadge } from '../../utils/orderStatus';
import { formatValue, isBlank, isNumericFormat } from './format';

const PAGE = 100; // rows drawn at first; the CSV and print always have them all
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';

const alignOf = (col) => col.align || (isNumericFormat(col.format) ? 'right' : 'left');

/** One cell's content */
function Cell({ col, value }) {
  if (col.format === 'status' && !isBlank(value)) {
    return <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${statusBadge(value)}`}>{formatValue(value, 'status')}</span>;
  }
  const text = formatValue(value, col.format);
  // Long free text (reasons, notes) wraps instead of stretching the table
  if ((col.format === 'text' || !col.format) && text.length > 32) return <span className="block min-w-[12rem] max-w-[22rem] whitespace-normal break-words">{text}</span>;
  return text;
}

/**
 * A report table in a card: scrolls sideways inside the card on a phone, numbers right-aligned with tabular figures,
 * a bold totals row, a note when the API left rows out, and its own CSV download.
 */
export default function ReportTable({ table, onCsv }) {
  const [limit, setLimit] = useState(PAGE);
  const cols = Array.isArray(table.columns) ? table.columns : [];
  const rows = Array.isArray(table.rows) ? table.rows : [];
  const shown = rows.slice(0, limit);
  const more = rows.length - shown.length;
  const totals = rows.length && table.totals && typeof table.totals === 'object' ? table.totals : null;
  const cellPad = 'px-3 sm:px-4 py-2.5 whitespace-nowrap';

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 sm:px-5 py-3 border-b border-slate-100">
        <div className="min-w-0">
          <h3 className="font-bold text-secondary">{table.title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {rows.length === 1 ? '1 row' : `${rows.length.toLocaleString('en-IN')} rows`}
            {table.note ? ` · ${table.note}` : ''}
          </p>
        </div>
        {/* No onCsv while the report is being reloaded: the download waits for the figures on screen to be current */}
        <button type="button" onClick={() => onCsv?.(table)} disabled={!onCsv} aria-label={`Download CSV: ${table.title}`}
          className={`flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 enabled:hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0 ${FOCUS}`}>
          <HiOutlineDownload className="w-4 h-4" aria-hidden="true" />Download CSV
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">{table.empty || 'Nothing to show for this period.'}</p>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{table.title}{table.truncated ? `, first ${rows.length} of ${table.totalRows} rows` : ''}</caption>
            <thead className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
              <tr>
                {cols.map(c => (
                  <th key={c.key} scope="col" className={`${cellPad} ${alignOf(c) === 'right' ? 'text-right' : 'text-left'}`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((row, ri) => (
                <tr key={ri} className="hover:bg-slate-50/70">
                  {cols.map((c, ci) => {
                    const cls = `${cellPad} ${alignOf(c) === 'right' ? 'text-right tabular-nums' : 'text-left'} ${ci === 0 ? 'font-medium text-slate-800' : 'text-slate-700'}`;
                    return ci === 0
                      ? <th key={c.key} scope="row" className={cls}><Cell col={c} value={row?.[c.key]} /></th>
                      : <td key={c.key} className={cls}><Cell col={c} value={row?.[c.key]} /></td>;
                  })}
                </tr>
              ))}
            </tbody>
            {totals && (
              <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-secondary">
                <tr>
                  {cols.map((c, ci) => {
                    const v = totals[c.key];
                    const text = ci === 0 ? (isBlank(v) ? 'Total' : formatValue(v, 'text')) : isBlank(v) ? '' : formatValue(v, c.format);
                    const cls = `${cellPad} ${alignOf(c) === 'right' ? 'text-right tabular-nums' : 'text-left'}`;
                    return ci === 0 ? <th key={c.key} scope="row" className={cls}>{text}</th> : <td key={c.key} className={cls}>{text}</td>;
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {(more > 0 || table.truncated) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-5 py-3 border-t border-slate-100 text-sm">
          {more > 0 && (
            <>
              <span className="text-slate-500">Showing {shown.length.toLocaleString('en-IN')} of {rows.length.toLocaleString('en-IN')} rows</span>
              <button type="button" onClick={() => setLimit(l => l + PAGE)} className={`font-semibold text-primary hover:underline rounded ${FOCUS}`}>Show {Math.min(PAGE, more)} more</button>
              {more > PAGE && <button type="button" onClick={() => setLimit(rows.length)} className={`font-semibold text-primary hover:underline rounded ${FOCUS}`}>Show all</button>}
            </>
          )}
          {/* No store advice here: a branch manager can't change the store */}
          {table.truncated && (
            <p className="basis-full text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
              Showing the first {rows.length.toLocaleString('en-IN')} of {Number(table.totalRows || 0).toLocaleString('en-IN')} rows. Pick a shorter date range to see them all.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
