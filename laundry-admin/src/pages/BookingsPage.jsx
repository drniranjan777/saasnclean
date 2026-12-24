import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { TbClipboardCheck, TbWashMachine, TbShoppingBagCheck, TbPlus, TbRefresh, TbArrowRight } from 'react-icons/tb';
import api from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useLocations } from '../context/LocationContext';
import { useNewOrders } from '../context/NewOrdersContext';
import { can, isBranchRole } from '../utils/roles';
import BoardCard from './orders/BoardCard';
import { TypeSwitch, StageTabs, SearchBox, STAGE_PANEL_ID, stageTabId } from './orders/BoardControls';
import { useOrderWorkflow, OrderDialogs } from './orders/useOrderWorkflow';
import { BOARD_COLUMNS, FINISHED, columnForLegacy, validDay } from './orders/helpers';

const REFRESH_MS = 30 * 1000;
const COLUMN_LIMIT = 100; // the most the list API returns in one go
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// How each stage looks (icon and colours from the design)
const STAGE_LOOK = {
  start: { icon: TbClipboardCheck, iconClass: 'text-amber-500', pill: 'bg-amber-100 text-amber-700' },
  progress: { icon: TbWashMachine, iconClass: 'text-blue-500', pill: 'bg-blue-100 text-blue-700' },
  ready: { icon: TbShoppingBagCheck, iconClass: 'text-green-600', pill: 'bg-green-100 text-green-700' },
};

// Four cards in a row from 1280 px, three on a small laptop, two on a tablet. grid-cols-1 (minmax(0, 1fr)): without it
// the phone's one column grows to its widest card
const CARD_GRID = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 xl:gap-4';

/**
 * Old Orders links for finished orders (?tab=completed|cancelled, ?status=delivered|collected|cancelled) now open
 * History, with the same search and dates. Returns the History address, or '' to stay on the board.
 */
const historyLinkFor = (params) => {
  const tab = params.get('tab') || '';
  const status = params.get('status') || '';
  if (!['completed', 'cancelled'].includes(tab) && !FINISHED.includes(status)) return '';
  const next = new URLSearchParams();
  ['q', 'from', 'to', 'type', 'payment', 'open'].forEach((k) => { if (params.get(k)) next.set(k, params.get(k)); });
  const day = validDay(params.get('date')); // the dashboard's old one-day link
  if (day && !next.get('from') && !next.get('to')) { next.set('from', day); next.set('to', day); }
  if (FINISHED.includes(status)) next.set('status', status);
  else next.set('tab', tab);
  return `/history?${next}`;
};

export default function BookingsPage() {
  const [searchParams] = useSearchParams();
  const toHistory = historyLinkFor(searchParams);
  if (toHistory) return <Navigate to={toHistory} replace />;
  return <OrdersBoard />;
}

/**
 * The Orders board: open orders in three tabs (To start, In progress, Ready), four cards in a row on desktop, each card
 * with its one main step.
 * Filters live in the address (?type=, ?stage=start|progress|ready, ?q=), so the bell, the search and other pages can
 * link to it; ?open=<id> opens an order's details. The board reloads every 30 s while it's on screen and when the tab comes back into view.
 */
