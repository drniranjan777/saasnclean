import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { TbBellRinging, TbMotorbike, TbWashMachine, TbShoppingBagCheck, TbPlus, TbRefresh, TbArrowRight, TbTruckDelivery, TbCircleCheck, TbListCheck, TbCheck } from 'react-icons/tb';
import api from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useLocations } from '../context/LocationContext';
import { useNewOrders } from '../context/NewOrdersContext';
import { can, isBranchRole } from '../utils/roles';
import BoardCard, { bulkMoveOf } from './orders/BoardCard';
import { TypeSwitch, StageTabs, ChipSwitch, SearchBox, STAGE_PANEL_ID, stageTabId } from './orders/BoardControls';
import { useOrderWorkflow, OrderDialogs } from './orders/useOrderWorkflow';
import { BOARD_COLUMNS, DELIVERED_RANGES, FINISHED, columnForLegacy, deliveredDays, handoverDay, validDay } from './orders/helpers';

const REFRESH_MS = 30 * 1000;
const COLUMN_LIMIT = 100; // the most the list API returns in one go
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// How each stage looks (icon and colours from the design)
const STAGE_LOOK = {
  new: { icon: TbBellRinging, iconClass: 'text-amber-500', pill: 'bg-amber-100 text-amber-700' },
  pickup: { icon: TbMotorbike, iconClass: 'text-indigo-500', pill: 'bg-indigo-100 text-indigo-700' },
  progress: { icon: TbWashMachine, iconClass: 'text-blue-500', pill: 'bg-blue-100 text-blue-700' },
  ready: { icon: TbShoppingBagCheck, iconClass: 'text-green-600', pill: 'bg-green-100 text-green-700' },
  out: { icon: TbTruckDelivery, iconClass: 'text-violet-500', pill: 'bg-violet-100 text-violet-700' },
  delivered: { icon: TbCircleCheck, iconClass: 'text-teal-600', pill: 'bg-teal-100 text-teal-700' },
};
// The step several orders can make together, per tab
const BULK = {
  new: { to: 'pickup_scheduled', label: 'Accept order' },
  progress: { to: 'ready', label: 'Mark ready' },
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
 * The Orders board: six tabs (New, Pickup, In progress, Ready, Out for delivery, Delivered), four cards in a row on
 * desktop, each card with its one main step. Open orders can be narrowed to those due today or late, several can be
 * accepted or marked ready together, and a wrong tap can be undone for a few seconds.
 * Filters live in the address (?type=, ?stage=new|pickup|progress|ready|out|delivered, ?q=, ?due=today|late, ?when= the
 * Delivered tab's days), so the bell, the search and other pages can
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
  const due = ['today', 'late'].includes(get('due')) ? get('due') : '';
  const range = DELIVERED_RANGES.find(r => r.key === get('when')) || DELIVERED_RANGES[0];

  // ---- Data: one list per stage (all of them, so that a tab opens at once), plus the counts ----
  const baseParams = useMemo(() => ({ search: q || undefined, orderType: type || undefined }), [q, type]);
  const [cols, setCols] = useState(() => Object.fromEntries(BOARD_COLUMNS.map(c => [c.key, { rows: [], total: 0, error: '', loaded: false }])));
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState(null);
  // The panel is shared by every client's server: an older one has no due dates, cleaning steps or bulk undo to offer
  const [modern, setModern] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  // Only the newest answer of each kind is used (typing and the live refresh can overlap)
  const seq = useRef({ cols: 0, counts: 0 });
  const shownKey = useRef(''); // which filters the cards on screen are for
  const loadColumns = useCallback(async ({ silent = false } = {}) => {
    const n = ++seq.current.cols;
    const key = JSON.stringify([baseParams, due, range.key]);
    const days = deliveredDays(range.key);
    if (!silent) setLoading(true);
    const list = (params) => api.get('/bookings', { params: { ...baseParams, limit: COLUMN_LIMIT, page: 1, ...params } });
    const answers = await Promise.allSettled(BOARD_COLUMNS.map(async (c) => {
      const status = c.statuses.join(',');
      if (c.key === 'delivered') return list({ status, finishedFrom: days.from, finishedTo: days.to });
      if (c.key === 'new') return list({ status, stage: 'new', due: due || undefined }); // app orders only
      const main = list({ status, due: due || undefined });
      if (c.key !== 'progress' || baseParams.orderType === 'online') return main;
      // Store orders made before they began in In progress may still be waiting to start
      const [a, waiting] = await Promise.all([main, list({ status: 'confirmed', orderType: 'offline', due: due || undefined })]);
      return { data: { bookings: [...(waiting.data?.bookings || []), ...(a.data?.bookings || [])], total: (waiting.data?.total ?? 0) + (a.data?.total ?? 0) } };
    }));
    if (n !== seq.current.cols) return;
    const sameView = shownKey.current === key;
    setCols(prev => Object.fromEntries(BOARD_COLUMNS.map((c, i) => {
      const a = answers[i];
      if (a.status === 'fulfilled') {
        const rows = a.value.data?.bookings || [];
        const total = a.value.data?.total ?? 0;
        if (c.key !== 'delivered') return [c.key, { rows, total, error: '', loaded: true }];
        // An older server doesn't know the handover dates filter and sends every finished order, newest first
        const inRange = rows.filter(b => { const d = handoverDay(b); return d >= days.from && d <= days.to; });
        return [c.key, { rows: inRange, total: inRange.length === rows.length ? total : inRange.length, error: '', loaded: true }];
      }
      // A failed background refresh keeps what's shown
      if (silent && sameView && prev[c.key].loaded) return [c.key, prev[c.key]];
      return [c.key, { rows: [], total: 0, error: a.reason?.message || 'Could not load these orders', loaded: false }];
    })));
    if (answers.some(a => a.status === 'fulfilled')) { shownKey.current = key; setUpdatedAt(new Date()); }
    setLoading(false);
  }, [baseParams, due, range.key]);

  const loadCounts = useCallback(async () => {
    const n = ++seq.current.counts;
    try {
      const res = await api.get('/admin/bookings/status-counts', { params: baseParams });
      if (n === seq.current.counts) { setCounts(res.data || null); if (res.data?.due) setModern(true); }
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

  // The open tab: the one in the address; without one, New (Workshop Staff: In progress, where their work is), or for a search (a pick in the bell or the header's
  // search) the first tab with a match, so the order looked for is on screen
  const stage = (BOARD_COLUMNS.find(c => c.key === get('stage')) || (q && BOARD_COLUMNS.find(c => cols[c.key].total > 0)) || BOARD_COLUMNS[role === 'workshop_staff' ? 2 : 0]).key;
  const shown = BOARD_COLUMNS.find(c => c.key === stage);
  const col = cols[stage];
  /** Open a tab from a button that goes away when pressed: the focus moves to the tab */
  const openStage = (key) => {
    update({ stage: key });
    document.getElementById(stageTabId(key))?.focus({ preventScroll: true });
  };

  const dueCount = (which, c) => [...c.statuses, ...(c.key === 'progress' ? ['confirmed_offline'] : [])]
    .reduce((n, s) => n + (counts?.due?.[which]?.[s] || 0), 0);

  // ---- Bulk update: choose cards, then one step for all of them ----
  const [picked, setPicked] = useState(null); // null: not choosing; else the chosen order ids
  const bulk = BULK[stage];
  const canPick = (b) => Boolean(bulk) && bulkMoveOf(b, role) === bulk.to;
  const pickable = bulk ? col.rows.filter(canPick) : [];
  const chosen = picked ? pickable.filter(b => picked.has(b.id)) : [];
  const viewKey = [stage, type, q, due].join('|');
  useEffect(() => { setPicked(null); }, [viewKey]); // another tab or filter: start over
  const onSelect = useCallback((id) => setPicked((prev) => {
    const next = new Set(prev || []);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const [bulkBusy, setBulkBusy] = useState(false);
  const runBulk = async () => {
    setBulkBusy(true);
    const failed = await wf.onBulkMove(chosen, bulk.to);
    setBulkBusy(false);
    setPicked(failed.length ? new Set(failed) : null);
  };

  const onSearch = useCallback((next, opts) => update({ q: next }, opts), [update]);
  const colCount = (c) => {
    if (c.key === 'delivered') return cols.delivered.loaded ? cols.delivered.total : null; // of the chosen days
    if (due && counts?.due) return dueCount(due, c);
    if (counts?.stages && c.key === 'new') return counts.stages.new;
    if (counts?.stages && c.key === 'progress') { // with the store orders not started yet (in "accepted" on the server)
      const { pickup_scheduled: scheduled = 0, picked_up: picked = 0, in_process: cleaning = 0 } = counts.counts;
      return cleaning + counts.stages.accepted - scheduled - picked;
    }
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
          <h1 className="text-xl sm:text-[22px] font-extrabold text-secondary tracking-tight leading-none whitespace-nowrap">Orders</h1>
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
          Orders matching “{q}”.{' '}
          <Link to={`/history?tab=all&q=${encodeURIComponent(q)}${type ? `&type=${type}` : ''}`} className="inline-flex items-center gap-1 text-secondary font-medium hover:underline">
            Older finished orders are in History<TbArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </p>
      )}

      <div aria-live="polite" className="sr-only">
        {loading ? '' : BOARD_COLUMNS.map(c => `${c.title}: ${colCount(c) ?? 0}`).join(', ')}
      </div>

      <StageTabs value={stage} onChange={(v) => update({ stage: v })} className="mb-4"
        stages={BOARD_COLUMNS.map(c => ({ key: c.key, title: c.title, count: colCount(c), look: STAGE_LOOK[c.key] }))} />

      {/* Delivered: which days. Other tabs: due today / late, and choosing several orders */}
      {(stage === 'delivered' || modern) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-4">
          {stage === 'delivered' ? (
            <ChipSwitch label="Delivered when" value={range.key} onChange={(v) => update({ when: v === DELIVERED_RANGES[0].key ? '' : v })}
              options={DELIVERED_RANGES.map(r => ({ value: r.key, label: r.label }))} />
          ) : (
            <ChipSwitch label="Due date" value={due} onChange={(v) => update({ due: v })}
              options={[
                { value: '', label: 'All' },
                { value: 'today', label: 'Due today', count: dueCount('today', shown) },
                { value: 'late', label: 'Late', count: dueCount('late', shown), tone: 'red' },
              ]} />
          )}
          {stage === 'delivered' && (
            <Link to="/history" className="ml-auto inline-flex items-center gap-1 text-sm text-secondary font-semibold hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
              Older orders in History<TbArrowRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          )}
          {!picked && pickable.length > 1 && (
            <button type="button" onClick={() => setPicked(new Set())}
              className="ml-auto h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-secondary hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
              <TbListCheck className="w-4 h-4" aria-hidden="true" />Select several
            </button>
          )}
        </div>
      )}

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
            <p className="text-sm text-slate-500 font-medium">{q ? `Nothing in ${shown.title} matches “${q}”` : stage === 'delivered' ? range.empty : due === 'late' ? 'Nothing is late here' : due === 'today' ? 'Nothing due today here' : shown.empty}</p>
            {/* A search with no match in this tab: say which other tab has some */}
            {q && BOARD_COLUMNS.filter(o => o.key !== stage && colCount(o) > 0).map(o => (
              <button key={o.key} type="button" onClick={() => openStage(o.key)} className="mt-1 mx-2 text-sm font-semibold text-primary-dark hover:underline rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                Show {colCount(o)} in {o.title}
              </button>
            ))}
            {stage === 'new' && !q && !due && <p className="text-sm text-slate-400 mt-1">New app orders appear here as they come in.</p>}
          </div>
        ) : (
          <>
            <div className={`${CARD_GRID} ${loading ? 'opacity-60' : ''}`}>
              {col.rows.map(b => (
                <BoardCard key={b.id} booking={b} now={now} role={role} storeName={storeName(b.locationId) || b.location?.name}
                  showStore={showStore} busy={wf.busyIds.has(b.id)} onMove={wf.onMove} onPickupStart={wf.onPickupStart} onStep={modern ? wf.onStep : undefined} onDialog={wf.onDialog} onDetails={wf.onDetails}
                  selecting={Boolean(picked)} canSelect={canPick(b)} selected={Boolean(picked?.has(b.id))} onSelect={onSelect} />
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

      {/* The bulk update's bar stays in view at the bottom while choosing */}
      {picked && bulk && (
        <div role="region" aria-label="Selected orders" className="sticky bottom-3 z-20 mt-4 mx-auto w-full max-w-xl flex flex-wrap items-center gap-2 p-2.5 pl-4 rounded-2xl bg-white border border-slate-200 shadow-lg">
          <p className="mr-auto text-sm font-bold text-secondary" aria-live="polite">{chosen.length} selected</p>
          {chosen.length < pickable.length && (
            <button type="button" disabled={bulkBusy} onClick={() => setPicked(new Set(pickable.map(b => b.id)))} className="h-10 px-3 rounded-lg text-sm font-semibold text-secondary hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">Select all</button>
          )}
          <button type="button" disabled={bulkBusy} onClick={() => setPicked(null)} className="h-10 px-3 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">Cancel</button>
          <button type="button" disabled={bulkBusy || !chosen.length} onClick={runBulk}
            className="h-10 px-4 inline-flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-sm font-bold disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2">
            <TbCheck className="w-4 h-4" strokeWidth={2.6} aria-hidden="true" />{bulkBusy ? 'Saving…' : bulk.label}
          </button>
        </div>
      )}

      <OrderDialogs wf={wf} role={role} locations={locations} storeName={storeName} bound={bound} />
    </div>
  );
}
