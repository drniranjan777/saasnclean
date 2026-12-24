// Shared pieces of the Orders page: status tabs, date ranges (India time), and how a card shows a customer.
import { formatPhone, mobileDigits, waNumber } from '../../utils/phone';
import { rupees, timeLabel } from '../../utils/orderStatus';
import { businessName } from '../../api/company';
import { can, canMove } from '../../utils/roles';

/**
 * Status tabs: each groups the backend statuses it covers (the API takes a comma-separated list).
 * New and Accepted are "stages" the server works out, because a confirmed order belongs to either:
 * - New: app orders without a pickup yet (confirmed: paid, cash, wallet or bulk pickup; pending: online payment not
 *   done, which the store follows up)
 * - Accepted: pickup scheduled or picked up, and store (POS) orders, which are accepted at the counter
 * `statuses` lists what the tab can hold (its Status filter); `stage` is what the list and counts ask for.
 */
export const TABS = [
  { key: 'all', label: 'All', statuses: [] },
  { key: 'new', label: 'New', stage: 'new', statuses: ['pending', 'confirmed'], chip: 'bg-yellow-100 text-yellow-700' },
  { key: 'accepted', label: 'Accepted', stage: 'accepted', statuses: ['confirmed', 'pickup_scheduled', 'picked_up'], chip: 'bg-blue-100 text-blue-700' },
  { key: 'in_process', label: 'In Process', statuses: ['in_process'], chip: 'bg-sky-100 text-sky-700' },
  { key: 'ready', label: 'Ready', statuses: ['ready', 'ready_for_pickup'], chip: 'bg-teal-100 text-teal-700' },
  { key: 'out_for_delivery', label: 'Out for Delivery', statuses: ['out_for_delivery'], chip: 'bg-orange-100 text-orange-700' },
  { key: 'completed', label: 'Completed', statuses: ['delivered', 'collected'], chip: 'bg-green-100 text-green-700' },
  { key: 'cancelled', label: 'Cancelled', statuses: ['cancelled'], chip: 'bg-red-100 text-red-700' },
];
export const tabOf = (key) => TABS.find(t => t.key === key) || TABS[0];
/** The tab a single status belongs to (for links such as /orders?status=ready); confirmed is in two tabs, so All */
export const tabForStatus = (status) => {
  const tabs = TABS.filter(t => t.statuses.includes(status));
  return tabs.length === 1 ? tabs[0].key : 'all';
};
/** Is this order in the New stage (same rule as the server)? */
export const isNewOrder = (b) => b.status === 'pending' || (b.status === 'confirmed' && b.orderType !== 'offline');
/** A bulk pickup whose garments haven't been priced yet (its total is 0 until billed) */
export const isUnbilled = (b) => b.bookingType === 'bulk_pickup' && !(Number(b.total) > 0);

export const PAYMENT_LABELS = { paid: 'Paid', pending: 'Payment pending', failed: 'Payment failed', refunded: 'Refunded' };
export const METHOD_LABELS = { cod: 'Cash', upi: 'UPI', card: 'Card', wallet: 'Wallet' };
export const BOOKING_LABELS = { standard: 'App & store orders', bulk_pickup: 'Bulk pickups' };

// ---- Dates (the API reads order dates in India time) ----
const IST = 'Asia/Kolkata';
const DAY_MS = 24 * 60 * 60 * 1000;
/** YYYY-MM-DD of a moment, in India */
export const istDay = (date = new Date()) => new Date(date).toLocaleDateString('en-CA', { timeZone: IST });
/** YYYY-MM-DD n days before/after a YYYY-MM-DD day */
export const addDays = (day, n) => new Date(new Date(`${day}T12:00:00+05:30`).getTime() + n * DAY_MS).toLocaleDateString('en-CA', { timeZone: IST });
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const validDay = (v) => (DAY_RE.test(v || '') && !Number.isNaN(new Date(`${v}T00:00:00+05:30`).getTime()) ? v : '');

/** The quick choices of the date filter, as a from/to range of days */
export const datePresets = () => {
  const today = istDay();
  return [
    { key: 'all', label: 'All dates', from: '', to: '' },
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'yesterday', label: 'Yesterday', from: addDays(today, -1), to: addDays(today, -1) },
    { key: '7d', label: 'Last 7 days', from: addDays(today, -6), to: today },
    { key: '30d', label: 'Last 30 days', from: addDays(today, -29), to: today },
    { key: 'month', label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
  ];
};

