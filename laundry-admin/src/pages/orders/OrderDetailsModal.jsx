import { tServer, named } from '../../i18n';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { TbCheck, TbX } from 'react-icons/tb';
import api from '../../api/axios';
import { statusBadge, statusLabel, formatDateTime, boardStatus, timeLabel } from '../../utils/orderStatus';
import { formatPhone, placeOf, linePieces, dayWord, validDay, FINISHED, METHOD_LABELS } from './helpers';
import { weightText } from '../pos/billMath';
import { orderActions } from './OrderCard';
import { boardAction } from './BoardCard';
import { useDialogFocus } from '../../hooks/useDialogFocus';

// App orders whose receiving count moves them on to "In process" (a pending or scheduled order has to be confirmed or
// picked up first; store orders are counted at the counter when they're made)
const RECEIVABLE = ['confirmed', 'picked_up', 'in_process'];
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';

/** "Mon 22 Dec, 4 PM" for a YYYY-MM-DD day and an optional "HH:MM" */
const dayAndTime = (day, time) => {
  const d = validDay(day);
  if (!d) return '—';
  const t = timeLabel(time);
  return `${dayWord(d)}${t ? `, ${t}` : ''}`;
};

// ---- Price lines (worked in paise, as the server does) ----
const toPaise = (v) => Math.round((Number(v) || 0) * 100);
const paiseText = (p) => `${p < 0 ? '−' : ''}₹${(Math.abs(p) / 100).toFixed(2)}`;

/**
 * The popup's price lines, which add up to the total as the server works it out: subtotal − discount + delivery fee
 * (+ GST when it's added on top of the prices), then any round-off. GST already inside the prices (app orders, or a
 * store set to "inclusive") comes back as a note under the total instead. Lines that are 0 are left out.
 */
const priceSummary = (order) => {
  const subtotal = toPaise(order.subtotal);
  const discount = toPaise(order.discount);
  const fee = toPaise(order.deliveryFee ?? order.delivery_fee);
  const gst = toPaise(order.gstAmount ?? order.gst_amount);
  const beforeTax = subtotal - discount + fee;
  const rest = toPaise(order.total) - beforeTax;
  // GST on top when that explains the total better than GST inside the prices (what's left is the round-off)
  const gstAdded = gst > 0 && Math.abs(rest - gst) < Math.abs(rest);
  const other = rest - (gstAdded ? gst : 0);
  const rate = Number(order.gstRate ?? order.gst_rate) || 0;
  const gstLabel = rate ? `GST (${rate}%)` : 'GST';
  const lines = [
    { key: 'subtotal', label: 'Subtotal', amount: paiseText(subtotal) },
    discount > 0 && { key: 'discount', label: 'Discount', amount: paiseText(-discount) },
    fee > 0 && { key: 'fee', label: 'Delivery fee', amount: paiseText(fee) },
    gstAdded && { key: 'gst', label: gstLabel, amount: paiseText(gst) },
    // Round-off is under ₹1; anything bigger is an older order's own adjustment, still shown so the lines add up
    other !== 0 && { key: 'other', label: Math.abs(other) < 100 ? 'Round off' : 'Adjustment', amount: paiseText(other) },
  ].filter(Boolean);
  return { lines, total: paiseText(toPaise(order.total)), note: gst > 0 && !gstAdded ? `Includes ${gstLabel} ${paiseText(gst)}` : '' };
};

