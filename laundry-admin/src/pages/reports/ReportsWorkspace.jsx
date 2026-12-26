import { isArabic } from '../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlineChartBar } from 'react-icons/hi';
import { errMsg } from '../../utils/billing';
import ReportFilters from './ReportFilters';
import ReportView from './ReportView';
import { csvFilename, downloadCsv, toCsv } from './csv';
import { printReport } from './printReport';
import { defaultRange, rangeText, validDay } from './ranges';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';
const GROUP_PARAMS = ['day', 'month'];
const TYPE_PARAMS = ['online', 'offline'];
const TAB_FADE_PX = 24; // the fade at an edge of the tab row where more tabs are hidden

/** Grey blocks in the shape of a report while it loads */
function Skeleton() {
  const block = 'bg-white rounded-2xl border border-slate-200 motion-safe:animate-pulse';
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-lg bg-slate-200/70 motion-safe:animate-pulse" />
        <div className="h-4 w-72 max-w-full rounded bg-slate-200/60 motion-safe:animate-pulse" />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className={`${block} h-24`} />)}
      </div>
      <div className={`${block} h-72`} />
      <div className={`${block} h-56`} />
    </div>
  );
}

function Problem({ title, message, onRetry, onReset, resetLabel = 'Use this month' }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center">
      <p className="text-slate-700 font-medium">{title}</p>
      {message && <p className="text-sm text-slate-500 mt-1">{message}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {onRetry && (
          <button type="button" onClick={onRetry} className={`px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-dark ${FOCUS}`}>
            Try again
          </button>
        )}
        {/* Dates from an old or edited link can be refused (e.g. more than 3 years): start again from the default */}
        {onReset && (
          <button type="button" onClick={onReset} className={`px-4 py-2 rounded-lg text-sm font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 ${FOCUS}`}>
            {resetLabel}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The reports area both panels share: group tabs, the group's reports, the filters bar and the report itself.
 * Everything the user picks is in the address (?r= report, ?from= / ?to= India days, ?group=day|month,
 * ?type=online|offline), so a link or a reload opens the same figures. The default is Sales for this month;
 * a report that allows an open range (unpaid dues) covers all dates when none are picked.
 *
 *   client        the panel's API client (store: api, base /api/v1; Super Admin: superApi, base /api/v1/superadmin)
 *   panel         'store' | 'super' (where the reports live on the API)
 *   storeLabel    the store the panel shows, for the header until the API names it
 *   storeControl  (def) => a control for the filters bar (the Super Admin's store picker), or a node
 *   extraParams   (def) => more query parameters for the report (the Super Admin's ?locationId=), or an object
 *   ready         false while the page is still working out those parameters (the report waits)
 */
export default function ReportsWorkspace({ client, panel = 'store', storeLabel = 'All stores', storeControl = null, extraParams = null, ready = true }) {
  const base = panel === 'super' ? '/reports' : '/admin/reports';

  // ---- The address holds the state ----
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsRef = useRef(searchParams);
  paramsRef.current = searchParams;
  const update = useCallback((patch, opts) => {
    const next = new URLSearchParams(paramsRef.current);
    Object.entries(patch).forEach(([k, v]) => { if (v) next.set(k, String(v)); else next.delete(k); });
    paramsRef.current = next;
    setSearchParams(next, opts);
  }, [setSearchParams]);
  const get = (k) => searchParams.get(k) || '';

  // ---- The reports this panel can open ----
  const [cat, setCat] = useState({ state: 'loading', groups: [], reports: [], error: '' });
  const catSeq = useRef(0);
  const loadCatalogue = useCallback(async () => {
    const n = ++catSeq.current;
    setCat(c => ({ ...c, state: 'loading', error: '' }));
    try {
      const res = await client.get(base);
      if (n !== catSeq.current) return;
      setCat({ state: 'ok', groups: res.data?.groups || [], reports: res.data?.reports || [], error: '' });
    } catch (err) {
      if (n !== catSeq.current) return;
      const message = errMsg(err, 'Could not load the reports');
      setCat({ state: 'error', groups: [], reports: [], error: message });
      toast.error(message);
    }
  }, [client, base]);
  useEffect(() => { loadCatalogue(); }, [loadCatalogue]);

  const reports = cat.reports;
  const def = reports.find(d => d.key === get('r')) || reports.find(d => d.key === 'sales') || reports[0] || null;
  // Tabs: the API's groups that have reports, in its order (and any group it forgot to name, at the end)
  const groups = useMemo(() => {
    const named = cat.groups.filter(g => reports.some(d => d.group === g.key));
    const extra = [...new Set(reports.map(d => d.group))].filter(k => !named.some(g => g.key === k)).map(k => ({ key: k, title: k }));
    return [...named, ...extra];
  }, [cat.groups, reports]);
  const groupReports = def ? reports.filter(d => d.group === def.group) : [];

  // ---- Filters (checked; anything odd in the address falls back to the default) ----
  const fromP = validDay(get('from'));
  const toP = validDay(get('to'));
  const picked = Boolean(fromP && toP && fromP <= toP);
  const month = defaultRange();
  const from = picked ? fromP : def?.openRange ? '' : month.from;
  const to = picked ? toP : def?.openRange ? '' : month.to;
  const groupP = GROUP_PARAMS.includes(get('group')) ? get('group') : '';
  const typeP = TYPE_PARAMS.includes(get('type')) ? get('type') : '';
  const serviceP = def?.key === 'services' && /^[\da-f-]{36}$/i.test(get('service')) ? get('service') : '';
  const extra = typeof extraParams === 'function' ? extraParams(def) : (extraParams || {});
  const extraKey = JSON.stringify(extra || {});

  const query = useMemo(() => {
    if (!def) return null;
    const q = {};
    if (from && to) { q.from = from; q.to = to; }
    if (def.usesGroup && groupP) q.group = groupP;
    if (def.usesType && typeP) q.type = typeP;
    if (serviceP) q.service = serviceP;
    Object.entries(JSON.parse(extraKey)).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') q[k] = v; });
    return q;
  }, [def, from, to, groupP, typeP, serviceP, extraKey]);

  // ---- The report (an answer to an older request is ignored) ----
  const [rep, setRep] = useState({ status: 'idle', report: null, error: '' });
  const seq = useRef(0);
  const loadReport = useCallback(async () => {
    if (!def || !query) return;
    const n = ++seq.current;
    setRep(s => ({ ...s, status: 'loading', error: '' }));
    try {
      const res = await client.get(`${base}/${encodeURIComponent(def.key)}`, { params: query });
      if (n !== seq.current) return;
      setRep({ status: 'ok', report: res.data || null, error: '' });
    } catch (err) {
      if (n !== seq.current) return;
      const message = errMsg(err, 'Could not load the report');
      setRep(s => ({ ...s, status: 'error', error: message }));
      toast.error(message);
    }
  }, [client, base, def, query]);
  useEffect(() => { if (ready) loadReport(); }, [ready, loadReport]);

  const report = rep.report && def && rep.report.key === def.key ? rep.report : null; // the one on screen
  const loading = rep.status === 'loading' || (!ready && !report);
  // Export works only on a report that is on screen and current: not while newer figures load (the old ones are
  // dimmed) and not under a "Couldn't load" screen (the old report is kept, but not shown and not for these filters)
  const exportable = report && rep.status === 'ok' ? report : null;

  // ---- Actions ----
  const viewRef = useRef(null);
  const storeText = report?.platform ? 'All stores (platform-wide)' : (report?.filters?.storeName || storeLabel);
  const serviceText = report?.services?.find(s => s.id === report.serviceId)?.name;
  const periodText = [report ? rangeText(report.filters?.from, report.filters?.to) : rangeText(from, to), serviceText].filter(Boolean).join(' · ');
  const onCsv = useCallback((table) => {
    if (!exportable) return;
    downloadCsv(csvFilename(exportable, table), toCsv(table.columns, table.rows, table.totals));
  }, [exportable]);
  const onPrint = () => { if (exportable) printReport(exportable, { container: viewRef.current, storeText, periodText }); };

  // A new range lets the server pick days or months again (a 3-year range by day would be a very long chart)
  const onRange = (f, t) => update({ from: f, to: t, group: '' });
  const pickReport = (key) => update({ r: key });
  const pickGroup = (key) => {
    const first = reports.find(d => d.group === key);
    if (first && first.key !== def?.key) pickReport(first.key);
  };

  // Tabs: arrow keys move between them (and open the group), Home / End jump to the ends
  const tabRefs = useRef({});
  const onTabKey = (e) => {
    const keys = groups.map(g => g.key);
    const at = keys.indexOf(def?.group);
    let next = null;
    if (e.key === (isArabic ? 'ArrowLeft' : 'ArrowRight')) next = keys[(at + 1) % keys.length];
    else if (e.key === (isArabic ? 'ArrowRight' : 'ArrowLeft')) next = keys[(at - 1 + keys.length) % keys.length];
    else if (e.key === 'Home') next = keys[0];
    else if (e.key === 'End') next = keys[keys.length - 1];
    if (!next) return;
    e.preventDefault();
    pickGroup(next);
    tabRefs.current[next]?.focus();
  };

  // On a phone the tabs scroll sideways (no scrollbar): the selected one is kept in view, and an edge fades where
  // more tabs are hidden. Only the tab row scrolls, never the page (a link or Back can change the group anywhere).
  const tabRowRef = useRef(null);
  const [tabEdges, setTabEdges] = useState({ left: false, right: false });
  const measureTabs = useCallback(() => {
    const row = tabRowRef.current;
    if (!row) return;
    const at = row.scrollLeft + (isArabic ? row.scrollWidth - row.clientWidth : 0); // right to left counts from 0 down
    const left = at > 1;
    const right = at + row.clientWidth < row.scrollWidth - 1;
    setTabEdges(e => (e.left === left && e.right === right ? e : { left, right }));
  }, []);
  const showSelectedTab = useCallback(() => {
    const row = tabRowRef.current;
    const tab = tabRefs.current[def?.group];
    if (!row || !tab) return;
    // Like scrollIntoView({ inline: 'nearest' }) inside the row (offsetLeft is from the row: it is position: relative),
    // with room for the edge fade
    const start = tab.offsetLeft - TAB_FADE_PX;
    const end = tab.offsetLeft + tab.offsetWidth + TAB_FADE_PX;
    if (start < row.scrollLeft) row.scrollLeft = start;
    else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
    measureTabs();
  }, [def?.group, measureTabs]);
  // On mount (once the tabs are drawn) and whenever the group changes
  useEffect(() => { showSelectedTab(); }, [showSelectedTab, groups.length]);
  // The row's width changes with the window or the panel's sidebar
  useEffect(() => {
    const row = tabRowRef.current;
    if (!row || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => showSelectedTab());
    ro.observe(row);
    return () => ro.disconnect();
  }, [showSelectedTab, groups.length]);
  const tabMask = tabEdges.left || tabEdges.right
    ? `linear-gradient(to right, ${tabEdges.left ? `transparent, #000 ${TAB_FADE_PX}px` : '#000'}, ${tabEdges.right ? `#000 calc(100% - ${TAB_FADE_PX}px), transparent` : '#000'})`
    : undefined;

  // ---- Screens ----
  if (cat.state === 'loading' && !reports.length) {
    return (
      <div className="relative">
        <div className="flex gap-2 border-b border-slate-200 mb-4 pb-2" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-8 w-28 rounded-lg bg-slate-200/70 motion-safe:animate-pulse" />)}
        </div>
        <p className="sr-only" role="status">Loading the reports</p>
        <Skeleton />
      </div>
    );
  }
  if (cat.state === 'error') return <Problem title="Couldn't load the reports" message={cat.error} onRetry={loadCatalogue} />;
  if (!reports.length || !def) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center">
        <HiOutlineChartBar className="w-12 h-12 text-slate-300 mx-auto mb-3" aria-hidden="true" />
        <p className="text-slate-700 font-medium">No reports are available yet</p>
      </div>
    );
  }

  const tabId = (key) => `report-tab-${key}`;
  const control = typeof storeControl === 'function' ? storeControl(def) : storeControl;

  // relative: the sr-only live region stays inside the page's scrolling box (the Super Admin's <main> isn't positioned)
  return (
    <div className="relative">
      {/* Groups */}
      <div ref={tabRowRef} role="tablist" aria-label="Report groups" onKeyDown={onTabKey} onScroll={measureTabs}
        style={tabMask ? { maskImage: tabMask, WebkitMaskImage: tabMask } : undefined}
        className="relative flex border-b border-slate-200 mb-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {groups.map(g => {
          const on = g.key === def.group;
          return (
            <button key={g.key} ref={(el) => { tabRefs.current[g.key] = el; }} id={tabId(g.key)} type="button" role="tab"
              aria-selected={on} aria-controls="report-panel" tabIndex={on ? 0 : -1} onClick={() => pickGroup(g.key)}
              className={`px-3 py-2.5 -mb-px text-[15px] whitespace-nowrap border-b-2 rounded-t ${FOCUS} ${on ? 'border-primary text-secondary font-bold' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 font-medium'}`}>
              {g.title}
            </button>
          );
        })}
      </div>

      <div id="report-panel" role="tabpanel" aria-labelledby={tabId(def.group)}>
        {/* The group's reports */}
        {groupReports.length > 1 && (
          <div role="group" aria-label="Reports" className="flex flex-wrap gap-2 mb-4">
            {groupReports.map(d => {
              const on = d.key === def.key;
              return (
                <button key={d.key} type="button" aria-pressed={on} onClick={() => pickReport(d.key)}
                  className={`px-3.5 py-1.5 rounded-full text-sm font-semibold border ${FOCUS} ${on ? 'bg-secondary text-white border-secondary' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-800'}`}>
                  {d.title}
                </button>
              );
            })}
          </div>
        )}

        <div className="mb-5">
          <ReportFilters
            def={def}
            from={from}
            to={to}
            group={groupP || report?.filters?.group || ''}
            type={typeP}
            services={report?.services}
            service={serviceP}
            onService={(v) => update({ service: v })}
            onRange={onRange}
            onGroup={(v) => update({ group: v })}
            onType={(v) => update({ type: v })}
            storeControl={control}
            report={exportable}
            loading={loading}
            onRefresh={loadReport}
            onPrint={onPrint}
            onCsv={onCsv}
          />
        </div>

        <div aria-live="polite" className="sr-only">
          {loading ? `Loading ${def.title}` : report ? `${report.title} for ${storeText}, ${periodText}` : ''}
        </div>

        {rep.status === 'error' ? (
          <Problem title={`Couldn't load ${def.title}`} message={rep.error} onRetry={loadReport}
            onReset={picked || groupP || serviceP ? () => update({ from: '', to: '', group: '', service: '' }) : null}
            resetLabel={def.openRange ? 'Use all dates' : 'Use this month'} />
        ) : report ? (
          <div aria-busy={loading} className={`motion-safe:transition-opacity ${loading ? 'opacity-60' : ''}`}>
            <ReportView ref={viewRef} report={report} storeText={storeText} periodText={periodText} onCsv={exportable ? onCsv : null} />
          </div>
        ) : (
          <Skeleton />
        )}
      </div>
    </div>
  );
}