const shortDay = (day) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST });
/** Label of a from/to range: a preset's name, one day, or "3 Dec – 9 Dec" */
export const rangeLabel = (from, to) => {
  const preset = datePresets().find(p => p.from === from && p.to === to);
  if (preset) return preset.label;
  if (from && to && from === to) return shortDay(from);
  if (from && to) return `${shortDay(from)} – ${shortDay(to)}`;
  if (from) return `From ${shortDay(from)}`;
  return `Until ${shortDay(to)}`;
};

/** "just now", "5 mins ago", "3 hrs ago", "Yesterday", "14 Oct", "14 Oct 2025" */
export const timeAgo = (iso, now = Date.now()) => {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.floor((now - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  if (istDay(t) === istDay(now)) {
    const hrs = Math.floor(mins / 60);
    return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  }
  if (istDay(t) === addDays(istDay(now), -1)) return 'Yesterday';
  const sameYear = istDay(t).slice(0, 4) === istDay(now).slice(0, 4);
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: IST });
};

// ---- Customer ----
export { formatPhone, mobileDigits };

export const initials = (name) => {
  const words = String(name || '').trim().split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w));
  if (!words.length) return '';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
};

const AVATAR_TONES = [
  'bg-primary/10 text-primary', 'bg-secondary/10 text-secondary', 'bg-sky-100 text-sky-700',
  'bg-amber-100 text-amber-700', 'bg-purple-100 text-purple-700', 'bg-green-100 text-green-700',
];
/** The same customer always gets the same avatar colour */
export const avatarTone = (name) => {
  let h = 0;
  for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
};

/**
 * Pieces on an item line, as the store has them: counted on receiving, else counted at pickup, else ordered
 * (extra pieces found later are lines with quantity 0 and a counted number) — the same rule as the server's
 */
export const linePieces = (i) => Number(i.receivedQuantity ?? i.pickupQuantity ?? i.quantity) || 0;

/** Pieces in an order */
export const pieceCount = (booking) => (booking.items || []).reduce((n, i) => n + linePieces(i), 0);

/** "2 × Shirt, 1 × Pant, 1 × Blazer" (same item lines are added up; lines with no pieces are left out) */
export const itemsSummary = (booking) => {
  const totals = new Map();
  for (const i of booking.items || []) {
    const name = (i.name || 'Item').trim();
    totals.set(name, (totals.get(name) || 0) + linePieces(i));
  }
  return [...totals].filter(([, qty]) => qty > 0).map(([name, qty]) => `${qty} × ${name}`).join(', ');
};

// ---- Item names fitted to their count ("1 blazer", "2 dresses", "2 knitwear") ----
// Catalogue names are mostly plural already ("Blazers", "Dresses", "T-Shirts"), a few are singular ("Saree") and
// some name a pair or a mass ("Jeans", "Knitwear", "Bedding"), so adding or keeping an "s" isn't enough.

/** Words that read the same for one piece or many: pairs and mass nouns (anything ending in "wear" too) */
const SAME_FOR_ONE_AND_MANY = new Set([
  'pants', 'jeans', 'trousers', 'shorts', 'leggings', 'jeggings', 'tights', 'stockings', 'socks', 'gloves', 'pyjamas',
  'pajamas', 'chinos', 'joggers', 'trackpants', 'capris', 'overalls', 'dungarees', 'briefs', 'boxers',
  'clothes', 'clothing', 'bedding', 'linen', 'laundry', 'luggage', 'upholstery',
]);
const sameForAll = (w) => SAME_FOR_ONE_AND_MANY.has(w) || /wear$/.test(w);
/** Plurals that no rule below gets right (plural → one) */
const IRREGULAR = { scarves: 'scarf' };
/** "-ies" words whose one is "-ie", not "-y" (nighties → nighty, but hoodies → hoodie) */
const IE_WORDS = new Set(['hoodies', 'beanies', 'onesies', 'booties']);

