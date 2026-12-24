import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { TbChevronLeft, TbChevronRight, TbInbox, TbArrowLeft } from 'react-icons/tb';
import api from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useLocations } from '../context/LocationContext';
import { useNewOrders } from '../context/NewOrdersContext';
import { isBranchRole } from '../utils/roles';
import { STATUS_ORDER, statusLabel } from '../utils/orderStatus';
import OrdersTable from './orders/OrdersTable';
import { TypeSwitch, SearchBox } from './orders/BoardControls';
import { DateFilter, SelectFilter } from './orders/OrderFilters';
import { useOrderWorkflow, OrderDialogs } from './orders/useOrderWorkflow';
import { BOARD_COLUMNS, FINISHED, METHOD_LABELS, PAYMENT_LABELS, rangeLabel, validDay } from './orders/helpers';

const PAGE_SIZE = 25;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Finished orders, by how they ended
const TABS = [
  { key: 'completed', label: 'Completed', statuses: ['delivered', 'collected'] },
  { key: 'cancelled', label: 'Cancelled', statuses: ['cancelled'] },
  { key: 'all', label: 'All finished', statuses: ['delivered', 'collected', 'cancelled'] },
];
const sameSet = (a, b) => a.length === b.length && a.every(s => b.includes(s));
// The Payment filter in the empty message: "No finished orders placed today that were refunded"
const PAYMENT_PHRASES = { paid: 'that are paid', pending: 'with payment pending', failed: 'with a failed payment', refunded: 'that were refunded' };

/**
 * Order history: finished orders (delivered or collected, cancelled, or both), newest first, 25 to a page, with the
 * order popup. Everything is in the address (?tab, ?q, ?from, ?to, ?type, ?payment, ?page, ?open), so links keep
 * their filters. ?status=a,b lists exactly those statuses instead (the board's "see all" for a full column);
 * ?status=all lists every order, open or finished, and ?method= narrows to a payment method (the Dashboard's figures).
 */
