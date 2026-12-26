// The counter bill's rules as plain functions: amounts, tag numbers, what is sent to the server and what is still
// missing. No React and no imports here, so the same file can be run in Node and compared with the server's figures.
// Amounts are worked out in whole paise, the same way the server does it (laundry-backend/src/utils/money.js and
// pos.controller.js): the server's figures are the ones that count, the screen must show the same.

export const MAX_GARMENTS = 200;
export const MAX_PRICE = 100000;
export const MAX_COPIES = 50;
export const MAX_KG = 1000;

/** value: what the API stores; detail: what invoices and the ledger show when no reference is typed */
export const PAYMENT_METHODS = [
  { value: 'cod', label: 'Cash', detail: /* i18n-ignore */ 'Cash' },
  { value: 'upi', label: 'UPI', detail: /* i18n-ignore */ 'UPI' },
  { value: 'card', label: 'Card', detail: /* i18n-ignore */ 'Card' },
  { value: 'wallet', label: 'Pay later', detail: /* i18n-ignore */ 'Pay Later' },
];

// ---- Amounts ----
/** Rupees (a number or typed text) → paise; anything that isn't a number is 0 */
export const paise = (rupees) => {
  const n = Number(rupees);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
export const inRupees = (p) => Math.round(p) / 100;

/** Is this a usable amount (not blank, 0 to max rupees)? */
export const isAmount = (value, max = MAX_PRICE) => {
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') return false;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= max;
};

/** What may stay in an amount box while typing: digits and one dot, at most 2 decimals ("₹1,200.505" → "1200.50") */
export const cleanAmount = (text) => {
  const [whole, ...rest] = String(text ?? '').replace(/[^\d.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
};

// ---- Clothes billed by weight: the price of 1 kg, in whole grams and paise like the server's weight.js ----
const grams = (kg) => { const n = Number(kg); return Number.isFinite(n) ? Math.round(n * 1000) : 0; };
export const isKg = (kg) => grams(kg) >= 1 && grams(kg) <= MAX_KG * 1000;
/** What the weight costs, in paise */
export const weightP = (kg, rate) => Math.round((grams(kg) * paise(rate)) / 1000);
/** "2.5 kg" */
export const kgText = (kg) => `${grams(kg) / 1000} kg`;
/** Digits and one dot, at most 3 decimals */
export const cleanKg = (text) => {
  const [whole, ...rest] = String(text ?? '').replace(/[^\d.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 3)}` : whole;
};
export const MAX_PIECES = 1000;
/** How many clothes are in a weight, as typed: a whole number, or 0 when they weren't counted */
export const piecesOf = (text) => Math.min(MAX_PIECES, parseInt(text, 10) || 0);
/** "2.5 kg · 9 pcs" */
export const weightText = (g) => `${kgText(g.kg)}${Number(g.pieces) > 0 ? ` · ${Number(g.pieces)} pcs` : ''}`;
/** What changes on a garment when it is weighed: its price is for the whole weight */
export const weighed = (kg, kgRate, pieces) => ({ kg, kgRate, pieces: pieces || 0, price: inRupees(weightP(kg, kgRate)) });

const inr = (p, decimals) => `₹${(Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: 2 })}`;
/** Totals: always 2 decimals, "₹1,177.00" (the mark before a minus keeps it in front in Arabic) */
export const money = (p) => `${p < 0 ? '\u200E−' : ''}${inr(p, 2)}`;
/** Line prices: "₹40", "₹40.50" */
export const shortMoney = (p) => `${p < 0 ? '−' : ''}${inr(p, p % 100 === 0 ? 0 : 2)}`;

/** Same as gstOn in the server's money.js: CGST takes the odd paisa */
export const gstOn = (amountP, ratePercent, mode = 'exclusive') => {
  const rate = Number(ratePercent) || 0;
  if (rate <= 0 || amountP <= 0) return { taxable: amountP, tax: 0, cgst: 0, sgst: 0 };
  const taxable = mode === 'inclusive' ? Math.round((amountP * 100) / (100 + rate)) : amountP;
  const tax = mode === 'inclusive' ? amountP - taxable : Math.round((amountP * rate) / 100);
  const sgst = Math.floor(tax / 2);
  return { taxable, tax, cgst: tax - sgst, sgst };
};

/** A garment's amount: its price less its own discount */
export const lineP = (g) => Math.max(0, paise(g.price) - paise(g.discount));

/** The order discount in paise: an amount, or a percentage of the subtotal; never more than the subtotal */
export const discountP = (discount, subtotalP) => {
  const value = Math.max(0, Number(discount?.value) || 0);
  const p = discount?.type === 'percent' ? Math.round((subtotalP * value) / 100) : paise(value);
  return Math.min(p, subtotalP);
};

/**
 * The bill's totals in paise. config: what GET /admin/pos/config says ({ gst: { enabled, rate, type }, roundOff }).
 * Inclusive GST is inside the total; exclusive GST is added on top; then the total is rounded when the store does so.
 */
export const billTotals = (bill, config) => {
  const subtotal = bill.garments.reduce((sum, g) => sum + lineP(g), 0);
  const discount = discountP(bill.discount, subtotal);
  const net = subtotal - discount;
  const rate = config?.gst?.enabled ? Number(config.gst.rate) || 0 : 0;
  const mode = config?.gst?.type === 'inclusive' ? 'inclusive' : 'exclusive';
  const gst = gstOn(net, rate, mode);
  const exact = mode === 'exclusive' ? net + gst.tax : net;
  const total = config?.roundOff ? Math.round(exact / 100) * 100 : exact;
  return { subtotal, discount, net, rate, mode, tax: gst.tax, cgst: gst.cgst, sgst: gst.sgst, roundOff: total - exact, total };
};

/** "GST (18%)", or "GST (18%, included)" when the prices already contain it */
export const gstLabel = (totals) => `GST (${Number(totals.rate)}%${totals.mode === 'inclusive' ? ', included' : ''})`;
/** "Discount (10%)" for a percentage, "Discount" for an amount */
export const discountLabel = (discount) => (discount.type === 'percent' ? `Discount (${Math.min(100, Number(discount.value) || 0)}%)` : 'Discount');

// ---- Tag numbers ----
/**
 * Each garment's number within the order. A garment whose tag was printed keeps the number on that tag; the others
 * get the lowest numbers that were never printed, in bill order (nothing printed: 1, 2, 3…), so printing a single
 * tag doesn't move the rest. printedTags holds every number printed, also of garments taken off since: a number that
 * may still be pinned to something is never given to another garment.
 */
export const sequencesOf = (garments, printedTags = []) => {
  const printed = new Set([...printedTags, ...garments.map(g => g.printedSeq)]);
  let next = 0;
  return garments.map((g) => {
    if (g.printedSeq) return g.printedSeq;
    do next += 1; while (printed.has(next));
    return next;
  });
};

/** "#1048-01" */
export const tagText = (orderNumber, sequence) => `#${orderNumber}-${String(sequence).padStart(2, '0')}`;

// ---- What goes to the server ----
const text = (v, max) => String(v || '').trim().slice(0, max);

/** The bill as a draft keeps it (POST …/tags/print and PUT …/drafts/:id). ready: the due date shown on screen */
export const draftBill = (bill, { ready, serviceId = null } = {}) => {
  const seqs = sequencesOf(bill.garments, bill.printedTags);
  return {
    garments: bill.garments.map((g, i) => ({
      seq: seqs[i],
      itemId: g.itemId || null,
      name: text(g.name, 120),
      serviceId: g.serviceId || null,
      price: inRupees(paise(g.price)),
      discount: inRupees(paise(g.discount)),
      color: text(g.color, 60),
      size: text(g.size, 30),
      remarks: text(g.remarks, 255),
      ...(g.kg ? { kg: g.kg, kgRate: g.kgRate, ...(g.pieces ? { pieces: g.pieces } : {}) } : {}),
      ...(g.priceEdited ? { priceEdited: true } : {}), // set by hand: another service must not change it
    })),
    customer: { name: text(bill.customer.name, 120), phone: bill.customer.phone || '', userId: bill.customer.userId || null },
    note: text(bill.note, 500),
    discount: {
      type: bill.discount.type,
      value: bill.discount.type === 'percent' ? Math.min(100, Number(bill.discount.value) || 0) : inRupees(paise(bill.discount.value)),
    },
    payment: { method: bill.payment.method, detail: text(bill.payment.detail, 120), advance: inRupees(paise(bill.payment.advance)) },
    ready: { date: ready?.date || null, time: ready?.date ? ready.time || null : null },
    serviceId: serviceId || null,
  };
};

const blankZero = (v) => (Number(v) > 0 ? String(Number(v)) : '');

/**
 * A draft from the server → the bill on screen (without the garments' keys, which the reducer gives).
 */
export const billFromDraft = (draft) => {
  const b = draft?.bill || {};
  const printedTags = (draft?.printedTags || []).map(Number).filter(n => n > 0);
  const garments = (b.garments || []).map(g => ({ // in the order of the bill, which isn't always that of the numbers
    itemId: g.itemId || null,
    name: g.name,
    serviceId: g.serviceId || null,
    price: Number(g.price) || 0,
    discount: Number(g.discount) || 0,
    color: g.color || '',
    size: g.size || '',
    remarks: g.remarks || '',
    kg: Number(g.kg) || 0,
    pieces: Number(g.pieces) || 0,
    kgRate: g.kgRate === null || g.kgRate === undefined ? null : Number(g.kgRate),
    priceEdited: g.priceEdited === true,
    printedSeq: printedTags.includes(Number(g.seq)) ? Number(g.seq) : null,
  }));
  const method = PAYMENT_METHODS.some(m => m.value === b.payment?.method) ? b.payment.method : 'cod';
  return {
    garments,
    printedTags,
    customer: {
      name: b.customer?.name || '', phone: b.customer?.phone || '', userId: b.customer?.userId || null, source: b.customer?.userId ? 'app' : null,
    },
    note: b.note || '',
    discount: { type: b.discount?.type === 'percent' ? 'percent' : 'amount', value: blankZero(b.discount?.value) },
    payment: { method, detail: b.payment?.detail || '', advance: blankZero(b.payment?.advance) },
    ready: { date: b.ready?.date || null, time: b.ready?.time || null },
  };
};

/** "UPI - 4821…" / "Card" / "Pay Later": what the invoice and the payment history show */
export const paymentDetail = (payment) => {
  const method = PAYMENT_METHODS.find(m => m.value === payment.method) || PAYMENT_METHODS[0];
  const ref = ['upi', 'card'].includes(method.value) ? text(payment.detail, 100) : '';
  return ref ? `${method.detail} - ${ref}` : method.detail;
};

/** Body of POST /admin/pos/create-order (the idempotency key is added when it is sent) */
export const orderPayload = (bill, { locationId, totals, ready }) => {
  const seqs = sequencesOf(bill.garments, bill.printedTags);
  const later = bill.payment.method === 'wallet';
  const advanceP = later ? paise(bill.payment.advance) : 0;
  return {
    locationId,
    ...(bill.draft?.id ? { draftId: bill.draft.id, draftHolder: bill.draft.holder } : {}),
    customerName: text(bill.customer.name, 120),
    customerPhone: bill.customer.phone,
    customerNote: text(bill.note, 500),
    garments: bill.garments.map((g, i) => ({
      itemId: g.itemId || undefined,
      name: text(g.name, 120),
      serviceId: g.serviceId || undefined,
      price: inRupees(paise(g.price)),
      discount: paise(g.discount) > 0 ? inRupees(paise(g.discount)) : undefined,
      color: text(g.color, 60) || undefined,
      size: text(g.size, 30) || undefined,
      remarks: text(g.remarks, 255) || undefined,
      ...(g.kg ? { kg: g.kg, kgRate: g.kgRate ?? undefined, pieces: g.pieces || undefined } : {}),
      sequence: seqs[i],
    })),
    discount: inRupees(totals.discount),
    paymentMethod: bill.payment.method,
    paymentMethodDetail: paymentDetail(bill.payment),
    paymentStatus: later ? 'pending' : 'paid',
    ...(advanceP > 0 ? { amountReceived: inRupees(advanceP) } : {}),
    expectedDeliveryDate: ready?.date || null,
    dueTime: ready?.date ? ready.time || null : null,
  };
};

const notTenDigits = (phone) => (/^\d{10}$/.test(phone) ? null : 'Enter a 10-digit phone number');

/**
 * The first thing that stops this bill from being saved, or null: { field, message, key? }.
 * field: garments | customer | name | phone | service | discount | ready | advance (the page puts the cursor there).
 * phoneProblem(phone): what is wrong with it in the store's country (India's 10 digits when not given), or null.
 * ready: the due date shown; today: YYYY-MM-DD in India. A bill held since yesterday comes back with a date that passed.
 */
export const billProblem = (bill, { totals, services = [], ready = null, today = '', phoneProblem = notTenDigits }) => {
  if (!bill.garments.length) return { field: 'garments', message: 'Add at least one garment' };
  const name = bill.customer.name.trim();
  const phone = bill.customer.phone;
  if (!name && !phone) return { field: 'customer', message: 'Choose the customer, or enter a name and phone' };
  if (!name) return { field: 'name', message: 'Enter the customer\'s name' };
  if (phoneProblem(phone)) return { field: 'phone', message: phoneProblem(phone) };
  // A held bill can come back after its service was switched off
  const gone = services.length ? bill.garments.find(g => g.serviceId && !services.some(s => s.id === g.serviceId)) : null;
  if (gone) return { field: 'service', key: gone.key, message: `The service of ${gone.name} is no longer offered. Choose another one for it.` };
  if (bill.discount.type === 'percent' && Number(bill.discount.value) > 100) return { field: 'discount', message: 'The discount can be at most 100%' };
  if (ready?.date && ready.date < today) return { field: 'ready', message: 'The due date has passed. Choose a new one.' };
  if (bill.payment.method === 'wallet' && paise(bill.payment.advance) > totals.total) return { field: 'advance', message: 'The advance is more than the total' };
  return null;
};