/** One piece: blazers → blazer, dresses → dress, sarees → saree; "dress", "saree" and pair words stay */
const singular = (w) => {
  if (sameForAll(w)) return w;
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.length > 4 && /[^aeiou]ies$/.test(w) && !IE_WORDS.has(w)) return `${w.slice(0, -3)}y`; // accessories
  if (/(ss|x|ch|sh)es$/.test(w)) return w.slice(0, -2); // dresses, boxes, watches
  if (/[^s]s$/.test(w)) return w.slice(0, -1); // blazers, sarees, ties, blouses
  return w;
};

/** Several pieces: shirt → shirts, dress → dresses, saree → sarees; already plural ("blazers") and pair words stay */
const plural = (w) => {
  if (sameForAll(w)) return w;
  const irregular = Object.keys(IRREGULAR).find(p => IRREGULAR[p] === w);
  if (irregular) return irregular;
  if (/(ss|x|ch|sh)$/.test(w)) return `${w}es`;
  if (/s$/.test(w)) return w;
  if (/[^aeiou]y$/.test(w)) return `${w.slice(0, -1)}ies`;
  return `${w}s`;
};

/**
 * "1 blazer", "2 dresses", "6 T-shirts", "1 bed sheet": an item name in lower case, fitted to its count. Only the
 * last word changes ("T-shirts" → "T-shirt", "Kurta Pyjama" → "kurta pyjamas"); a note in brackets stays as it is
 * ("Shirts (premium)"), and a last word with digits ("Suit 2pc") is left alone.
 */
export const countNoun = (name, qty) => {
  const lower = String(name || '').trim().toLowerCase() || 'item';
  const [, main, note = ''] = /^(.*?)(\s*\([^)]*\))?$/.exec(lower);
  const fitted = main.replace(/(^|[\s-])([a-z]+)$/, (_, before, w) => before + (qty === 1 ? singular(w) : plural(w)));
  return `${qty} ${`${fitted}${note}`.replace(/(^|\s)t-/g, '$1T-')}`;
};

/** "3 shirts, 2 kurtas, 1 blazer" for the board card: pieces added up by item name (any case), each fitted to its count */
export const itemsSentence = (booking) => {
  const totals = new Map();
  for (const i of booking.items || []) {
    const name = (i.name || 'item').trim().toLowerCase() || 'item';
    totals.set(name, (totals.get(name) || 0) + linePieces(i));
  }
  return [...totals]
    .filter(([, qty]) => qty > 0)
    .map(([name, qty]) => countNoun(name, qty))
    .join(', ');
};

/**
 * The service line's title: one service ("Dry Cleaning"), two ("Wash & Iron + Dry Cleaning"), or "Mixed services".
 * A bulk pickup with nothing listed yet is "Bulk pickup". '' when the server didn't send services (an older
 * server): the card then shows only the items.
 */
export const serviceTitle = (booking) => {
  const services = Array.isArray(booking.services) ? booking.services.filter(Boolean) : null;
  if (services && services.length > 2) return 'Mixed services';
  if (services && services.length) return services.map(s => s.name).filter(Boolean).join(' + ');
  if (booking.bookingType === 'bulk_pickup' && !(booking.items || []).length) return 'Bulk pickup';
  return '';
};

/**
 * The six tabs of the Orders board and the statuses each holds (the list API takes a comma-separated list).
 * App orders: New = not accepted yet; Pickup = accepted, until the store receives the clothes. Store orders have no
 * pickup: they begin in In progress (older ones may still be 'confirmed' there, not started). In progress = at the
 * store, being cleaned; Ready = cleaned, waiting at the store for the rider or the customer; Out for delivery = with the rider;
 * Delivered = handed over (delivered or collected), today unless another range is chosen.
 */
