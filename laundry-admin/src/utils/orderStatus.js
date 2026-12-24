// Order statuses as the admin panel shows them, and the moves the backend allows (it enforces them; these only
// decide which buttons and options to offer).

export const STATUS_META = {
  pending: { label: 'Pending', badge: 'bg-yellow-100 text-yellow-700' },
  confirmed: { label: 'Confirmed', badge: 'bg-blue-100 text-blue-700' },
  pickup_scheduled: { label: 'Pickup scheduled', badge: 'bg-indigo-100 text-indigo-700' },
  picked_up: { label: 'Picked up', badge: 'bg-indigo-100 text-indigo-700' },
  in_process: { label: 'In process', badge: 'bg-sky-100 text-sky-700' },
  ready: { label: 'Ready', badge: 'bg-teal-100 text-teal-700' },
  out_for_delivery: { label: 'Out for delivery', badge: 'bg-orange-100 text-orange-700' },
  delivered: { label: 'Delivered', badge: 'bg-green-100 text-green-700' },
  ready_for_pickup: { label: 'Ready for pickup', badge: 'bg-purple-100 text-purple-700' },
  collected: { label: 'Collected', badge: 'bg-slate-200 text-slate-700' },
  cancelled: { label: 'Cancelled', badge: 'bg-red-100 text-red-700' },
};

export const STATUS_ORDER = ['pending', 'confirmed', 'pickup_scheduled', 'picked_up', 'in_process', 'ready', 'out_for_delivery', 'delivered', 'ready_for_pickup', 'collected', 'cancelled'];

// Same as ORDER_STATUS_TRANSITIONS in the backend (laundry-backend/src/utils/constants.js)
export const TRANSITIONS = {
  pending: ['confirmed', 'pickup_scheduled', 'cancelled'],
  confirmed: ['pickup_scheduled', 'picked_up', 'in_process', 'cancelled'],
  pickup_scheduled: ['picked_up', 'cancelled'],
  picked_up: ['in_process', 'cancelled'],
  in_process: ['ready', 'cancelled'],
  ready: ['out_for_delivery', 'ready_for_pickup', 'cancelled'],
  out_for_delivery: ['delivered', 'ready', 'cancelled'],
  ready_for_pickup: ['collected', 'ready', 'cancelled'],
  delivered: [],
  collected: [],
  cancelled: [],
};

// Admin-only corrections of a mistaken status (ORDER_STATUS_CORRECTIONS in the backend)
export const CORRECTIONS = {
  delivered: ['out_for_delivery'],
  collected: ['ready_for_pickup'],
  ready: ['in_process'],
  ready_for_pickup: ['ready'],
  out_for_delivery: ['ready'],
};

const BACKWARD = new Set(['out_for_delivery>ready', 'ready_for_pickup>ready']);

export const statusLabel = (status) => STATUS_META[status]?.label || (status || '').replace(/_/g, ' ');
export const statusBadge = (status) => STATUS_META[status]?.badge || 'bg-gray-100 text-gray-600';

/** Cancelling and sending an order back to Ready need a reason */
export const needsReason = (from, to) => to === 'cancelled' || BACKWARD.has(`${from}>${to}`);

/**
 * Cash still due on an order: unpaid cash-on-delivery or pay-later store orders, and billed bulk pickups the
 * customer hasn't paid online yet (same rule as the backend's cashDue)
 */
export const cashDue = (booking) => {
  if (booking.paymentStatus === 'paid') return 0;
  const paid = Number(booking.amountPaid || 0);
  // An app order the store accepted before the customer's card/UPI payment went through: collected at delivery
  const acceptedUnpaidOnline = booking.orderType === 'online' && ['card', 'upi'].includes(booking.paymentMethod)
    && !['pending', 'cancelled'].includes(booking.status);
  if (!(booking.paymentMethod === 'cod' || booking.bookingType === 'bulk_pickup' || paid > 0 || acceptedUnpaidOnline)) return 0;
  return Math.max(0, Math.round((Number(booking.total) - paid) * 100) / 100);
};

export const paymentBadge = (booking) => {
  if (booking.paymentStatus === 'paid') return { text: 'Paid', className: 'bg-green-50 text-green-700' };
  if (booking.paymentStatus === 'refunded') return { text: 'Refunded', className: 'bg-gray-100 text-gray-600' };
  if (booking.bookingType === 'bulk_pickup' && !(Number(booking.total) > 0)) {
    return { text: booking.paymentMethod === 'cod' ? 'COD · billed after pickup' : 'Online · billed after pickup', className: 'bg-gray-100 text-gray-600' };
  }
  const due = cashDue(booking);
  if (due > 0) return { text: `Cash due ${rupees(due)}`, className: 'bg-amber-50 text-amber-700' };
  return { text: 'Payment pending', className: 'bg-amber-50 text-amber-700' };
};