export default function HistoryPage() {
  const { user } = useAuth();
  const role = user?.role;
  const { locations } = useLocations();
  const bound = isBranchRole(role);
  const newOrders = useNewOrders();
  const storeName = useCallback((id) => locations.find(l => l.id === id)?.name, [locations]);

  // ---- Filters in the address ----
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsRef = useRef(searchParams);
  paramsRef.current = searchParams;
  /** Change some filters, starting from the latest address; any change but the page goes back to page 1 */
  const update = useCallback((patch, opts) => {
    const next = new URLSearchParams(paramsRef.current);
    Object.entries(patch).forEach(([k, v]) => { if (v) next.set(k, String(v)); else next.delete(k); });
    if (!('page' in patch) && !('open' in patch)) next.delete('page');
    paramsRef.current = next;
    setSearchParams(next, opts);
  }, [setSearchParams]);

  const get = (k) => searchParams.get(k) || '';
  // ?status= (a list of known statuses) wins over the tabs; it names a board column or a tab when it matches one.
  // ?status=all: every order, open or finished (the list then asks for no status at all)
  const everyStatus = get('status') === 'all';
  const custom = everyStatus ? [...STATUS_ORDER] : get('status').split(',').map(s => s.trim()).filter(s => STATUS_ORDER.includes(s));
  const tabFromStatus = custom.length ? TABS.find(t => sameSet(t.statuses, custom)) : null;
  const tab = tabFromStatus || (custom.length ? null : TABS.find(t => t.key === get('tab')) || TABS[0]);
  const statusCsv = everyStatus ? '' : (tab ? tab.statuses : custom).join(','); // text, so the list reloads only when it changes
  const column = !tab ? BOARD_COLUMNS.find(c => sameSet(c.statuses, custom)) : null;
  const finishedOnly = !tab && custom.every(s => FINISHED.includes(s)); // e.g. an old ?status=delivered link
  const type = ['online', 'offline'].includes(get('type')) ? get('type') : '';
  const q = get('q').trim().slice(0, 100);
  const oneDay = validDay(get('date'));
  const from = validDay(get('from')) || oneDay;
  const to = validDay(get('to')) || oneDay;
  const payment = PAYMENT_LABELS[get('payment')] ? get('payment') : '';
  const method = METHOD_LABELS[get('method')] ? get('method') : ''; // no control of its own: shown as a chip
  const page = Math.max(1, Math.floor(Number(get('page'))) || 1);
  const openId = get('open');

  // ---- Data ----
  const filterParams = useMemo(() => ({
    search: q || undefined,
    dateFrom: from || undefined,
    dateTo: to || undefined,
    paymentStatus: payment || undefined,
    paymentMethod: method || undefined,
    orderType: type || undefined,
  }), [q, from, to, payment, method, type]);
  const listParams = useMemo(() => ({ ...filterParams, status: statusCsv, page, limit: PAGE_SIZE }), [filterParams, statusCsv, page]);

  const [bookings, setBookings] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [counts, setCounts] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const seq = useRef({ list: 0, counts: 0 });
  const shownKey = useRef('');
  const loadList = useCallback(async ({ silent = false } = {}) => {
    const n = ++seq.current.list;
    const key = JSON.stringify(listParams);
    let moved = false;
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/bookings', { params: listParams });
      if (n !== seq.current.list) return;
      const pages = Math.max(1, res.data?.totalPages || 1);
      // A page past the end (orders moved away, or an old link): go to the last page there is
      if (listParams.page > pages) { moved = true; update({ page: pages > 1 ? pages : '' }, { replace: true }); return; }
      setBookings(res.data?.bookings || []);
      setTotal(res.data?.total ?? 0);
      setTotalPages(pages);
      setListError('');
      shownKey.current = key;
    } catch (err) {
      if (n !== seq.current.list) return;
      if (silent && shownKey.current === key) return; // a failed background refresh keeps what's shown
      shownKey.current = '';
      setBookings([]);
      setTotal(0);
      setTotalPages(1);
      setListError(err.message || 'Could not load the orders');
    } finally {
      if (n === seq.current.list && !moved) setLoading(false);
    }
  }, [listParams, update]);

  const loadCounts = useCallback(async () => {
    const n = ++seq.current.counts;
    try {
      const res = await api.get('/admin/bookings/status-counts', { params: filterParams });
      if (n === seq.current.counts) setCounts(res.data || null);
    } catch {
      if (n === seq.current.counts) setCounts(null);
    }
  }, [filterParams]);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(clock);
  }, []);

  // ---- Order popup and steps (shared with the board) ----
  const refreshRef = useRef(null);
  const wf = useOrderWorkflow({ role, refreshRef });
  const { retryDrivers, setSelected } = wf;
  const refreshAll = useCallback((changed) => Promise.all([
    loadList({ silent: true }), loadCounts(), changed ? newOrders.ordersChanged?.() : newOrders.refresh?.(), retryDrivers(),
  ]), [loadList, loadCounts, newOrders, retryDrivers]);
  refreshRef.current = refreshAll;

  // ?open=<id>: show that order, then drop it from the address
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

  const onSearch = useCallback((next, opts) => update({ q: next }, opts), [update]);
  const tabCount = (t) => (counts?.counts ? t.statuses.reduce((n, s) => n + (counts.counts[s] || 0), 0) : null);
  const anyFilter = Boolean(q || from || to || payment || method);
  const clearFilters = () => update({ q: '', from: '', to: '', date: '', payment: '', method: '' });
  const first = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const last = Math.min(total, page * PAGE_SIZE);
  const what = tab ? (tab.key === 'cancelled' ? 'cancelled orders' : tab.key === 'completed' ? 'completed orders' : 'finished orders')
    : everyStatus ? 'orders' : column ? `“${column.title}” orders` : `${custom.map(statusLabel).join(', ').toLowerCase()} orders`;

  return (
    <div>
      {/* Title and Online / Offline */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mb-5">
        <h1 className="text-[28px] sm:text-[32px] font-extrabold text-secondary tracking-tight leading-none">{tab || finishedOnly ? 'Order history' : 'Orders'}</h1>
        <TypeSwitch value={type} onChange={(v) => update({ type: v })} />
      </div>

      {/* Finished tabs, or the board column being listed in full */}
      {tab ? (
        <div className="relative flex border-b border-slate-200 mb-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Finished orders">
          {TABS.map(t => {
            const on = tab.key === t.key;
            const n = tabCount(t);
            return (
              <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => update({ tab: t.key === 'completed' ? '' : t.key, status: '' })}
                className={`flex items-center gap-2 px-3 py-2.5 -mb-px text-[15px] whitespace-nowrap border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-t ${on ? 'border-primary text-secondary font-bold' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 font-medium'}`}>
                {t.label}
                <span className={`px-2 min-w-[1.75rem] text-center rounded-full text-xs font-bold ${on ? 'bg-primary/10 text-primary' : 'bg-slate-100 text-slate-500'}`}>{n ?? '·'}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 mb-4 text-sm">
          {!finishedOnly && <Link to={`/orders${type ? `?type=${type}` : ''}`} className="inline-flex items-center gap-1 text-slate-500 hover:text-secondary"><TbArrowLeft className="w-4 h-4" aria-hidden="true" />Board</Link>}
          <span className="px-3 py-1 rounded-full bg-secondary/10 text-secondary font-semibold">{everyStatus ? 'All orders' : column ? column.title : custom.map(statusLabel).join(', ')}</span>
          <button type="button" onClick={() => update({ status: '', tab: '' })} className="text-slate-500 hover:text-slate-700 underline">{finishedOnly ? 'All completed orders' : 'Show order history'}</button>
        </div>
      )}

      {/* Search and filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <SearchBox value={q} onSearch={onSearch} className="flex-1 basis-full md:basis-72 md:max-w-md" />
        <DateFilter from={from} to={to} onChange={(f, t) => update({ from: f, to: t, date: '' })} />
        <SelectFilter label="Payment" value={payment} onChange={(v) => update({ payment: v })}
          options={Object.entries(PAYMENT_LABELS).map(([value, label]) => ({ value, label }))} />
        {method && (
          <button type="button" onClick={() => update({ method: '' })} aria-label={`Remove the filter: paid by ${METHOD_LABELS[method]}`}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-medium bg-secondary/10 text-secondary hover:bg-secondary/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
            Paid by {METHOD_LABELS[method]}<span aria-hidden="true">×</span>
          </button>
        )}
        {anyFilter && <button type="button" onClick={clearFilters} className="px-2 text-sm text-slate-500 hover:text-slate-700 underline">Clear filters</button>}
      </div>

      {/* Orders */}
      <div aria-live="polite" className="sr-only">{loading ? '' : `${total} order${total === 1 ? '' : 's'} found`}</div>
      {loading && bookings.length === 0 ? (
        <div className="space-y-2" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="h-14 bg-white rounded-xl border border-slate-200 motion-safe:animate-pulse" />)}
        </div>
      ) : listError ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <p className="text-slate-700 font-medium">Couldn't load the orders</p>
          <p className="text-sm text-slate-500 mt-1">{listError}</p>
          <button type="button" onClick={() => loadList()} className="mt-4 px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-dark">Try again</button>
        </div>
      ) : bookings.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <TbInbox className="w-12 h-12 text-slate-300 mx-auto mb-3" aria-hidden="true" />
          <p className="text-slate-700 font-medium">
            {q ? `No ${what} match “${q}”` : `No ${type ? `${type} ` : ''}${what}`}
            {(from || to) ? ` placed ${rangeLabel(from, to).toLowerCase()}` : ''}
            {/* Say so when a payment filter narrows the list too, or it reads as if there were no orders at all */}
            {payment ? ` ${PAYMENT_PHRASES[payment]}` : ''}
            {method ? ` paid by ${METHOD_LABELS[method]}` : ''}
          </p>
          {anyFilter && <button type="button" onClick={clearFilters} className="mt-3 text-sm text-secondary hover:underline">Clear the filters</button>}
        </div>
      ) : (
        <div className={loading ? 'opacity-60' : ''}>
          <OrdersTable bookings={bookings} now={now} role={role} isManager={bound} storeName={storeName} busyIds={wf.busyIds}
            onMove={wf.onMove} onDialog={wf.onDialog} onDetails={wf.onDetails} />
        </div>
      )}

      {!listError && total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
          <span className="text-sm text-slate-500">Showing {first}–{last} of {total} order{total === 1 ? '' : 's'}</span>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => update({ page: page - 1 > 1 ? page - 1 : '' })} disabled={page <= 1}
                className="flex items-center gap-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white disabled:opacity-40 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                <TbChevronLeft className="rtl:-scale-x-100 w-4 h-4" aria-hidden="true" />Previous
              </button>
              <span className="text-sm text-slate-500">Page {Math.min(page, totalPages)} of {totalPages}</span>
              <button type="button" onClick={() => update({ page: page + 1 })} disabled={page >= totalPages}
                className="flex items-center gap-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white disabled:opacity-40 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                Next<TbChevronRight className="rtl:-scale-x-100 w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      <OrderDialogs wf={wf} role={role} locations={locations} storeName={storeName} bound={bound} />
    </div>
  );
}