/** One action in the popup: a page link, an outside link (call, WhatsApp) or a step */
function ActionItem({ action, busy }) {
  const look = `flex items-center gap-2 min-w-0 px-3 py-2 rounded-lg border text-sm font-medium text-left ${FOCUS} ${action.danger
    ? 'border-red-200 text-red-600 hover:bg-red-50' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`;
  const body = <>{action.icon && <action.icon className="w-4 h-4 flex-shrink-0 opacity-70" aria-hidden="true" />}<span className="truncate">{action.menuLabel || action.label}</span></>;
  if (action.to) return <Link to={action.to} className={look}>{body}</Link>;
  if (action.href) return <a href={action.href} target={action.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className={look}>{body}</a>;
  return <button type="button" onClick={action.onClick} disabled={busy} className={`${look} disabled:opacity-50`}>{body}</button>;
}

/**
 * The order popup: what the signed-in role can do with the order (the card's main step first, then every other
 * step, link and contact; cancelling last), then details, items, totals and (owners) moving to another store.
 * role: the user's role (utils/roles); onMove / onDialog: the page's status move and dialog openers. Without them
 * the popup only shows the order.
 */
export default function OrderDetailsModal({
  order, locations, isManager, role, storeName, busy = false, paused = false, onClose, onHistory, onMoved, onMove, onPickupStart, onDialog,
}) {
  const [moveTo, setMoveTo] = useState('');
  const [moving, setMoving] = useState(false);
  // Keyboard focus moves into the popup (its actions are only here) and stays there; paused: a dialog is on top
  const focus = useDialogFocus(!paused);

  // Escape closes the popup, but not while a dialog opened from it (history) is on top
  useEffect(() => {
    if (paused) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, paused]);
  useEffect(() => { setMoveTo(''); }, [order.id]);

  // Owners can hand an online order to another store (store bills stay where they were billed); the API allows
  // only them. Older callers pass isManager only.
  const canMoveStore = role ? role === 'admin' : !isManager;
  const moveOrder = async () => {
    if (!moveTo || moving) return;
    setMoving(true);
    try {
      const res = await api.patch(`/admin/bookings/${order.id}/location`, { locationId: moveTo });
      toast.success(res.message || 'Order moved');
      // A partner from the old store is taken off the order: stop showing them
      onMoved({ ...order, locationId: res.data.locationId, driverId: res.data.driverId, driver: res.data.driverId ? order.driver : null, location: res.data.location || order.location });
      setMoveTo('');
    } catch (err) {
      toast.error(err.message || 'Failed to move order');
    } finally {
      setMoving(false);
    }
  };

  const store = storeName(order.locationId) || order.location?.name;
  const place = order.orderType === 'offline' ? '' : placeOf(order, null);
  const created = order.createdAt || order.created_at;
  const pill = boardStatus(order);
  const prices = priceSummary(order);

  // ---- What this role can do: the card's main step, then the rest (no repeats, Details left out: we're in it) ----
  let main = null;
  let others = [];
  let danger = [];
  if (onMove && onDialog) {
    const ctx = { role, storeName: store, onMove, onPickupStart, onDialog, onDetails: () => {} };
    const board = boardAction(order, ctx);
    const { primary, secondary, more } = orderActions(order, ctx);
    main = board || (primary && primary.key !== 'details' ? primary : null);
    const skip = new Set(['details', main?.key]);
    if (main?.key === 'collectCounter') skip.add('collected'); // the counter handover already marks it collected
    if (!onHistory) skip.add('history');
    const seen = new Set();
    for (const a of [primary, secondary, ...more]) {
      if (!a || a.divider || skip.has(a.key) || seen.has(a.key)) continue;
      seen.add(a.key);
      (a.danger ? danger : others).push(a);
    }
  }
  // A receiving count already made stays reachable from here (the actions only offer a new count)
  const receivingRecord = order.verificationStatus && !others.some(a => a.key === 'receive' || a.key === 'approve') && order.status !== 'cancelled';
  // Popups opened without actions keep the old billing / receiving links
  const plainLinks = !onMove && order.status !== 'cancelled';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div ref={focus.ref} role="dialog" aria-modal="true" aria-label={`Order ${order.orderNumber}`} tabIndex={-1} onKeyDown={focus.onKeyDown}
        className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto focus:outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100 sticky top-0 bg-white rounded-t-2xl z-10">
          <h3 className="font-extrabold text-lg text-secondary">Order #{order.orderNumber}</h3>
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${pill.className}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} aria-hidden="true" />{pill.label}
          </span>
          <button type="button" onClick={onClose} className={`ml-auto p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 ${FOCUS}`} aria-label="Close">
            <TbX className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          {/* Actions */}
          {(main || others.length > 0 || danger.length > 0) && (
            <section aria-label="Actions" className="space-y-2">
              {main && (
                main.to ? (
                  <Link to={main.to} state={main.state} className={`w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-dark text-white font-bold ${FOCUS}`}>
                    <TbCheck className="w-5 h-5" aria-hidden="true" />{main.label}
                  </Link>
                ) : (
                  <button type="button" onClick={main.onClick} disabled={busy}
                    className={`w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-dark text-white font-bold disabled:opacity-60 ${FOCUS}`}>
                    <TbCheck className="w-5 h-5" aria-hidden="true" />{busy ? 'Saving…' : main.label}
                  </button>
                )
              )}
              {others.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {others.map(a => <ActionItem key={a.key} action={a} busy={busy} />)}
                </div>
              )}
              {receivingRecord && (
                <Link to={`/receiving/${order.id}`} className={`block text-sm text-secondary hover:underline ${FOCUS}`}>Receiving record</Link>
              )}
              {danger.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {danger.map(a => <ActionItem key={a.key} action={a} busy={busy} />)}
                </div>
              )}
            </section>
          )}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><span className="text-slate-400 text-xs block">Invoice</span><span className="font-mono">{order.invoiceNumber || order.invoice?.invoiceNumber || '—'}</span></div>
            <div><span className="text-slate-400 text-xs block">Type</span>
              {order.orderType === 'offline' ? <span className="px-2 py-0.5 bg-orange-50 text-orange-600 rounded-full text-xs">Offline</span> : <span className="px-2 py-0.5 bg-blue-50 text-blue-600 rounded-full text-xs">Online</span>}
            </div>
            <div><span className="text-slate-400 text-xs block">Status</span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(order.status)}`}>{statusLabel(order.status)}</span>
            </div>
            <div><span className="text-slate-400 text-xs block">Order date</span><span>{created ? formatDateTime(created) : '—'}</span></div>
            {order.orderType !== 'offline' && (
              <div><span className="text-slate-400 text-xs block">Pickup</span>
                <span>{dayAndTime(order.pickupDate, order.timeSlot?.startTime)}{!order.timeSlot?.startTime && order.timeSlot?.label ? `, ${order.timeSlot.label}` : ''}</span>
              </div>
            )}
            <div><span className="text-slate-400 text-xs block">Due</span><span>{dayAndTime(order.estimatedDeliveryDate || order.estimated_delivery_date, order.dueTime || order.due_time)}</span></div>
            <div className="col-span-2"><span className="text-slate-400 text-xs block">Store</span><span className="font-medium">{store || 'Not assigned'}</span></div>
            {order.driverId && order.driver && !order.deliveredAt && (
              <div className="col-span-2"><span className="text-slate-400 text-xs block">{order.status === 'pickup_scheduled' ? 'Pickup boy' : 'Delivery partner'}</span><span>{order.driver.name}{order.driver.phone ? ` · ${formatPhone(order.driver.phone)}` : ''}</span></div>
            )}
            {order.deliveredAt && (
              <div className="col-span-2"><span className="text-slate-400 text-xs block">Delivered</span>
                <span>{formatDateTime(order.deliveredAt)}{order.receivedBy ? ` · received by ${order.receivedBy}` : ''}{order.driver ? ` · by ${order.driver.name}` : ''}</span>
              </div>
            )}
            {order.collectedAt && (
              <div className="col-span-2"><span className="text-slate-400 text-xs block">Collected</span>
                <span>{formatDateTime(order.collectedAt)}{order.collectedBy ? ` · by ${order.collectedBy}` : ''}</span>
              </div>
            )}
          </div>

          {plainLinks && (() => {
            // The receiving page only works before the clothes are cleaned (or to look at a count already made)
            const receiving = order.verificationStatus || (order.orderType !== 'offline' && RECEIVABLE.includes(order.status));
            return (
              <div className="space-y-2">
                {onHistory && <button type="button" onClick={() => onHistory(order)} className="w-full py-2 border rounded-lg text-sm text-secondary hover:bg-gray-50">View order history</button>}
                <div className={`grid gap-2 ${receiving ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <Link to={`/billing/${order.id}`} className="py-2 bg-secondary text-white rounded-lg text-sm text-center font-medium hover:bg-secondary-dark">Garments, invoice &amp; payments</Link>
                  {receiving && <Link to={`/receiving/${order.id}`} className="py-2 border rounded-lg text-sm text-center text-secondary hover:bg-gray-50">{order.verificationStatus ? 'Receiving record' : 'Receive at store'}</Link>}
                </div>
              </div>
            );
          })()}

          {canMoveStore && order.orderType !== 'offline' && !FINISHED.includes(order.status) && (
            <div className="flex items-center gap-2">
              <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="flex-1 px-3 py-2 border rounded-lg text-sm bg-white" aria-label="Move to store">
                <option value="">Move to another store…</option>
                {locations.filter(l => l.isActive && l.id !== order.locationId).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              <button type="button" onClick={moveOrder} disabled={!moveTo || moving} className="px-3 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-40">{moving ? 'Moving…' : 'Move'}</button>
            </div>
          )}

          <div className="bg-slate-50 rounded-xl p-3">
            <p className="text-xs text-slate-400 mb-1">Customer</p>
            <p className="font-semibold text-secondary">{order.customerName || (order.orderType === 'offline' ? 'Walk-in customer' : '—')}</p>
            <p className="text-sm text-slate-500">{order.customerPhone ? formatPhone(order.customerPhone) : '—'}</p>
            {place && <p className="text-xs text-slate-500 mt-1">{place}{order.address?.pincode ? ` – ${order.address.pincode}` : ''}{order.area && order.area !== order.address?.pincode ? ` · ${order.area}` : ''}</p>}
            {order.customerNote && <p className="text-xs text-slate-400 mt-1 italic">Note: {order.customerNote}</p>}
          </div>

          {order.items?.length > 0 && (
            <div>
              <p className="text-xs text-slate-400 mb-2">Items ({order.items.length})</p>
              <div className="space-y-2">
                {order.items.map((item, i) => (
                  <div key={item.id || i} className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-lg text-sm">
                    <div>
                      <span className="font-medium">{named(item.name)}</span>
                      {item.serviceName && <span className="ml-1 text-xs font-medium text-primary-dark">{named(item.serviceName)}</span>}
                      {item.garmentColor && <span className="ml-1 text-xs text-slate-400">({tServer(item.garmentColor)})</span>}
                      {item.itemNote && <p className="text-xs text-orange-500">⚠ {item.itemNote}</p>}
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-slate-500">{Number(item.kg) > 0 ? weightText(item) : `×${linePieces(item)}`}</span>
                      <span className="ml-2 font-medium">₹{item.lineTotal || item.line_total}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-slate-100 pt-3 space-y-1 text-sm">
            {prices.lines.map(l => (
              <div key={l.key} className="flex justify-between"><span className="text-slate-500">{l.label}</span><span>{l.amount}</span></div>
            ))}
            <div className="flex justify-between font-bold text-lg border-t border-slate-100 pt-2 text-secondary"><span>Total</span><span>{prices.total}</span></div>
            {prices.note && <p className="text-right text-xs text-slate-400">{prices.note}</p>}
            <div className="flex justify-between text-xs text-slate-400 pt-1">
              <span>Payment: {tServer(order.paymentMethodDetail || order.payment_method_detail || METHOD_LABELS[order.paymentMethod] || order.paymentMethod) || '—'}</span>
              <span>{order.paymentStatus === 'paid' || order.payment_status === 'paid' ? '✓ Paid' : '⏳ Pending'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