export const BOARD_COLUMNS = [
  { key: 'new', title: 'New', statuses: ['pending', 'confirmed'], empty: 'No new orders' },
  { key: 'pickup', title: 'Pickup', statuses: ['pickup_scheduled', 'picked_up'], empty: 'Nothing to pick up' },
  { key: 'progress', title: 'In progress', statuses: ['in_process'], empty: 'Nothing being cleaned right now' },
  { key: 'ready', title: 'Ready', statuses: ['ready', 'ready_for_pickup'], empty: 'Nothing waiting at the store' },
  { key: 'out', title: 'Out for delivery', statuses: ['out_for_delivery'], empty: 'Nothing out for delivery' },
  { key: 'delivered', title: 'Delivered', statuses: ['delivered', 'collected'], empty: '' },
];
/** The Delivered tab's ranges, by the day of the handover (first: the one shown without a choice) */
export const DELIVERED_RANGES = [
  { key: 'today', label: 'Today', empty: 'Nothing delivered or collected today' },
  { key: 'yesterday', label: 'Yesterday', empty: 'Nothing delivered or collected yesterday' },
  { key: 'week', label: 'Last 7 days', empty: 'Nothing delivered or collected in the last 7 days' },
];
/** { from, to } (days) of a Delivered range, as of now */
export const deliveredDays = (key) => {
  const today = istDay();
  if (key === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  return { from: key === 'week' ? addDays(today, -6) : today, to: today };
};
/** The day an order was handed over ('' when that isn't known) */
export const handoverDay = (b) => (b.deliveredAt || b.collectedAt ? istDay(b.deliveredAt || b.collectedAt) : '');

/** The cleaning steps on the card of an order being cleaned (the server's processStage values), in order */
export const PROCESS_STEPS = [
  { key: 'received', label: 'Received' },
  { key: 'cleaning', label: 'Cleaning' },
  { key: 'ironing', label: 'Ironing' },
  { key: 'packing', label: 'Packing' },
];
/** The board stage an old Orders tab or status link points at ('' when none) */
export const columnForLegacy = (tab, status) => {
  const byTab = { new: 'new', accepted: 'pickup', in_process: 'progress', ready: 'ready', out_for_delivery: 'out' };
  if (byTab[tab]) return byTab[tab];
  return BOARD_COLUMNS.find(c => c.statuses.includes(status))?.key || '';
};
/** Finished statuses live on the History page */
export const FINISHED = ['delivered', 'collected', 'cancelled'];

/**
 * Which ability a status move needs (on top of the role's allowed moves, roles.js canMove): pickup steps are
 * accepting the order, cleaning steps are processing, everything after Ready is the handover.
 */
const moveCap = (from, to) => {
  if (to === 'cancelled') return 'orders.cancel';
  if (['confirmed', 'pickup_scheduled', 'picked_up'].includes(to)) return 'orders.accept';
  if (to === 'in_process' || (to === 'ready' && from === 'in_process')) return 'orders.process';
  return 'orders.handover';
};
/** May this role make this status move (what the server checks: the role's moves and the ability behind it)? */
export const canDoMove = (role, from, to) => canMove(role, from, to) && can(role, moveCap(from, to));

// ---- The card's date line (India time; DATEONLY strings are compared as text, never parsed as UTC dates) ----
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Today / Tomorrow / Yesterday / "Mon 22 Dec" (with the year when it isn't this year) */
export const dayWord = (day, today = istDay()) => {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  if (day === addDays(today, -1)) return 'Yesterday';
  const [y, m, d] = day.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[m - 1]}${String(y) === today.slice(0, 4) ? '' : ` ${y}`}`;
};
/** The time now in India as "HH:MM" (24-hour), to tell whether a time today has passed */
export const istTime = (date = new Date()) => new Date(date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: IST });

const PRE_PICKUP_STATUSES = ['pending', 'confirmed', 'pickup_scheduled'];
/**
 * The date the card shows for where an order is:
 * - app order not picked up yet: its pickup (date + slot start)
 * - picked up / being cleaned / store order not started: when it's due
 * - ready at the store (store orders, or "ready for pickup"): when it's collected
 * - ready app order / out for delivery: when it's delivered
 * Returns { kind, lead, text, overdue, missing } or null for finished orders. `lead` is the bold word ("Pickup").
 */
export const dateLine = (booking, now = Date.now()) => {
  const s = booking.status;
  const offline = booking.orderType === 'offline';
  let kind;
  if (!offline && PRE_PICKUP_STATUSES.includes(s)) kind = 'pickup';
  else if (['picked_up', 'in_process'].includes(s) || (s === 'confirmed' && offline)) kind = 'due';
  else if ((s === 'ready' && offline) || s === 'ready_for_pickup') kind = 'collection';
  else if (s === 'ready' || s === 'out_for_delivery') kind = 'delivery';
  else return null;

  const today = istDay(now);
  const pickup = kind === 'pickup';
  const day = validDay(pickup ? booking.pickupDate : (booking.estimatedDeliveryDate || booking.estimated_delivery_date));
  // A slot's start time ("10:00"); an older server sends only the slot label ("10:00 AM - 12:00 PM")
  const rawTime = pickup ? (booking.timeSlot?.startTime || '') : (booking.dueTime || booking.due_time || '');
  const time = /^\d{1,2}:\d{2}/.test(rawTime) ? rawTime.slice(0, 5).padStart(5, '0') : '';
  const timeText = time ? timeLabel(time) : (pickup ? String(booking.timeSlot?.label || '').split(/\s+-\s+/)[0].trim() : '');
  if (!day) {
    return { kind, lead: '', text: pickup ? 'No pickup date set' : 'No due date set', overdue: false, missing: true };
  }
  const word = dayWord(day, today);
  const overdue = day < today || (day === today && Boolean(time) && time < istTime(now));
  const when = `${timeText ? `, ${timeText}` : ''}`;
  if (pickup) return { kind, lead: 'Pickup', text: `${word}${when}`, overdue, missing: false };
  const lower = ['Today', 'Tomorrow', 'Yesterday'].includes(word) ? word.toLowerCase() : word;
  const prefix = { due: 'Due', collection: 'Collection', delivery: 'Delivery' }[kind];
  return { kind, lead: '', text: `${prefix} ${lower}${when}`, overdue, missing: false };
};

/** A finished order's line on its card: { lead: 'Delivered' | 'Collected', text: 'Today, 4:15 PM', by } or null */
export const handoverLine = (booking) => {
  const at = booking.deliveredAt || booking.collectedAt;
  if (!at || !['delivered', 'collected'].includes(booking.status)) return null;
  return {
    lead: booking.status === 'delivered' ? 'Delivered' : 'Collected',
    text: `${dayWord(istDay(at))}, ${timeLabel(istTime(at))}`,
    by: (booking.status === 'delivered' ? booking.receivedBy : booking.collectedBy)?.trim() || '',
  };
};

/** Whole days a cleaned order has waited at the store (0 when it is not waiting, or since when isn't known) */
export const waitingDays = (booking, now = Date.now()) => {
  if (!['ready', 'ready_for_pickup'].includes(booking.status) || !booking.readySince) return 0;
  return Math.max(0, Math.round((Date.parse(istDay(now)) - Date.parse(istDay(booking.readySince))) / DAY_MS));
};

/** Where an order is, in a few words: the pickup area (or city), or the store for store orders */
export const areaOf = (booking, storeName) => {
  if (booking.orderType === 'offline') return storeName || booking.location?.name || '';
  return booking.area || booking.address?.city || storeName || booking.location?.name || '';
};

/** A key that stays the same while one payment is retried (the server records it only once) */
export const newRequestKey = () => (window.crypto?.randomUUID
  ? window.crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

/** Where the order is: the pickup address for app orders; for store orders the store (when several are shown) */
export const placeOf = (booking, storeName) => {
  if (booking.orderType === 'offline') return storeName || '';
  const a = booking.address;
  if (!a) return storeName || '';
  return [a.addressLine, a.city].filter(Boolean).join(', ');
};

/** WhatsApp chat with the customer, with a ready-to-send message (staff press send in WhatsApp) */
export const whatsappLink = (booking, storeName) => {
  const m = mobileDigits(booking.customerPhone);
  if (!m) return '';
  const hello = booking.customerName ? `Hello ${booking.customerName.trim()}` : 'Hello';
  const where = booking.status === 'ready_for_pickup' || (booking.orderType === 'offline' && booking.status === 'ready')
    ? ` and ready for pickup${storeName ? ` at ${storeName}` : ' at our store'}`
    : booking.status === 'out_for_delivery' ? ' and out for delivery' : '';
  const msg = ['ready', 'ready_for_pickup', 'out_for_delivery'].includes(booking.status)
    ? `${hello}, your ${businessName()} order #${booking.orderNumber} is cleaned${where}.${isUnbilled(booking) ? '' : ` Order total: ${rupees(booking.total)}.`} Thank you!`
    : `${hello}, this is ${businessName()} about your order #${booking.orderNumber}.`;
  return `https://wa.me/${waNumber(m)}?text=${encodeURIComponent(msg)}`;
};
