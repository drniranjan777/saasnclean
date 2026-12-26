import { tServer, hasUpi, named } from '../i18n';
import { askText } from '../components/AskDialog';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  HiOutlineArrowLeft, HiOutlineDuplicate, HiOutlineDocumentDuplicate, HiOutlineTrash, HiOutlinePrinter, HiOutlineTag,
  HiOutlineCheckCircle, HiOutlineLockOpen, HiOutlinePlus, HiOutlineCash, HiOutlineClock, HiOutlineX, HiOutlineViewList,
} from 'react-icons/hi';
import api from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import {
  rupee, errMsg, label, badgeClass, openPrintWindow, invoiceLink, GARMENT_STATUSES, PAPER_SIZES, LABEL_SIZES, loadCatalogue,
} from '../utils/billing';
import { can } from '../utils/roles';
import { cleanAmount, cleanKg, isAmount, isKg, piecesOf } from './pos/billMath';

/**
 * Garments & billing for one order: every physical garment is its own record with its own tag and price.
 * Price, clone, duplicate or remove garments while pricing is open, then finalize: the server works out the
 * totals (in paise), updates the payment position and issues (or re-issues) the invoice.
 */
export default function GarmentBillingPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin'; // owner only: "Cancel only" an invoice, refund to wallet (admin-only on the server)
  // Pricing, invoices and payments (the front desk). Without it (Workshop Staff) the page is the garment list:
  // set garment stages and print tags only.
  const canBill = can(user?.role, 'billing');
  // "Delivered" is handover work (can't be undone): Workshop Staff only get the processing stages
  const stages = can(user?.role, 'orders.handover') ? GARMENT_STATUSES : GARMENT_STATUSES.filter(s => s !== 'delivered');
  const [board, setBoard] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [invoice, setInvoice] = useState(null);
  const [catalogue, setCatalogue] = useState([]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [historyOf, setHistoryOf] = useState(null);
  const [orderDiscount, setOrderDiscount] = useState('');
  const [paperSize, setPaperSize] = useState('');
  const [labelSize, setLabelSize] = useState('');
  const [add, setAdd] = useState({ itemId: '', name: '', serviceId: '', price: '', quantity: 1, kg: '', pieces: '' });
  const [pay, setPay] = useState({ amount: '', method: 'cash', reference: '' });

  const loadInvoice = async () => {
    if (!canBill) return; // the invoice endpoints are the front desk's
    try {
      const res = await api.get(`/admin/bookings/${id}/invoice`);
      setInvoice(res.data.invoice);
    } catch {
      setInvoice(null);
    }
  };
  const load = async () => {
    try {
      const res = await api.get(`/admin/bookings/${id}/garments`);
      setBoard(res.data);
      setLoadError('');
      setOrderDiscount(String(res.data.booking.discount || ''));
    } catch (err) {
      // Shown in place of the page only while there is no board yet; a later reload keeps the board and just warns
      setLoadError(errMsg(err, 'Could not load the order'));
      toast.error(errMsg(err, 'Could not load the order'));
      return; // no order, no invoice to look up
    }
    loadInvoice();
  };
  useEffect(() => { setLoadError(''); load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (canBill && board?.booking?.location?.id) loadCatalogue(board.booking.location.id).then(setCatalogue).catch(() => {}); }, [canBill, board?.booking?.location?.id]);

  /** Run a request that returns the updated board */
  const run = async (fn, { reloadInvoice = false } = {}) => {
    setBusy(true);
    try {
      const res = await fn();
      if (res?.data?.garments) setBoard(res.data);
      if (res?.message) toast.success(res.message);
      if (reloadInvoice) await loadInvoice();
      return res;
    } catch (err) {
      toast.error(errMsg(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const finalized = board?.booking?.pricingStatus === 'finalized';
  const closed = ['cancelled', 'delivered', 'collected'].includes(board?.booking?.status);
  const garments = board?.garments || [];
  const allSelected = garments.length > 0 && selected.size === garments.length;
  const groups = useMemo(() => {
    const m = new Map();
    for (const g of garments) m.set(g.name, (m.get(g.name) || 0) + 1);
    return [...m.entries()];
  }, [garments]);

  if (!board && loadError) {
    // Unknown id, or another store's order (the server answers 404 "Order not found" for both)
    const notFound = /not found/i.test(loadError);
    return (
      <div className="max-w-md mx-auto text-center py-16" role="alert">
        <p className="text-lg font-semibold text-gray-800">{notFound ? 'Order not found' : 'Could not load the order'}</p>
        <p className="text-sm text-gray-500 mt-1">{notFound ? 'It may belong to another store, or the link is wrong.' : loadError}</p>
        <div className="mt-4 flex justify-center gap-2">
          <Link to="/orders" className="inline-flex items-center gap-1 px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium"><HiOutlineArrowLeft className="w-4 h-4" />Back to orders</Link>
          {!notFound && <button type="button" onClick={() => { setLoadError(''); load(); }} className="px-4 py-2 border rounded-lg text-sm">Try again</button>}
        </div>
      </div>
    );
  }
  if (!board) return <p className="text-gray-400 text-center py-12">Loading…</p>;
  const { booking, payment, services, preview } = board;

  const patchGarment = (g, body) => run(() => api.patch(`/admin/garments/${g.id}`, body));
  const onPriceBlur = (g, field, value) => {
    const v = value === '' ? 0 : Number(value);
    if (Number.isNaN(v) || v < 0) { toast.error('Enter an amount'); return; }
    if (Math.round(v * 100) === Math.round(Number(g[field]) * 100)) return;
    patchGarment(g, { [field]: v });
  };

  const byKg = catalogue.some(c => c.id === add.itemId && c.perKg);
  const addGarment = async () => {
    const body = { quantity: Number(add.quantity) || 1, serviceId: add.serviceId || undefined };
    if (add.itemId) body.itemId = add.itemId;
    if (add.name.trim()) body.name = add.name.trim();
    if (add.price !== '') body.price = Number(add.price);
    if (byKg) Object.assign(body, { quantity: 1, kg: Number(add.kg), pieces: piecesOf(add.pieces) || undefined });
    const res = await run(() => api.post(`/admin/bookings/${id}/garments`, body));
    if (res) setAdd({ itemId: '', name: '', serviceId: add.serviceId, price: '', quantity: 1, kg: '', pieces: '' });
  };

  const finalize = () => run(() => api.post(`/admin/bookings/${id}/finalize-pricing`, orderDiscount !== '' ? { orderDiscount: Number(orderDiscount) } : {}), { reloadInvoice: true });
  const reopen = async () => {
    const reason = await askText({ title: 'Reopen pricing?', text: 'The current invoice stays until you finalize again.', action: 'Reopen pricing', required: true });
    if (reason) run(() => api.post(`/admin/bookings/${id}/reopen-pricing`, { reason }));
  };

  const printInvoice = async () => {
    if (!invoice) return;
    try { await openPrintWindow(() => invoiceLink(invoice.id, { size: paperSize || undefined })); } catch (err) { toast.error(errMsg(err)); }
  };
  const generateInvoice = () => run(() => api.post(`/admin/bookings/${id}/invoice`), { reloadInvoice: true }).then(() => load());
  const cancelInvoice = async (reissue) => {
    const reason = await askText(reissue
      ? { title: 'Correct this invoice?', text: 'It is cancelled, and a corrected one is issued with a new number.', action: 'Cancel & re-issue', cancel: 'Go back', danger: true, required: true }
      : { title: 'Cancel this invoice?', text: 'No new invoice is issued in its place.', action: 'Cancel invoice', cancel: 'Go back', danger: true, required: true });
    if (!reason) return;
    await run(() => api.post(`/admin/invoices/${invoice.id}/cancel`, { reason, reissue }), { reloadInvoice: true });
    load();
  };

  const printTags = async (ids) => {
    let reason;
    const reprint = ids && garments.filter(g => ids.includes(g.id)).some(g => g.tagPrintCount > 0);
    if (reprint) {
      reason = await askText({ title: 'Print the tag again?', text: 'The reason is saved in the garment\'s history.', initial: 'Label damaged', action: 'Print' });
      if (reason === null) return;
    }
    try {
      await openPrintWindow(async () => {
        const res = await api.post(`/admin/bookings/${id}/tags/print`, { garmentIds: ids || undefined, size: labelSize || undefined, reason });
        toast.success(res.message);
        return res.data.url;
      });
      load();
    } catch (err) { toast.error(errMsg(err)); }
  };

  const collect = async () => {
    const amount = Number(pay.amount || payment.balanceDue);
    const res = await run(() => api.post(`/admin/bookings/${id}/payments`, { amount, method: pay.method, reference: pay.reference || undefined, requestId: `${id.slice(0, 8)}-${Date.now()}` }), { reloadInvoice: true });
    if (res) { setPay({ amount: '', method: 'cash', reference: '' }); load(); }
  };
  const refund = async () => {
    const note = await askText({ title: `Refund ${rupee(payment.creditDue)}?`, text: 'The amount goes to the customer\'s wallet.', label: 'Note', initial: 'Price lower after checking the garments', action: 'Refund' });
    if (note === null) return;
    const res = await run(() => api.post(`/admin/bookings/${id}/refund-credit`, { note }), { reloadInvoice: true });
    if (res) load();
  };

  const toggle = (gid) => setSelected(prev => { const n = new Set(prev); if (n.has(gid)) n.delete(gid); else n.add(gid); return n; });

  return (
    <div className="max-w-7xl">
      <Link to="/orders" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-3"><HiOutlineArrowLeft className="w-4 h-4" />Orders</Link>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Order #{booking.orderNumber} · {canBill ? <>Garments &amp; billing</> : <>Garments &amp; tags</>}</h2>
          <p className="text-sm text-gray-500">{booking.customerName || '—'} · {booking.customerPhone || ''} · {booking.location?.name || 'No store'} · {label(booking.orderSource || booking.orderType)}</p>
        </div>
        <div className="flex flex-wrap gap-2 items-center text-xs">
          <span className="px-2 py-1 rounded-full bg-gray-100 text-gray-600">{label(booking.status)}</span>
          {booking.verificationStatus && <Link to={`/receiving/${id}`} className={`px-2 py-1 rounded-full ${badgeClass(booking.verificationStatus)}`}>Receiving: {label(booking.verificationStatus)}</Link>}
          <span className={`px-2 py-1 rounded-full ${badgeClass(booking.pricingStatus || 'pending')}`}>Pricing: {booking.pricingStatus ? label(booking.pricingStatus) : 'Not started'}</span>
          <span className={`px-2 py-1 rounded-full ${badgeClass(payment.paymentState)}`}>{label(payment.paymentState)}</span>
        </div>
      </div>

      {booking.verificationStatus === 'discrepancy' && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 text-sm text-amber-900">
          The pieces received differ from the pickup. <Link to={`/receiving/${id}`} className="underline font-medium">Approve the difference</Link> before finalizing the price.
        </div>
      )}
      {board.unexpanded.length > 0 && canBill && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mb-4 flex flex-wrap items-center gap-3">
          <HiOutlineViewList className="w-5 h-5 text-blue-600" />
          <p className="text-sm text-blue-900 flex-1">Not listed individually yet: {board.unexpanded.map(u => `${named(u.name)} (${u.missing})`).join(', ')}. Split the order lines into one record per garment to tag and price each piece.</p>
          <button disabled={busy || closed} onClick={() => run(() => api.post(`/admin/bookings/${id}/garments/expand`))} className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-sm font-medium disabled:opacity-50">Split into garments</button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Garments */}
        <div className="xl:col-span-2 space-y-4">
          <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
            <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b">
              <p className="font-semibold text-gray-700 mr-auto">Garments ({garments.length}){groups.length > 0 && <span className="font-normal text-gray-400 text-sm"> · {groups.map(([n, c]) => `${n} ${c}`).join(' · ')}</span>}</p>
              {selected.size > 0 && (
                <>
                  <select onChange={(e) => { if (e.target.value) run(() => api.patch(`/admin/bookings/${id}/garments/status`, { status: e.target.value, garmentIds: [...selected] })); e.target.value = ''; }} className="border rounded-lg px-2 py-1.5 text-sm" defaultValue="">
                    <option value="">Move {selected.size} to…</option>
                    {stages.map(s => <option key={s} value={s}>{label(s)}</option>)}
                  </select>
                  <button onClick={() => printTags([...selected])} className="inline-flex items-center gap-1 px-3 py-1.5 border rounded-lg text-sm"><HiOutlineTag className="w-4 h-4" />Tags for {selected.size}</button>
                </>
              )}
            </div>
            {garments.length === 0 ? <p className="p-6 text-center text-sm text-gray-400">No garments listed yet.</p> : (
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="px-2 py-2"><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(garments.map(g => g.id)))} aria-label="Select all" /></th>
                    <th className="text-left px-2 py-2">Tag / garment</th>
                    <th className="text-left px-2 py-2">Service</th>
                    <th className="px-2 py-2 w-24">Price</th>
                    <th className="px-2 py-2 w-20">Disc.</th>
                    <th className="px-2 py-2 w-20">Extra</th>
                    <th className="text-right px-2 py-2">Total</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {garments.map(g => (
                    <GarmentRow key={g.id} g={g} services={services} stages={stages} locked={finalized || closed || !canBill} canEdit={canBill} busy={busy} selected={selected.has(g.id)} onToggle={() => toggle(g.id)}
                      onPrice={onPriceBlur} onPatch={(body) => patchGarment(g, body)}
                      onClone={(mode) => run(() => api.post(`/admin/garments/${g.id}/clone`, { mode, count: 1 }))}
                      onRemove={async () => { const reason = await askText({ title: `Remove ${g.tagNumber}?`, text: 'The garment is taken off this order.', initial: 'Entered by mistake', action: 'Remove', danger: 'delete' }); if (reason !== null) run(() => api.delete(`/admin/garments/${g.id}`, { data: { reason } })); }}
                      onStatus={(status) => run(() => api.patch(`/admin/garments/${g.id}/status`, { status })).then(() => load())}
                      onHistory={() => setHistoryOf(g.tagNumber)} />
                  ))}
                </tbody>
              </table>
            )}
            {!finalized && !closed && canBill && (
              <div className="flex flex-wrap items-end gap-2 px-4 py-3 border-t bg-gray-50">
                <label className="text-xs text-gray-500">Garment
                  <select value={add.itemId} onChange={(e) => setAdd({ ...add, itemId: e.target.value, name: '' })} className="block border rounded-lg px-2 py-1.5 text-sm min-w-[10rem]">
                    <option value="">Custom…</option>
                    {catalogue.map(c => <option key={c.id} value={c.id}>{named(c.name)}</option>)}
                  </select>
                </label>
                {!add.itemId && <label className="text-xs text-gray-500">Name<input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} placeholder="e.g. Silk saree" className="block border rounded-lg px-2 py-1.5 text-sm w-36" /></label>}
                <label className="text-xs text-gray-500">Service
                  <select value={add.serviceId} onChange={(e) => setAdd({ ...add, serviceId: e.target.value })} className="block border rounded-lg px-2 py-1.5 text-sm">
                    <option value="">Default</option>
                    {services.map(s => <option key={s.id} value={s.id}>{named(s.name)}</option>)}
                  </select>
                </label>
                <label className="text-xs text-gray-500">{byKg ? 'Price per kg' : 'Price'}<input type="number" min="0" step="0.01" value={add.price} onChange={(e) => setAdd({ ...add, price: e.target.value })} placeholder={add.itemId ? 'Default' : '0.00'} className="block border rounded-lg px-2 py-1.5 text-sm w-24" /></label>
                {byKg ? <><label className="text-xs text-gray-500">Weight (kg)<input type="number" min="0" step="0.001" value={add.kg} placeholder="2.5" onChange={(e) => setAdd({ ...add, kg: e.target.value })} className="block border rounded-lg px-2 py-1.5 text-sm w-20" /></label>
                  <label className="text-xs text-gray-500">Clothes<input inputMode="numeric" value={add.pieces} placeholder="9" onChange={(e) => setAdd({ ...add, pieces: e.target.value.replace(/\D/g, '').slice(0, 4) })} className="block border rounded-lg px-2 py-1.5 text-sm w-16" /></label></>
                  : <label className="text-xs text-gray-500">Qty<input type="number" min="1" max="50" value={add.quantity} onChange={(e) => setAdd({ ...add, quantity: e.target.value })} className="block border rounded-lg px-2 py-1.5 text-sm w-16" /></label>}
                <button disabled={busy || (byKg && !isKg(add.kg)) || (!add.itemId && (!add.name.trim() || add.price === ''))} onClick={addGarment} className="inline-flex items-center gap-1 px-3 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50"><HiOutlinePlus className="w-4 h-4" />Add individual garment</button>
              </div>
            )}
          </div>

          {/* Tags */}
          <div className="bg-white rounded-xl shadow-sm p-4 flex flex-wrap items-center gap-2">
            <HiOutlineTag className="w-5 h-5 text-gray-400" />
            <p className="font-semibold text-gray-700 mr-auto">Garment tags</p>
            <select value={labelSize} onChange={(e) => setLabelSize(e.target.value)} className="border rounded-lg px-2 py-1.5 text-sm">
              <option value="">Store default label</option>
              {LABEL_SIZES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <button disabled={!garments.length} onClick={() => printTags(null)} className="inline-flex items-center gap-1 px-3 py-2 border rounded-lg text-sm disabled:opacity-50"><HiOutlinePrinter className="w-4 h-4" />Print all tags</button>
          </div>
        </div>

        {/* Summary, invoice, payments (front desk only) */}
        {!canBill ? (
          <div className="bg-white rounded-xl shadow-sm p-4 self-start text-sm text-gray-500">
            <p className="font-semibold text-gray-700 mb-1">Bill and payments</p>
            Pricing, invoices and payments are handled at the counter. Here you can move garments through their stages and print tags.
          </div>
        ) : (
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow-sm p-4">
            <p className="font-semibold text-gray-700 mb-3">Bill</p>
            {preview ? (
              <dl className="text-sm space-y-1">
                <Row k="Garments subtotal" v={rupee(preview.subtotal + preview.itemDiscounts - preview.extras)} />
                {preview.itemDiscounts > 0 && <Row k="Item discounts" v={`− ${rupee(preview.itemDiscounts)}`} />}
                {preview.extras > 0 && <Row k="Additional charges" v={rupee(preview.extras)} />}
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-gray-500">Order discount</dt>
                  <dd><input type="number" min="0" step="0.01" disabled={finalized || closed} value={orderDiscount} onChange={(e) => setOrderDiscount(e.target.value)} className="w-24 border rounded px-2 py-0.5 text-right disabled:bg-gray-50" /></dd>
                </div>
                {preview.deliveryFee > 0 && <Row k="Pickup & delivery" v={rupee(preview.deliveryFee)} />}
                {preview.gst > 0 && <Row k="GST" v={rupee(preview.gst)} />}
                {preview.roundOff !== 0 && <Row k="Round off" v={rupee(preview.roundOff)} />}
                <Row k={finalized ? 'Total' : 'Total (preview)'} v={rupee(preview.total)} bold />
                {!finalized && Math.round(preview.total * 100) !== Math.round(booking.total * 100) && <p className="text-xs text-amber-700">Current order total {rupee(booking.total)} changes when you finalize.</p>}
              </dl>
            ) : <p className="text-sm text-gray-400">List the garments to see the bill.</p>}
            <div className="flex gap-2 mt-3">
              {!finalized ? (
                <button disabled={busy || closed || !garments.length || board.unexpanded.length > 0 || booking.verificationStatus === 'discrepancy'} onClick={finalize} className="flex-1 inline-flex justify-center items-center gap-1 px-3 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50"><HiOutlineCheckCircle className="w-4 h-4" />Finalize pricing &amp; invoice</button>
              ) : (
                <button disabled={busy || closed} onClick={reopen} className="flex-1 inline-flex justify-center items-center gap-1 px-3 py-2 border rounded-lg text-sm disabled:opacity-50"><HiOutlineLockOpen className="w-4 h-4" />Reopen pricing</button>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm p-4">
            <p className="font-semibold text-gray-700 mb-3">Invoice</p>
            {invoice ? (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono font-semibold">{invoice.invoiceNumber}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${badgeClass(invoice.status)}`}>{label(invoice.status)}{invoice.revision > 1 ? ` · rev ${invoice.revision}` : ''}</span>
                </div>
                <dl className="text-sm space-y-1 mb-3">
                  <Row k="Invoice total" v={rupee(invoice.total)} bold />
                  <Row k="Paid" v={rupee(invoice.payment.amountPaid)} />
                  {invoice.payment.balanceDue > 0 && <Row k="Balance due" v={rupee(invoice.payment.balanceDue)} warn />}
                  {invoice.payment.creditDue > 0 && <Row k="Owed to customer" v={rupee(invoice.payment.creditDue)} warn />}
                </dl>
                <div className="flex gap-2 mb-2">
                  <select value={paperSize} onChange={(e) => setPaperSize(e.target.value)} className="border rounded-lg px-2 py-1.5 text-sm flex-1">
                    <option value="">Store default paper</option>
                    {PAPER_SIZES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                  <button onClick={printInvoice} className="inline-flex items-center gap-1 px-3 py-1.5 bg-secondary text-white rounded-lg text-sm font-medium"><HiOutlinePrinter className="w-4 h-4" />{invoice.status === 'issued' ? 'View / print' : 'View'}</button>
                </div>
                {invoice.status === 'issued' && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    <button onClick={() => cancelInvoice(true)} className="px-2 py-1 border rounded-lg">Cancel &amp; re-issue</button>
                    {isAdmin && <button onClick={() => cancelInvoice(false)} className="px-2 py-1 border border-red-200 text-red-600 rounded-lg">Cancel only</button>}
                  </div>
                )}
                {invoice.revisions?.length > 1 && (
                  <div className="mt-3 border-t pt-2 text-xs text-gray-500 space-y-0.5">
                    {invoice.revisions.map(r => <p key={r.id}><span className="font-mono">{r.invoiceNumber}</span> · rev {r.revision} · {label(r.status)} · {rupee(r.total)}{r.cancelReason ? ` · ${r.cancelReason}` : ''}</p>)}
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="text-sm text-gray-500 mb-3">{board.invoiceBlocker || 'No invoice yet.'}</p>
                <button disabled={busy || !!board.invoiceBlocker} onClick={generateInvoice} className="w-full px-3 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50">Generate invoice</button>
              </>
            )}
          </div>

          <div className="bg-white rounded-xl shadow-sm p-4">
            <p className="font-semibold text-gray-700 mb-3">Payments</p>
            <dl className="text-sm space-y-1 mb-3">
              <Row k="Order total" v={rupee(payment.total)} />
              <Row k="Received" v={rupee(payment.amountPaid)} />
              <Row k="Balance due" v={rupee(payment.balanceDue)} bold warn={payment.balanceDue > 0} />
            </dl>
            {(invoice?.payments || []).length > 0 && (
              <div className="text-xs text-gray-500 space-y-0.5 mb-3 border-t pt-2">
                {invoice.payments.map(p => <p key={p.id}>{new Date(p.at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })} · {p.kind === 'refund' ? 'Refund' : label(p.method)} {rupee(p.amount)} · {label(p.source)}{p.reference ? ` · ${tServer(p.reference)}` : ''}</p>)}
              </div>
            )}
            {payment.balanceDue > 0 && booking.status !== 'cancelled' && (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input type="number" min="0" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} placeholder={String(payment.balanceDue)} className="w-28 border rounded-lg px-2 py-1.5 text-sm" />
                  <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} className="flex-1 border rounded-lg px-2 py-1.5 text-sm">
                    <option value="cash">Cash</option>{hasUpi && <option value="upi">UPI</option>}<option value="card">Card</option><option value="bank">Bank transfer</option>
                  </select>
                </div>
                {pay.method !== 'cash' && <input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Transaction reference (required)" className="w-full border rounded-lg px-2 py-1.5 text-sm" />}
                <button disabled={busy} onClick={collect} className="w-full inline-flex justify-center items-center gap-1 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-medium disabled:opacity-50"><HiOutlineCash className="w-4 h-4" />Record payment</button>
              </div>
            )}
            {payment.creditDue > 0 && (
              <div className="mt-2 text-sm">
                <p className="text-blue-700 mb-2">{rupee(payment.creditDue)} was paid more than the final total.</p>
                {isAdmin && <button disabled={busy} onClick={refund} className="w-full px-3 py-2 border border-blue-300 text-blue-700 rounded-lg text-sm">Refund to wallet</button>}
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      {historyOf && <GarmentHistory tag={historyOf} onClose={() => setHistoryOf(null)} />}
    </div>
  );
}

function Row({ k, v, bold, warn }) {
  return (
    <div className={`flex justify-between ${bold ? 'font-semibold text-gray-800' : ''}`}>
      <dt className={bold ? '' : 'text-gray-500'}>{k}</dt>
      <dd className={warn ? 'text-amber-700' : ''}>{v}</dd>
    </div>
  );
}

/** "2.5 kg × 60" of clothes billed by weight: either one sets the price. Below it, how many clothes are in it. */
function WeightBox({ g, disabled, onPatch }) {
  const usual = g.kgRate ?? g.perKgPrice ?? (Number(g.kg) > 0 ? Math.round((Number(g.price) / Number(g.kg)) * 100) / 100 : '');
  const [kg, setKg] = useState(Number(g.kg) > 0 ? String(Number(g.kg)) : '');
  const [rate, setRate] = useState(usual === '' ? '' : String(Number(usual)));
  const [pieces, setPieces] = useState(g.pieces ? String(g.pieces) : '');
  useEffect(() => { setKg(Number(g.kg) > 0 ? String(Number(g.kg)) : ''); setRate(usual === '' ? '' : String(Number(usual))); setPieces(g.pieces ? String(g.pieces) : ''); }, [g.kg, usual, g.pieces]);
  const save = () => {
    if (Number(kg) === Number(g.kg || 0) && (!kg || Number(rate) === Number(usual))) return;
    if (!isKg(kg)) { toast.error('Enter the weight in kg'); return; }
    if (!isAmount(rate)) { toast.error('Enter an amount'); return; }
    onPatch({ kg: Number(kg), kgRate: Number(rate), pieces: piecesOf(pieces) || null });
  };
  const savePieces = () => { if (Number(g.kg) > 0 && piecesOf(pieces) !== (g.pieces || 0)) onPatch({ pieces: piecesOf(pieces) || null }); };
  const box = { disabled, inputMode: 'decimal', onBlur: save, onKeyDown: (e) => { if (e.key === 'Enter') e.currentTarget.blur(); }, className: 'w-14 border rounded px-1 py-0.5 text-right disabled:bg-gray-50' };
  return (
    <span className="mt-1 flex flex-wrap items-center justify-end gap-1 text-xs text-gray-500 whitespace-nowrap">
      <input {...box} value={kg} placeholder="2.5" onChange={(e) => setKg(cleanKg(e.target.value))} aria-label={`Weight of ${g.tagNumber} in kg`} />kg ×
      <input {...box} value={rate} onChange={(e) => setRate(cleanAmount(e.target.value))} aria-label={`Price per kg of ${g.tagNumber}`} />
      <span className="flex items-center gap-1"><input {...box} inputMode="numeric" value={pieces} placeholder="9" onBlur={savePieces} onChange={(e) => setPieces(e.target.value.replace(/\D/g, '').slice(0, 4))} aria-label={`Number of clothes in ${g.tagNumber}`} />clothes</span>
    </span>
  );
}

// locked: prices, service, clone / remove can't change (finalized, closed, or no billing right); canEdit: may save the
// garment's details (colour, brand…), a front-desk write too. The stage select stays open to every store role.
function GarmentRow({ g, services, stages, locked, canEdit, busy, selected, onToggle, onPrice, onPatch, onClone, onRemove, onStatus, onHistory }) {
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState({ price: g.price, discount: g.discount, extraCharges: g.extraCharges });
  const [attrs, setAttrs] = useState({ color: g.color || '', brand: g.brand || '', size: g.size || '', fabric: g.fabric || '', remarks: g.remarks || '' });
  useEffect(() => { setVals({ price: g.price, discount: g.discount, extraCharges: g.extraCharges }); }, [g.price, g.discount, g.extraCharges]);
  const money = (field) => (
    <input type="number" min="0" step="0.01" disabled={locked || busy} value={vals[field]} onChange={(e) => setVals({ ...vals, [field]: e.target.value })}
      onBlur={(e) => onPrice(g, field, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className="w-full border rounded px-1.5 py-1 text-right disabled:bg-gray-50" aria-label={`${g.tagNumber} ${field}`} />
  );
  const details = [tServer(g.color), g.brand, g.size, g.fabric, g.condition, g.remarks].filter(Boolean).join(' · ');
  return (
    <>
      <tr className={selected ? 'bg-primary/5' : ''}>
        <td className="px-2 py-2 text-center"><input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${g.tagNumber}`} /></td>
        <td className="px-2 py-2">
          <button onClick={() => setOpen(!open)} className="text-left">
            <p className="font-medium text-gray-800">{named(g.name)}</p>
            <p className="text-xs font-mono text-gray-500">{g.tagNumber}{g.tagPrintCount > 0 ? ` · printed ${g.tagPrintCount}×` : ''}</p>
            {details && <p className="text-xs text-gray-400 truncate max-w-[14rem]">{details}</p>}
          </button>
        </td>
        <td className="px-2 py-2">
          <select disabled={locked || busy} value={g.serviceId || ''} onChange={(e) => onPatch({ serviceId: e.target.value })} className="border rounded px-1.5 py-1 text-sm disabled:bg-gray-50">
            {services.map(s => <option key={s.id} value={s.id}>{named(s.name)}</option>)}
          </select>
        </td>
        <td className="px-2 py-2">{money('price')}{(g.perKg || Number(g.kg) > 0) && <WeightBox g={g} disabled={locked || busy} onPatch={onPatch} />}</td>
        <td className="px-2 py-2">{money('discount')}</td>
        <td className="px-2 py-2">{money('extraCharges')}</td>
        <td className="px-2 py-2 text-right font-semibold">{rupee(g.lineTotal)}</td>
        <td className="px-2 py-2">
          {/* A stage this role can't set (Workshop Staff: delivered) still shows as the current one, read-only; a
              delivered garment is read-only for everyone (the server refuses any change: 409) */}
          <select value={g.status} disabled={g.status === 'delivered' || !stages.includes(g.status)} onChange={(e) => onStatus(e.target.value)} aria-label={`${g.tagNumber} stage`} className="border rounded px-1.5 py-1 text-xs disabled:bg-gray-50">
            {(stages.includes(g.status) ? stages : [...stages, g.status]).map(s => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </td>
        <td className="px-2 py-2 whitespace-nowrap">
          <button disabled={locked || busy} onClick={() => onClone('clone')} title="Clone (copy with colour, brand and remarks)" className="p-1 text-gray-500 hover:text-secondary disabled:opacity-30"><HiOutlineDuplicate className="w-4 h-4" /></button>
          <button disabled={locked || busy} onClick={() => onClone('duplicate')} title="Duplicate (same garment, service and price only)" className="p-1 text-gray-500 hover:text-secondary disabled:opacity-30"><HiOutlineDocumentDuplicate className="w-4 h-4" /></button>
          <button onClick={onHistory} title="History" className="p-1 text-gray-500 hover:text-secondary"><HiOutlineClock className="w-4 h-4" /></button>
          <button disabled={locked || busy} onClick={onRemove} title="Remove" className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-30"><HiOutlineTrash className="w-4 h-4" /></button>
        </td>
      </tr>
      {open && (
        <tr className="bg-gray-50">
          <td />
          <td colSpan={8} className="px-2 py-2">
            <div className="flex flex-wrap gap-2 items-end">
              {['color', 'brand', 'size', 'fabric'].map(k => (
                <label key={k} className="text-xs text-gray-500">{label(k)}<input value={attrs[k]} readOnly={!canEdit} onChange={(e) => setAttrs({ ...attrs, [k]: e.target.value })} className="block border rounded px-2 py-1 text-sm w-28 read-only:bg-gray-50" /></label>
              ))}
              <label className="text-xs text-gray-500 flex-1 min-w-[12rem]">Remarks<input value={attrs.remarks} readOnly={!canEdit} onChange={(e) => setAttrs({ ...attrs, remarks: e.target.value })} className="block w-full border rounded px-2 py-1 text-sm read-only:bg-gray-50" /></label>
              {canEdit && <button disabled={busy} onClick={() => onPatch(attrs)} className="px-3 py-1.5 bg-secondary text-white rounded text-sm">Save details</button>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function GarmentHistory({ tag, onClose }) {
  const [data, setData] = useState(null);
  useEffect(() => { api.get(`/admin/garments/by-tag/${encodeURIComponent(tag)}`).then(r => setData(r.data)).catch(err => { toast.error(errMsg(err)); onClose(); }); }, [tag]); // eslint-disable-line react-hooks/exhaustive-deps
  const describe = (e) => {
    if (e.type === 'status') return `${label(e.fromValue)} → ${label(e.toValue)}`;
    if (['price_change', 'discount_change', 'charges_change'].includes(e.type)) return `${label(e.type)}: ${rupee(e.fromValue)} → ${rupee(e.toValue)}`;
    if (e.type === 'tag_printed' || e.type === 'tag_reprinted') return `${label(e.type)} (#${e.toValue})`;
    return label(e.type);
  };
  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[80vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start mb-3">
          <div>
            <p className="font-mono font-semibold">{tag}</p>
            {data && <p className="text-sm text-gray-500">{named(data.garment.name)} · {named(data.garment.serviceName) || ''} · {label(data.garment.status)}</p>}
          </div>
          <button onClick={onClose} aria-label="Close"><HiOutlineX className="w-5 h-5" /></button>
        </div>
        {!data ? <p className="text-sm text-gray-400">Loading…</p> : (
          <ol className="space-y-2 text-sm">
            {data.events.map(e => (
              <li key={e.id} className="border-l-2 border-primary/40 pl-3">
                <p className="font-medium text-gray-700">{describe(e)}</p>
                <p className="text-xs text-gray-400">{new Date(e.created_at || e.createdAt).toLocaleString('en-IN')}{e.actor?.name ? ` · ${e.actor.name}` : ''}{e.note ? ` · ${tServer(e.note)}` : ''}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
