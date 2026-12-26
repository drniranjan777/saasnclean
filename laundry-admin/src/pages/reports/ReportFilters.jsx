import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { HiOutlineCalendar, HiOutlineChevronDown, HiOutlineDownload, HiOutlinePrinter, HiOutlineRefresh } from 'react-icons/hi';
import { TypeSwitch } from '../orders/BoardControls';
import MenuButton from '../orders/MenuButton';
import { MAX_DAYS, daysIn, istDay, rangeLabel, reportPresets, validDay } from './ranges';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';
const PILL = `flex items-center gap-2 h-10 px-3 rounded-lg border bg-white text-sm text-slate-700 hover:bg-slate-50 whitespace-nowrap ${FOCUS}`;

/**
 * The report's dates: quick choices (India days; "All dates" only for reports that allow it) or a custom From–To
 * up to today. A small dialog under the button; Escape or a click outside closes it.
 */
export function DateRangeFilter({ from, to, openRange = false, onChange }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(null);
  const [customFrom, setCustomFrom] = useState(from);
  const [customTo, setCustomTo] = useState(to);
  const boxRef = useRef(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const uid = useId();
  const today = istDay();
  const presets = reportPresets({ openRange }, today);
  const label = rangeLabel(from, to, { openRange });

  useEffect(() => { if (open) { setCustomFrom(from); setCustomTo(to); } }, [open, from, to]);

  // Line the panel up with the button, kept on the screen wherever the button wraps to
  useLayoutEffect(() => {
    if (!open) { setLeft(null); return; }
    const box = boxRef.current?.getBoundingClientRect();
    const w = panelRef.current?.offsetWidth;
    if (!box || !w) return;
    setLeft(Math.max(8 - box.left, Math.min(0, window.innerWidth - 8 - w - box.left)));
  }, [open]);
  // Once placed (and visible), the first choice takes the focus
  useEffect(() => {
    if (open && left !== null) panelRef.current?.querySelector('button')?.focus();
  }, [open, left]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pick = (f, t) => { setOpen(false); buttonRef.current?.focus(); onChange(f, t); };
  const cf = validDay(customFrom);
  const ct = validDay(customTo);
  const problem = !cf || !ct ? 'Pick both dates'
    : cf > ct ? 'The start date is after the end date'
      : ct > today ? 'The end date is after today'
        : daysIn(cf, ct) > MAX_DAYS ? 'Pick 3 years or less' : '';

  return (
    <div ref={boxRef} className="relative">
      <button ref={buttonRef} type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="dialog"
        aria-controls={open ? `${uid}-dates` : undefined} aria-label={`Dates: ${label}. Change dates`}
        className={`${PILL} ${open ? 'border-primary' : 'border-slate-200'}`}>
        <HiOutlineCalendar className="w-4 h-4 text-slate-500" aria-hidden="true" />
        <span className="font-medium text-secondary">{label}</span>
        <HiOutlineChevronDown className={`w-4 h-4 text-slate-400 motion-safe:transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div ref={panelRef} id={`${uid}-dates`} role="dialog" aria-label="Report dates"
          style={{ left: left ?? 0, visibility: left === null ? 'hidden' : undefined }}
          className="absolute z-30 top-full mt-1 w-80 max-w-[calc(100vw-1rem)] bg-white rounded-xl shadow-lg border border-slate-200 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Quick choices</p>
          <div className="grid grid-cols-2 gap-1.5">
            {presets.map(p => {
              const on = p.from === (from || '') && p.to === (to || '');
              return (
                <button key={p.key} type="button" onClick={() => pick(p.from, p.to)} aria-pressed={on}
                  className={`px-2.5 py-1.5 rounded-lg text-sm text-left leading-tight ${FOCUS} ${on ? 'bg-secondary text-white' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'}`}>
                  {p.label}
                  {p.hint && <span className={`block text-[11px] ${on ? 'text-white/80' : 'text-slate-500'}`}>{p.hint}</span>}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mt-3 mb-1.5">Custom</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-slate-500">From
              <input type="date" value={customFrom} max={customTo || today} onChange={(e) => setCustomFrom(e.target.value)}
                className={`mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm text-slate-700 ${FOCUS}`} />
            </label>
            <label className="text-xs text-slate-500">To
              <input type="date" value={customTo} min={customFrom || undefined} max={today} onChange={(e) => setCustomTo(e.target.value)}
                className={`mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm text-slate-700 ${FOCUS}`} />
            </label>
          </div>
          {problem && (customFrom || customTo) && <p className="mt-1.5 text-xs text-amber-700" role="status">{problem}</p>}
          <button type="button" disabled={Boolean(problem)} onClick={() => pick(cf, ct)}
            className={`mt-2 w-full py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-dark disabled:opacity-40 ${FOCUS}`}>
            Apply dates
          </button>
        </div>
      )}
    </div>
  );
}

/** Day / Month: how the period figures are split (the server's choice is shown until one is picked) */
export function GroupSwitch({ value, onChange }) {
  const options = [{ value: 'day', label: 'By day' }, { value: 'month', label: 'By month' }];
  return (
    <div role="group" aria-label="Show figures" className="inline-flex items-center p-1 bg-white border border-slate-200 rounded-xl shadow-sm">
      {options.map((o, i) => {
        const on = value === o.value;
        return (
          <Fragment key={o.value}>
            {i > 0 && <span className={`w-px h-5 ${!on && value !== options[i - 1].value ? 'bg-slate-200' : 'bg-transparent'}`} aria-hidden="true" />}
            <button type="button" aria-pressed={on} onClick={() => onChange(o.value)}
              className={`h-9 px-3.5 sm:px-4 rounded-lg text-[15px] font-semibold whitespace-nowrap motion-safe:transition-colors ${FOCUS} ${on ? 'bg-secondary text-white shadow-sm' : 'text-slate-700 hover:bg-slate-50'}`}>
              {o.label}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

/** Export ▾: print / Save as PDF, and one CSV per table */
export function ExportMenu({ report, onPrint, onCsv }) {
  const tables = Array.isArray(report?.tables) ? report.tables : [];
  const items = [
    { key: 'print', label: 'Print / Save as PDF', icon: HiOutlinePrinter, onClick: onPrint },
    ...(tables.length ? [{ key: 'div', divider: true }] : []),
    ...tables.map(t => ({ key: `csv-${t.key}`, label: `Download CSV: ${t.title}`, icon: HiOutlineDownload, onClick: () => onCsv(t) })),
  ];
  return <MenuButton items={items} label="Export" className={`h-10 border-slate-200 ${FOCUS}`} />;
}

/** Export while there's nothing current to export (loading, or a "Couldn't load" screen): shown, but not usable */
function ExportUnavailable() {
  return (
    <button type="button" disabled title="Export is available once the report has loaded"
      className={`flex items-center justify-center gap-1 h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-gray-700 opacity-50 cursor-not-allowed ${FOCUS}`}>
      Export<HiOutlineChevronDown className="w-4 h-4" aria-hidden="true" />
    </button>
  );
}

/**
 * The filters bar: store (Super Admin), dates, Day / Month and All / Online / Offline when the report uses them,
 * then Refresh and Export. Wraps on a phone.
 *   report  the report Export works on: only one that is on screen and current (null while loading or after an
 *           error, so a CSV or print never carries figures the page isn't showing)
 */
export default function ReportFilters({
  def, from, to, group, type, services = null, service = '', onRange, onGroup, onType, onService, storeControl, report, loading, onRefresh, onPrint, onCsv,
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {storeControl}
      <DateRangeFilter from={from} to={to} openRange={Boolean(def?.openRange)} onChange={onRange} />
      {def?.usesGroup && <GroupSwitch value={group} onChange={onGroup} />}
      {def?.usesType && <TypeSwitch value={type} onChange={onType} />}
      {services?.length > 0 && (
        <select value={service} onChange={(e) => onService(e.target.value)} aria-label="Service" className={PILL}>
          <option value="">All services</option>
          {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <div className="flex items-center gap-2 ml-auto">
        <button type="button" onClick={onRefresh} disabled={loading} aria-label="Refresh the report" title="Refresh"
          className={`flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50 ${FOCUS}`}>
          <HiOutlineRefresh className={`w-5 h-5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
        </button>
        {report ? <ExportMenu report={report} onPrint={onPrint} onCsv={onCsv} /> : <ExportUnavailable />}
      </div>
    </div>
  );
}
