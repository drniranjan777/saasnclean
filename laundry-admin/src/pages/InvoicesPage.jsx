import { ltr } from '../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { TbChevronLeft, TbChevronRight, TbEye, TbFileInvoice, TbPrinter, TbRefresh } from 'react-icons/tb';
import api from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useLocations } from '../context/LocationContext';
import { isBranchRole } from '../utils/roles';
import { rupee, errMsg, openPrintWindow, invoiceLink } from '../utils/billing';
import { formatDate, formatDateTime } from '../utils/orderStatus';
import { TypeSwitch, SearchBox } from './orders/BoardControls';
import { DateFilter } from './orders/OrderFilters';
import { formatPhone, rangeLabel, validDay } from './orders/helpers';

const PAGE_SIZE = 25;
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';

// Every invoice is in one of these (the server sorts them). Refunded only shows when there are some.
const TABS = [
  { key: 'all', label: 'All', empty: 'No invoices' },
  { key: 'paid', label: 'Paid', empty: 'No paid invoices' },
  { key: 'due', label: 'To pay', empty: 'No invoices waiting for payment' },
  { key: 'refunded', label: 'Refunded', empty: 'No refunded invoices', onlyWithSome: true },
  { key: 'cancelled', label: 'Cancelled', empty: 'No cancelled invoices' },
];

// state (from the server) → its label
const STATES = {
  paid: { text: 'Paid', className: 'bg-green-50 text-green-700' },
  overpaid: { text: 'Paid', className: 'bg-green-50 text-green-700' },
  unpaid: { text: 'Unpaid', className: 'bg-orange-50 text-orange-700' },
  partially_paid: { text: 'Part paid', className: 'bg-amber-50 text-amber-800' },
  refunded: { text: 'Refunded', className: 'bg-slate-100 text-slate-600' },
  cancelled: { text: 'Cancelled', className: 'bg-red-50 text-red-700' },
  order_cancelled: { text: 'Order cancelled', className: 'bg-red-50 text-red-700' },
};