function OrdersBoard() {
  const { user } = useAuth();
  const role = user?.role;
  const { locations, current } = useLocations();
  const bound = isBranchRole(role); // works at one store
  const newOrders = useNewOrders();
  const storeName = useCallback((id) => locations.find(l => l.id === id)?.name, [locations]);
  const showStore = !bound && !current; // the owner on "All stores": say which store each order is at

  // ---- Filters in the address ----
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsRef = useRef(searchParams);
  paramsRef.current = searchParams;
  /** Change some filters, starting from the latest address (safe from timers and several calls in a row) */
  const update = useCallback((patch, opts) => {
    const next = new URLSearchParams(paramsRef.current);
    Object.entries(patch).forEach(([k, v]) => { if (v) next.set(k, String(v)); else next.delete(k); });
    paramsRef.current = next;
    setSearchParams(next, opts);
  }, [setSearchParams]);
  const get = (k) => searchParams.get(k) || '';
  const type = ['online', 'offline'].includes(get('type')) ? get('type') : '';
  const q = get('q').trim().slice(0, 100);
  const openId = get('open');

  // ---- Data: one list per stage (all three, so that a tab opens at once), plus the counts ----
  const baseParams = useMemo(() => ({ search: q || undefined, orderType: type || undefined }), [q, type]);
  const [cols, setCols] = useState(() => Object.fromEntries(BOARD_COLUMNS.map(c => [c.key, { rows: [], total: 0, error: '', loaded: false }])));
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  // Only the newest answer of each kind is used (typing and the live refresh can overlap)
  const seq = useRef({ cols: 0, counts: 0 });
  const shownKey = useRef(''); // which filters the cards on screen are for
  const loadColumns = useCallback(async ({ silent = false } = {}) => {
    const n = ++seq.current.cols;
    const key = JSON.stringify(baseParams);
    if (!silent) setLoading(true);
    const answers = await Promise.allSettled(BOARD_COLUMNS.map(c => api.get('/bookings', {
      params: { ...baseParams, status: c.statuses.join(','), limit: COLUMN_LIMIT, page: 1 },
    })));
    if (n !== seq.current.cols) return;
    const sameView = shownKey.current === key;
    setCols(prev => Object.fromEntries(BOARD_COLUMNS.map((c, i) => {
      const a = answers[i];
      if (a.status === 'fulfilled') return [c.key, { rows: a.value.data?.bookings || [], total: a.value.data?.total ?? 0, error: '', loaded: true }];
      // A failed background refresh keeps what's shown
      if (silent && sameView && prev[c.key].loaded) return [c.key, prev[c.key]];
      return [c.key, { rows: [], total: 0, error: a.reason?.message || 'Could not load these orders', loaded: false }];
    })));
    if (answers.some(a => a.status === 'fulfilled')) { shownKey.current = key; setUpdatedAt(new Date()); }
    setLoading(false);
  }, [baseParams]);

  const loadCounts = useCallback(async () => {
    const n = ++seq.current.counts;
    try {
      const res = await api.get('/admin/bookings/status-counts', { params: baseParams });
      if (n === seq.current.counts) setCounts(res.data || null);
    } catch {
      if (n === seq.current.counts) setCounts(null);
    }
  }, [baseParams]);

  useEffect(() => { loadColumns(); }, [loadColumns]);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  // ---- Order popup, step dialogs and status moves (shared with History) ----
  const refreshRef = useRef(null);
  const wf = useOrderWorkflow({ role, refreshRef });
  const { retryDrivers, setSelected } = wf;
  // changed: an order was just changed here, so a tab ringing for new orders looks again too
  const refreshAll = useCallback((changed) => Promise.all([
    loadColumns({ silent: true }), loadCounts(), changed ? newOrders.ordersChanged?.() : newOrders.refresh?.(), retryDrivers(),
  ]), [loadColumns, loadCounts, newOrders, retryDrivers]);
  refreshRef.current = refreshAll;

  // Live: refresh every 30 s while the page is in view, and on coming back to the tab; dates re-check each minute
  useEffect(() => {
    let last = Date.now();
    const tick = () => {
      // Coming back to the tab fires both "visible" and "focus": one reload is enough
      if (document.visibilityState !== 'visible' || Date.now() - last < 2000) return;
      last = Date.now();
      refreshRef.current?.();
    };
    const id = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    const clock = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => {
      clearInterval(id);
      clearInterval(clock);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, []);

  // ?open=<id> (a pick in the bell or a link): show that order, then drop it from the address
  const openSeq = useRef(0);
  useEffect(() => {
    if (!openId) return;
    const n = ++openSeq.current;
    update({ open: '' }, { replace: true });
    if (!UUID.test(openId)) { toast.error('Order not found'); return; }
    api.get(`/bookings/${openId}`)
      .then((res) => { if (n === openSeq.current && res.data) setSelected(res.data); })
      .catch((err) => { if (n === openSeq.current) toast.error(err.message || 'Order not found'); });
  }, [openId, update, setSelected]);

  // Old tab / status links (?tab=new from the bell, ?status=ready…) choose the stage that holds them
  const legacyStage = columnForLegacy(get('tab'), get('status'));
  const hasLegacy = Boolean(get('tab') || get('status'));
  useEffect(() => {
    if (hasLegacy) update({ tab: '', status: '', ...(legacyStage && { stage: legacyStage }) }, { replace: true });
  }, [hasLegacy, legacyStage, update]);

  // The open tab: the one in the address; without one, To start, or for a search (a pick in the bell or the header's
  // search) the first tab with a match, so the order looked for is on screen
  const stage = (BOARD_COLUMNS.find(c => c.key === get('stage')) || (q && BOARD_COLUMNS.find(c => cols[c.key].total > 0)) || BOARD_COLUMNS[0]).key;
  const shown = BOARD_COLUMNS.find(c => c.key === stage);
  const col = cols[stage];
  /** Open a tab from a button that goes away when pressed: the focus moves to the tab */
  const openStage = (key) => {
    update({ stage: key });
    document.getElementById(stageTabId(key))?.focus({ preventScroll: true });
  };

  const onSearch = useCallback((next, opts) => update({ q: next }, opts), [update]);
  const colCount = (c) => {
    if (counts?.counts) return c.statuses.reduce((n, s) => n + (counts.counts[s] || 0), 0);
    return cols[c.key].loaded ? cols[c.key].total : null;
  };
  const seeAll = (c) => {
    const p = new URLSearchParams({ status: c.statuses.join(',') });
    if (type) p.set('type', type);
    if (q) p.set('q', q);
    return `/history?${p}`;
  };

  return (
    <div>
      {/* Title, Online / Offline, search, new order: one row on desktop (as in the design); on phones the title and
          New order share the first row, then the switch, then a full-width search. On desktop the search takes the
          room left over (12rem to 20/24rem), so New order stays on the row from 1024px */}
      <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-5 gap-y-3 mb-4">
        <div className="order-1 flex items-center gap-1.5 sm:gap-2">
          <h1 className="text-xl sm:text-[22px] font-extrabold text-secondary tracking-tight leading-none whitespace-nowrap">Open orders</h1>
          <button type="button" onClick={() => refreshAll()} aria-label="Refresh the orders"
            title={updatedAt ? `Updated ${updatedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · refresh now` : 'Refresh now'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-secondary hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
            <TbRefresh className={`w-5 h-5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
        <TypeSwitch compact value={type} onChange={(v) => update({ type: v })} className="order-3 sm:order-2" />
        <SearchBox compact value={q} onSearch={onSearch} className="order-4 basis-full lg:order-3 lg:flex-1 lg:min-w-[12rem] lg:max-w-[20rem] xl:max-w-[24rem] lg:ml-auto" />
        {can(role, 'orders.create') && (
          <Link to="/pos" className="order-2 sm:order-3 lg:order-4 ml-auto lg:ml-0 h-10 px-3.5 sm:px-4 inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-sm font-bold shadow-sm whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2">
            <TbPlus className="w-5 h-5" strokeWidth={2.6} aria-hidden="true" /><span>New order</span>
          </Link>
        )}
      </div>

      {q && (
        <p className="mb-4 text-sm text-slate-500">
          Open orders matching “{q}”.{' '}
          <Link to={`/history?tab=all&q=${encodeURIComponent(q)}${type ? `&type=${type}` : ''}`} className="inline-flex items-center gap-1 text-secondary font-medium hover:underline">
            Finished orders are in History<TbArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </p>
      )}

      <div aria-live="polite" className="sr-only">
        {loading ? '' : BOARD_COLUMNS.map(c => `${c.title}: ${colCount(c) ?? 0}`).join(', ')}
      </div>

      <StageTabs value={stage} onChange={(v) => update({ stage: v })} className="mb-4"
        stages={BOARD_COLUMNS.map(c => ({ key: c.key, title: c.title, count: colCount(c), look: STAGE_LOOK[c.key] }))} />

      {/* The chosen tab's orders */}
      <section role="tabpanel" id={STAGE_PANEL_ID} aria-labelledby={stageTabId(stage)} className="min-w-0">
        {loading && !col.loaded && !col.error ? (
          <div className={CARD_GRID} aria-hidden="true">
            {[0, 1, 2, 3].map(i => <div key={i} className="h-64 bg-white rounded-xl border border-slate-200 motion-safe:animate-pulse" />)}
          </div>
        ) : col.error ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 text-center">
            <p className="text-slate-700 font-medium">Couldn't load these orders</p>
            <p className="text-sm text-slate-500 mt-1">{col.error}</p>
            <button type="button" onClick={() => loadColumns()} className="mt-3 px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2">Try again</button>
          </div>
        ) : col.rows.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-slate-200 px-6 py-6 text-center">
            <p className="text-sm text-slate-500 font-medium">{q ? `Nothing in ${shown.title} matches “${q}”` : shown.empty}</p>
            {/* A search with no match in this tab: say which other tab has some */}
            {q && BOARD_COLUMNS.filter(o => o.key !== stage && colCount(o) > 0).map(o => (
              <button key={o.key} type="button" onClick={() => openStage(o.key)} className="mt-1 mx-2 text-sm font-semibold text-primary-dark hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                Show {colCount(o)} in {o.title}
              </button>
            ))}
            {stage === 'start' && !q && <p className="text-sm text-slate-400 mt-1">New app orders appear here as they come in.</p>}
          </div>
        ) : (
          <>
            <div className={`${CARD_GRID} ${loading ? 'opacity-60' : ''}`}>
              {col.rows.map(b => (
                <BoardCard key={b.id} booking={b} now={now} role={role} storeName={storeName(b.locationId) || b.location?.name}
                  showStore={showStore} busy={wf.busyIds.has(b.id)} onMove={wf.onMove} onDialog={wf.onDialog} onDetails={wf.onDetails} />
              ))}
            </div>
            {col.total > col.rows.length && (
              <p className="mt-4 text-sm text-slate-500 text-center">
                Showing {col.rows.length} of {col.total} ·{' '}
                <Link to={seeAll(shown)} className="font-semibold text-secondary hover:underline">see all</Link>
              </p>
            )}
          </>
        )}
      </section>

      <OrderDialogs wf={wf} role={role} locations={locations} storeName={storeName} bound={bound} />
    </div>
  );
}