/** ₹580 for whole rupees, ₹141.60 otherwise */
export const rupees = (amount) => {
  const n = Number(amount) || 0;
  return `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;
};

export const formatDateTime = (iso) => (iso
  ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  : '—');

export const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

// ---- Orders board (cards) ----

/**
 * Amount still to pay on an order. Newer servers send balanceDue with each order; older ones don't, so it is
 * worked out the same way (total − paid, never below 0).
 */
export const balanceDue = (booking) => {
  const sent = Number(booking.balanceDue);
  if (booking.balanceDue !== undefined && booking.balanceDue !== null && Number.isFinite(sent)) return Math.max(0, sent);
  return Math.max(0, Math.round((Number(booking.total || 0) - Number(booking.amountPaid || 0)) * 100) / 100);
};

/**
 * The card's payment pill: Paid, Part paid, Unpaid, Refunded or Not billed (a bulk pickup not priced yet).
 * Uses the server's paymentState when it sends one, else the stored payment status and amount paid.
 */
export const paymentPill = (booking) => {
  if (booking.bookingType === 'bulk_pickup' && !(Number(booking.total) > 0)) {
    return { key: 'not_billed', text: 'Not billed', className: 'bg-slate-100 text-slate-600' };
  }
  let state = booking.paymentStatus === 'paid' ? 'paid' : (booking.paymentState || (
    booking.paymentStatus === 'refunded' ? 'refunded' : Number(booking.amountPaid) > 0 ? 'partially_paid' : 'unpaid'));
  // A cancelled prepaid order refunded to the wallet still looks covered in the ledger (older servers say "paid")
  if (booking.paymentStatus === 'refunded' && (state === 'paid' || state === 'overpaid')) state = 'refunded';
  if (state === 'paid' || state === 'overpaid') return { key: 'paid', text: 'Paid', className: 'bg-green-50 text-green-700' };
  if (state === 'refunded') return { key: 'refunded', text: 'Refunded', className: 'bg-slate-100 text-slate-600' };
  if (state === 'partially_paid') return { key: 'part', text: 'Part paid', className: 'bg-amber-50 text-amber-700' };
  return { key: 'unpaid', text: 'Unpaid', className: 'bg-orange-50 text-orange-600' };
};

// What the board's status pill says for an order being cleaned (from its garments; see the server's processStage)
const PROCESS_STAGE_LABELS = { cleaning: 'Cleaning', ironing: 'Ironing', packing: 'Packing', received: 'Received', done: 'Cleaned' };

const PILL_TONES = {
  amber: 'bg-orange-50 text-orange-700',
  blue: 'bg-blue-50 text-blue-700',
  green: 'bg-green-50 text-green-700',
  violet: 'bg-violet-50 text-violet-700',
};
const DOT_TONES = { amber: 'bg-orange-500', blue: 'bg-blue-500', green: 'bg-green-500', violet: 'bg-violet-500' };

/**
 * The board card's status pill (label, pill colours, dot colour): New for app orders the store hasn't accepted
 * (pending ones too: the Unpaid pill says why), Order accepted / Pickup boy assigned / Out for pickup, Picked up, the
 * cleaning stage, Ready, Ready for pickup,
 * Out for delivery. Finished orders fall back to the usual status badge.
 */
export const boardStatus = (booking) => {
  const s = booking.status;
  const offline = booking.orderType === 'offline';
  const tone = (t, label) => ({ label, className: PILL_TONES[t], dot: DOT_TONES[t] });
  if (s === 'pending' || (s === 'confirmed' && !offline)) return tone('amber', 'New');
  if (s === 'confirmed') return tone('blue', 'Received');
  if (s === 'pickup_scheduled') {
    if (booking.pickupStartedAt) return tone('violet', 'Out for pickup');
    return booking.driverId ? tone('blue', 'Pickup boy assigned') : tone('amber', 'Order accepted');
  }
  if (s === 'picked_up') return tone('blue', 'Picked up');
  if (s === 'in_process') return tone('blue', PROCESS_STAGE_LABELS[booking.processStage] || 'In process');
  if (s === 'ready') return tone('green', 'Ready');
  if (s === 'ready_for_pickup') return tone('green', 'Ready for pickup');
  if (s === 'out_for_delivery') return tone('violet', 'Out for delivery');
  return { label: statusLabel(s), className: statusBadge(s), dot: 'bg-current opacity-60' };
};

/** "10 AM", "2:30 PM" from a 24-hour "HH:MM" (or "HH:MM:SS"); '' when it isn't a time */
export const timeLabel = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return '';
  const h = Number(m[1]);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return m[2] === '00' ? `${h12} ${ap}` : `${h12}:${m[2]} ${ap}`;
};

/** Value for a datetime-local input (local time, minutes) */
export const toLocalInput = (date = new Date()) => {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