/** The invoice's state, and what goes with it: the balance, or what replaced a cancelled invoice and why */
function State({ invoice }) {
  const look = STATES[invoice.state] || STATES.unpaid;
  const more = invoice.state === 'partially_paid' ? `${rupee(invoice.balanceDue)} to pay`
    : invoice.state === 'cancelled' ? (invoice.replacedBy ? `Replaced by ${invoice.replacedBy}` : 'Not replaced') : '';
  return (
    <span className="block">
      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${look.className}`}>{look.text}</span>
      {more && <span className="block mt-0.5 text-xs text-slate-500" title={invoice.cancelReason ? `Reason: ${invoice.cancelReason}` : undefined}>{more}</span>}
    </span>
  );
}

const tabId = (key) => `invoices-${key}`;

/** Opens the order in the order list, with its details on screen */
const orderLink = (i) => `/history?${new URLSearchParams({ status: 'all', q: i.orderNumber, open: i.bookingId })}`;

/**
 * Invoices: every invoice of the store (the owner: of the store picked in the top bar, or all stores), newest first,
 * 25 to a page, with search. View opens the invoice as it prints; Print opens it with the print dialog.
 * Everything is in the address (?q, ?tab, ?from, ?to, ?type, ?page), so a link keeps its filters.
 */
export default function InvoicesPage() {
  const { user } = useAuth();
  const { current } = useLocations();
  const showStore = !isBranchRole(user?.role) && !current; // the owner on "All stores"

  // ---- Filters in the address ----
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsRef = useRef(searchParams);
  paramsRef.current = searchParams;
  /** Change some filters, starting from the latest address; any change but the page goes back to page 1 */
  const update = useCallback((patch, opts) => {
    const next = new URLSearchParams(paramsRef.current);
    Object.entries(patch).forEach(([k, v]) => { if (v) next.set(k, String(v)); else next.delete(k); });
    if (!('page' in patch)) next.delete('page');
    paramsRef.current = next;
    setSearchParams(next, opts);
  }, [setSearchParams]);
  const get = (k) => searchParams.get(k) || '';
  const tab = TABS.find(t => t.key === get('tab')) || TABS[0];
  const type = ['online', 'offline'].includes(get('type')) ? get('type') : '';
  const q = get('q').trim().slice(0, 100);
  const from = validDay(get('from'));
  const to = validDay(get('to'));
  const page = Math.max(1, Math.floor(Number(get('page'))) || 1);

  // ---- Data ----
  const params = useMemo(() => ({
    search: q || undefined, tab: tab.key, dateFrom: from || undefined, dateTo: to || undefined, orderType: type || undefined, page, limit: PAGE_SIZE,
  }), [q, tab.key, from, to, type, page]);
  const [data, setData] = useState(null); // the last answer
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seq = useRef(0); // only the newest answer is used
  const load = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    try {
      const res = await api.get('/admin/invoices', { params });
      if (n !== seq.current) return;
      // A page past the end (an old link): go to the last page there is
      if (params.page > res.data.totalPages) { update({ page: res.data.totalPages > 1 ? res.data.totalPages : '' }, { replace: true }); return; }
      setData(res.data);
      setError('');
      setLoading(false);
    } catch (err) {
      if (n !== seq.current) return;
      setData(null);
      setError(errMsg(err, 'Could not load the invoices'));
      setLoading(false);
    }
  }, [params, update]);
  // Leaving the page (or changing a filter) drops the answer still on its way
  useEffect(() => { load(); return () => { seq.current += 1; }; }, [load]);

  const onSearch = useCallback((next, opts) => update({ q: next }, opts), [update]);
  const open = async (invoice, print) => {
    try { await openPrintWindow(() => invoiceLink(invoice.id, { print })); } catch (err) { toast.error(errMsg(err)); }
  };

  // "Show 12 in All" goes away when pressed: the keyboard focus moves to the All button
  const showAll = () => { update({ tab: '' }); document.getElementById(tabId('all'))?.focus({ preventScroll: true }); };

  const invoices = data?.invoices || [];
  const total = data?.total || 0;
  const totalPages = data?.totalPages || 1;
  const anyFilter = Boolean(q || from || to);
  const tabs = TABS.filter(t => !t.onlyWithSome || t.key === tab.key || data?.counts?.[t.key] > 0);
  // short: only the icons on a tablet, where the table has no room for the words
  const actions = (i, short) => [
    { key: 'view', label: 'View', icon: TbEye, run: () => open(i, false) },
    { key: 'print', label: 'Print', icon: TbPrinter, run: () => open(i, true) },
  ].map(a => (
    <button key={a.key} type="button" onClick={a.run} aria-label={`${a.label} invoice ${i.invoiceNumber}`} title={short ? a.label : undefined}
      className={`inline-flex items-center justify-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-secondary hover:bg-slate-50 ${FOCUS}`}>
      <a.icon className="w-4 h-4" aria-hidden="true" /><span className={short ? 'hidden lg:inline' : ''}>{a.label}</span>
    </button>
  ));
  const numberButton = (i) => (
    <button type="button" onClick={() => open(i, false)} title="View the invoice"
      className={`font-bold text-left text-secondary hover:underline rounded ${i.state === 'cancelled' ? 'line-through decoration-slate-400' : ''} ${FOCUS}`}>{i.invoiceNumber}</button>
  );
  const orderType = (i) => (i.orderType === 'offline' ? 'Offline' : 'Online');
  // An order moved to another store after it was invoiced: this store's manager can't open it any more
  const movedAway = (i) => isBranchRole(user?.role) && i.orderLocationId !== i.locationId;
  const orderNumber = (i, text) => (movedAway(i)
    ? <span className="text-slate-600">{text} <span className="text-xs">(moved{i.orderStoreName ? ` to ${i.orderStoreName}` : ''})</span></span>
    : <Link to={orderLink(i)} className={`font-medium text-secondary hover:underline rounded ${FOCUS}`}>{text}</Link>);

  return (
    <div>
      {/* Title, Online / Offline and search: one row on desktop, as on the Orders page */}
      <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-5 gap-y-3 mb-4">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <h1 className="text-xl sm:text-[22px] font-extrabold text-secondary tracking-tight leading-none whitespace-nowrap">Invoices</h1>
          <button type="button" onClick={load} aria-label="Refresh the invoices" title="Refresh now"
            className={`p-1.5 rounded-lg text-slate-400 hover:text-secondary hover:bg-white ${FOCUS}`}>
            <TbRefresh className={`w-5 h-5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
        <TypeSwitch compact value={type} onChange={(v) => update({ type: v })} />
        <SearchBox compact value={q} onSearch={onSearch} placeholder="Invoice no, order ID, name or mobile" label="Search invoices"
          className="basis-full lg:basis-0 lg:flex-1 lg:max-w-[26rem] lg:ml-auto" />
      </div>

      {/* Paid / To pay / Cancelled, the dates, and the money of what is listed */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 mb-4">
        <div role="group" aria-label="Invoices to show" className="flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-1 bg-white border border-slate-200 rounded-xl shadow-sm">
          {tabs.map(t => {
            const on = t.key === tab.key;
            return (
              <button key={t.key} id={tabId(t.key)} type="button" aria-pressed={on} onClick={() => { if (!on) update({ tab: t.key === 'all' ? '' : t.key }); }}
                className={`flex-shrink-0 h-8 px-2.5 sm:px-3.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-semibold whitespace-nowrap motion-safe:transition-colors ${FOCUS} ${on ? 'bg-secondary text-white' : 'text-slate-700 hover:bg-slate-50'}`}>
                {t.label}<span className={`text-xs ${on ? 'text-white/80' : 'text-slate-500'}`}>{data?.counts?.[t.key] ?? '·'}</span>
              </button>
            );
          })}
        </div>
        <DateFilter title="Invoice date" from={from} to={to} onChange={(f, t) => update({ from: f, to: t })} />
        {anyFilter && <button type="button" onClick={() => update({ q: '', from: '', to: '' })} className={`text-sm text-slate-500 hover:text-slate-700 underline rounded ${FOCUS}`}>Clear</button>}
        {data && total > 0 && tab.key !== 'cancelled' && (
          <dl className={`flex flex-wrap gap-x-5 gap-y-1 text-sm lg:ml-auto ${loading ? 'opacity-60' : ''}`}>
            {[['Invoiced', data.summary.invoiced], ['GST', data.summary.gst], ...(data.summary.toCollect > 0 ? [['To collect', data.summary.toCollect]] : [])].map(([name, amount]) => (
              <div key={name} className="flex items-baseline gap-1.5"><dt className="text-slate-500">{name}</dt><dd className="font-bold text-secondary">{rupee(amount)}</dd></div>
            ))}
          </dl>
        )}
      </div>

      <div aria-live="polite" className="sr-only">{loading ? '' : error ? "Couldn't load the invoices" : `${total} invoice${total === 1 ? '' : 's'} found`}</div>
      {loading && invoices.length === 0 ? (
        <div className="space-y-2" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="h-14 bg-white rounded-xl border border-slate-200 motion-safe:animate-pulse" />)}
        </div>
      ) : error ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <p className="text-slate-700 font-medium">Couldn't load the invoices</p>
          <p className="text-sm text-slate-500 mt-1">{error}</p>
          <button type="button" onClick={load} className={`mt-4 px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-dark focus-visible:ring-offset-2 ${FOCUS}`}>Try again</button>
        </div>
      ) : invoices.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <TbFileInvoice className="w-10 h-10 text-slate-300 mx-auto mb-2" aria-hidden="true" />
          <p className="text-slate-700 font-medium">
            {tab.empty}{q ? ` match “${q}”` : ''}{from || to ? ` (${rangeLabel(from, to).toLowerCase()})` : ''}{type ? `, ${type} orders` : ''}
          </p>
          {tab.key !== 'all' && data?.counts?.all > 0 && (
            <button type="button" onClick={showAll} className={`mt-2 text-sm font-semibold text-primary-dark hover:underline rounded ${FOCUS}`}>
              Show {data.counts.all} in All
            </button>
          )}
        </div>
      ) : (
        <div className={loading ? 'opacity-60' : ''} aria-busy={loading || undefined}>
          {/* Tablets and up: a table */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-200">
                  <tr>
                    <th scope="col" className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-left">Invoice</th>
                    <th scope="col" className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-left">Customer</th>
                    <th scope="col" className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-left">Order</th>
                    {showStore && <th scope="col" className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-left hidden lg:table-cell">Store</th>}
                    <th scope="col" className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-right">Amount</th>
                    <th scope="col" className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-left">Status</th>
                    <th scope="col" className="px-2.5 lg:px-3 xl:px-4 py-2.5"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map(i => (
                    <tr key={i.id} className="hover:bg-slate-50/70">
                      <td className="px-2.5 lg:px-3 xl:px-4 py-2.5 whitespace-nowrap">
                        {numberButton(i)}
                        <span className="block text-xs text-slate-500" title={formatDateTime(i.issuedAt)}>{formatDate(i.issuedAt)}</span>
                      </td>
                      <td className="px-2.5 lg:px-3 xl:px-4 py-2.5">
                        <span className="block font-medium text-slate-800 truncate max-w-[8rem] lg:max-w-[14rem]" title={i.customerName || undefined}>{i.customerName || 'Walk-in customer'}</span>
                        {i.customerPhone && <span className="block text-xs text-slate-500 whitespace-nowrap">{formatPhone(i.customerPhone)}</span>}
                        {showStore && i.storeName && <span className="lg:hidden block text-xs text-slate-500 truncate max-w-[8rem]" title={i.storeName}>{i.storeName}</span>}
                      </td>
                      <td className="px-2.5 lg:px-3 xl:px-4 py-2.5 whitespace-nowrap">
                        {orderNumber(i, ltr(`#${i.orderNumber}`))}
                        <span className="block text-xs text-slate-500">{orderType(i)}</span>
                      </td>
                      {showStore && <td className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-slate-600 hidden lg:table-cell">{i.storeName || '—'}</td>}
                      <td className="px-2.5 lg:px-3 xl:px-4 py-2.5 text-right whitespace-nowrap">
                        <span className={`block font-bold ${i.state === 'cancelled' ? 'text-slate-500 line-through' : 'text-secondary'}`}>{rupee(i.total)}</span>
                        {i.taxTotal > 0 && <span className="block text-xs text-slate-500">GST {rupee(i.taxTotal)}</span>}
                      </td>
                      <td className="px-2.5 lg:px-3 xl:px-4 py-2.5"><State invoice={i} /></td>
                      <td className="px-2.5 lg:px-3 xl:px-4 py-2.5"><div className="flex justify-end gap-1.5">{actions(i, true)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Phones: one card per invoice */}
          <ul className="md:hidden space-y-3">
            {invoices.map(i => (
              <li key={i.id} className="bg-white rounded-xl border border-slate-200 shadow-sm p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {numberButton(i)}
                    <p className="text-xs text-slate-500">{formatDate(i.issuedAt)} · {orderNumber(i, `Order #${i.orderNumber}`)} · {orderType(i)}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className={`font-bold ${i.state === 'cancelled' ? 'text-slate-500 line-through' : 'text-secondary'}`}>{rupee(i.total)}</p>
                    {i.taxTotal > 0 && <p className="text-xs text-slate-500">GST {rupee(i.taxTotal)}</p>}
                  </div>
                </div>
                <div className="mt-2 flex items-start justify-between gap-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-slate-800 truncate">{i.customerName || 'Walk-in customer'}</p>
                    {i.customerPhone && <p className="text-xs text-slate-500">{formatPhone(i.customerPhone)}</p>}
                    {showStore && i.storeName && <p className="text-xs text-slate-500 truncate">{i.storeName}</p>}
                  </div>
                  <div className="text-right flex-shrink-0 max-w-[50%]"><State invoice={i} /></div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">{actions(i)}</div>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <span className="text-sm text-slate-500">Showing {(data.page - 1) * PAGE_SIZE + 1}–{Math.min(total, data.page * PAGE_SIZE)} of {total} invoice{total === 1 ? '' : 's'}</span>
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => update({ page: page - 1 > 1 ? page - 1 : '' })} disabled={page <= 1}
                  className={`flex items-center gap-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white disabled:opacity-40 hover:bg-slate-50 ${FOCUS}`}>
                  <TbChevronLeft className="rtl:-scale-x-100 w-4 h-4" aria-hidden="true" />Previous
                </button>
                <span className="text-sm text-slate-500">Page {Math.min(page, totalPages)} of {totalPages}</span>
                <button type="button" onClick={() => update({ page: page + 1 })} disabled={page >= totalPages}
                  className={`flex items-center gap-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white disabled:opacity-40 hover:bg-slate-50 ${FOCUS}`}>
                  Next<TbChevronRight className="rtl:-scale-x-100 w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
