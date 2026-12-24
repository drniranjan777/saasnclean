/**
 * Reports module (docs/ENHANCEMENT-DELIVERABLES.md §25): GET /admin/reports[/:report] for the Owner and the Branch
 * Manager, GET /superadmin/reports[/:report] (+ /superadmin/locations) for the Super Admin.
 *
 * Covers the access matrix, bad input, every report's output contract (against the real dev data and the seeded
 * data), hand-computed figures for a seeded month, the India-time day boundary and the store scope.
 *
 * Runs against the development database through the real Express app (supertest). The seeded rows live in March
 * 2021 (nothing else is dated then) in two throw-away stores, with users tagged with a RUN suffix; all of it is
 * deleted in afterAll. Platform figures and "all stores" figures have no store of their own, so they are checked as
 * the change from a reading taken before seeding. The regression tests for the review fixes (last block) seed May and
 * June 2022 in three more throw-away stores (D, E, F) when that block starts; the customer's app cancel there goes
 * through the real API, so it is dated now.
 *
 *   npx jest tests/integration/reports.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const {
  User, Location, Booking, BookingItem, Item, Wallet, WalletTransaction,
} = require('../../src/models');
const {
  Service, Invoice, Payment, GarmentEvent,
} = require('../../src/models/billing.model');
const reports = require('../../src/services/reports');

jest.setTimeout(120000);

const API = '/api/v1';
const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const MARCH = { from: '2021-03-01', to: '2021-03-31' };
const H2 = { from: '2026-07-01', to: '2026-12-31' };

const STORE_KEYS = ['sales', 'payments', 'dues', 'refunds', 'gst', 'orders', 'turnaround', 'cancellations', 'services',
  'customers', 'promos', 'partners', 'staff', 'stores'];
const PLATFORM_KEYS = ['subscriptions', 'wallet', 'otp', 'signups'];
const ALL_KEYS = [...STORE_KEYS, ...PLATFORM_KEYS];

const made = { users: [], locations: [], audit: [] };
let adminToken; let superToken; let storeA; let storeB; let storeC;
let managerA; let managerAToken; let managerBToken; let counterA; let counterToken; let workshopA; let workshopToken;
let driverA; let driverIdle; let cust1; let cust2; let item; let laundry; let dryClean;
const O = {}; // the seeded orders by name
const W1 = phone(); const W2 = phone(); const W3 = phone(); // walk-in customers (no account)
const baseline = {};

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------
const get = (token, path, query = {}, headers = {}) => {
  let r = request(app).get(API + path).query(query);
  if (token) r = r.set('Authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
  return r;
};
const owner = (key, query, locationId) => get(adminToken, `/admin/reports/${key}`, query, locationId ? { 'X-Location-Id': locationId } : {});
const superR = (key, query) => get(superToken, `/superadmin/reports/${key}`, query);

const kpis = (data) => Object.fromEntries(data.kpis.map((k) => [k.key, k.value]));
const tableOf = (data, key) => data.tables.find((t) => t.key === key);
const chartOf = (data, key) => data.charts.find((c) => c.key === key);
const istDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00+05:30`) - Date.parse(`${a}T00:00:00+05:30`)) / 86400000);

const makeUser = async (fields) => {
  const user = await User.create({ phone: phone(), isVerified: true, isProfileComplete: true, isActive: true, ...fields });
  made.users.push(user.id);
  return user;
};
const newStore = async (prefix) => {
  const store = await Location.create({
    name: `Report Store ${prefix} ${RUN}`, code: `R${prefix}${RUN}`, invoicePrefix: `R${prefix}${RUN}`,
    city: 'Hyderabad', state: 'Telangana', isActive: true, pickupEnabled: true,
  });
  made.locations.push(store.id);
  return store;
};

/** Sets timestamp columns that Sequelize fills in itself (created_at, updated_at) */
const setTimes = (table, id, fields) => sequelize.query(
  `UPDATE ${table} SET ${Object.keys(fields).map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`,
  { replacements: { ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, new Date(v)])), id } },
);

let seq = 0;
/** An order in a given state, with its lines, backdated to `createdAt` */
const order = async ({ createdAt, updatedAt, lines = [], ...fields }) => {
  seq += 1;
  const b = await Booking.create({
    orderNumber: `R${RUN}${String(seq).padStart(2, '0')}`, locationId: storeA.id, orderType: 'online', orderSource: 'app',
    paymentMethod: 'cod', paymentStatus: 'pending', status: 'confirmed', subtotal: 0, total: 0, amountPaid: 0,
    customerName: `Report Customer ${RUN}`, ...fields,
  });
  for (const l of lines) {
    await BookingItem.create({
      bookingId: b.id, itemId: item.id, name: item.name, quantity: l.qty, price: l.price, lineTotal: l.qty * l.price, serviceId: l.serviceId || null,
    });
  }
  await setTimes('bookings', b.id, { created_at: createdAt, updated_at: updatedAt || createdAt });
  return b;
};
const event = (booking, createdAt, fields) => sequelize.query(
  `INSERT INTO booking_events (id, booking_id, actor_id, type, from_status, to_status, reason, partner_id, created_at)
   VALUES (:id, :bookingId, :actorId, :type, :from, :to, :reason, :partnerId, :at)`,
  {
    replacements: {
      id: crypto.randomUUID(), bookingId: booking.id, actorId: null, from: null, to: null, reason: null, partnerId: null, ...fields, at: new Date(createdAt),
    },
  },
);
const status = (booking, createdAt, from, to, actorId, extra = {}) => event(booking, createdAt, {
  type: 'status', from, to, actorId, ...extra,
});
const payment = async (booking, createdAt, fields) => {
  const p = await Payment.create({ bookingId: booking.id, kind: 'payment', status: 'captured', ...fields });
  await setTimes('payments', p.id, { created_at: createdAt });
  return p;
};
let invSeq = 0;
const invoice = (booking, fields) => {
  invSeq += 1;
  return Invoice.create({
    bookingId: booking.id, locationId: booking.locationId, invoiceNumber: `RPT${RUN}-${String(invSeq).padStart(4, '0')}`, revision: 1,
    status: 'issued', gstRate: 18, igst: 0, roundOff: 0, subtotal: 0, discount: 0, deliveryFee: 0, ...fields,
  });
};

// ---------------------------------------------------------------------------------------------------------------
// The output contract (SPEC §2.2): every problem found is listed, so a failure says exactly what is wrong
// ---------------------------------------------------------------------------------------------------------------
const KPI_FORMATS = ['money', 'count', 'percent', 'hours', 'text'];
const CHART_KINDS = ['bar', 'stacked', 'line', 'pie'];
const CHART_FORMATS = ['money', 'count', 'percent', 'hours'];
const COL_FORMATS = ['money', 'count', 'percent', 'hours', 'text', 'date', 'datetime', 'status', 'phone'];
const NUMERIC = ['money', 'count', 'percent', 'hours'];
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const twoDp = (v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;

const contractProblems = (r) => {
  const bad = [];
  const fail = (where, msg) => bad.push(`${r.key} ${where}: ${msg}`);
  for (const k of ['key', 'title', 'group', 'description', 'usesType', 'usesGroup', 'openRange', 'platform', 'filters', 'generatedAt', 'kpis', 'charts', 'tables', 'notes']) {
    if (!(k in r)) fail('report', `missing ${k}`);
  }
  for (const k of ['from', 'to', 'group', 'type', 'locationId', 'storeName']) if (!(k in (r.filters || {}))) fail('filters', `missing ${k}`);
  for (const k of r.kpis || []) {
    const w = `kpi ${k.key}`;
    if (typeof k.key !== 'string' || typeof k.label !== 'string') fail(w, 'key/label');
    if (!KPI_FORMATS.includes(k.format)) fail(w, `format ${k.format}`);
    if (NUMERIC.includes(k.format) && !(k.value === null || isNum(k.value))) fail(w, `value ${JSON.stringify(k.value)} is not a number`);
    if (k.format === 'text' && !(k.value === null || typeof k.value === 'string')) fail(w, 'text value');
    if (k.format === 'money' && isNum(k.value) && !twoDp(k.value)) fail(w, `money not 2 dp: ${k.value}`);
    if (k.format === 'count' && isNum(k.value) && !Number.isInteger(k.value)) fail(w, `count not whole: ${k.value}`);
    if (k.tone !== undefined && !['good', 'bad', 'warn'].includes(k.tone)) fail(w, `tone ${k.tone}`);
    if (k.hint !== undefined && typeof k.hint !== 'string') fail(w, 'hint');
  }
  for (const c of r.charts || []) {
    const w = `chart ${c.key}`;
    if (!CHART_KINDS.includes(c.kind)) fail(w, `kind ${c.kind}`);
    if (!CHART_FORMATS.includes(c.format)) fail(w, `format ${c.format}`);
    if (!Array.isArray(c.series) || c.series.length < 1 || c.series.length > 8) fail(w, 'needs 1 to 8 series');
    else {
      if (c.kind === 'pie' && (c.series.length !== 1 || c.series[0].key !== 'value')) fail(w, 'pie series must be [value]');
      for (const d of c.data || []) {
        if (typeof d.label !== 'string') fail(w, `data label ${JSON.stringify(d.label)}`);
        for (const s of c.series) if (!isNum(d[s.key])) fail(w, `data ${s.key}=${JSON.stringify(d[s.key])}`);
      }
    }
    if (!Array.isArray(c.data)) fail(w, 'data is not an array');
  }
  for (const t of r.tables || []) {
    const w = `table ${t.key}`;
    if (typeof t.title !== 'string') fail(w, 'title');
    if (typeof t.truncated !== 'boolean') fail(w, 'truncated');
    if (!Number.isInteger(t.totalRows) || t.totalRows < t.rows.length) fail(w, 'totalRows');
    const keys = t.columns.map((c) => c.key);
    if (new Set(keys).size !== keys.length) fail(w, 'duplicate column keys');
    for (const c of t.columns) {
      if (!COL_FORMATS.includes(c.format)) fail(w, `column ${c.key} format ${c.format}`);
      if (typeof c.label !== 'string') fail(w, `column ${c.key} label`);
    }
    const checkRow = (row, isTotals) => {
      t.columns.forEach((c, i) => {
        if (!Object.prototype.hasOwnProperty.call(row, c.key)) { fail(w, `${isTotals ? 'totals' : 'row'} lacks ${c.key}`); return; }
        const v = row[c.key];
        if (isTotals && i === 0) { if (v !== 'Total') fail(w, `totals first column is ${JSON.stringify(v)}`); return; }
        if (v === null) return;
        if (NUMERIC.includes(c.format) && !isNum(v)) fail(w, `${c.key}=${JSON.stringify(v)} is not a number`);
        if (c.format === 'money' && isNum(v) && !twoDp(v)) fail(w, `${c.key} not 2 dp: ${v}`);
        if (c.format === 'count' && isNum(v) && !Number.isInteger(v)) fail(w, `${c.key} not whole: ${v}`);
        if (c.format === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(w, `${c.key} date ${v}`);
        if (c.format === 'datetime' && (typeof v !== 'string' || Number.isNaN(Date.parse(v)))) fail(w, `${c.key} datetime ${v}`);
        if (['text', 'status', 'phone'].includes(c.format) && typeof v !== 'string') fail(w, `${c.key}=${JSON.stringify(v)} is not text`);
      });
    };
    for (const row of t.rows) checkRow(row, false);
    if (t.totals !== null) {
      if (typeof t.totals !== 'object') fail(w, 'totals is not an object');
      else checkRow(t.totals, true);
    }
  }
  if (!Array.isArray(r.notes) || r.notes.some((n) => typeof n !== 'string' || !n)) fail('notes', 'must be non-empty strings');
  if (JSON.stringify(r).includes('NaN')) fail('report', 'NaN in the output');
  return bad;
};

// ---------------------------------------------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------------------------------------------
beforeAll(async () => {
  const admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: 'admin' });
  item = await Item.findOne({ where: { isActive: true }, order: [['name', 'ASC']] });
  if (!item) throw new Error('The dev database needs an active catalogue item');
  laundry = await Service.findOne({ where: { isDefault: true } });
  dryClean = (await Service.findOne({ where: { code: 'DRY_CLEAN' } })) || laundry;

  // Readings before seeding, for the figures that have no store (platform) or cover every store
  for (const [key, query] of [['sales', MARCH], ['orders', MARCH], ['signups', MARCH], ['wallet', MARCH]]) {
    baseline[key] = kpis(await reports.runReport(key, { query, platform: true }));
  }

  storeA = await newStore('A');
  storeB = await newStore('B');
  const superAdmin = await makeUser({ role: 'superadmin', name: `Report Super ${RUN}`, email: `rpt-super-${RUN.toLowerCase()}@test.local` });
  superToken = generateToken({ id: superAdmin.id, role: 'superadmin' });
  managerA = await makeUser({ role: 'manager', name: `Report Manager A ${RUN}`, locationId: storeA.id });
  managerAToken = generateToken({ id: managerA.id, role: 'manager' });
  const managerB = await makeUser({ role: 'manager', name: `Report Manager B ${RUN}`, locationId: storeB.id });
  managerBToken = generateToken({ id: managerB.id, role: 'manager' });
  counterA = await makeUser({ role: 'counter_staff', name: `Report Counter ${RUN}`, locationId: storeA.id });
  counterToken = generateToken({ id: counterA.id, role: 'counter_staff' });
  workshopA = await makeUser({ role: 'workshop_staff', name: `Report Workshop ${RUN}`, locationId: storeA.id });
  workshopToken = generateToken({ id: workshopA.id, role: 'workshop_staff' });
  driverA = await makeUser({ role: 'driver', name: `Report Driver ${RUN}`, locationId: storeA.id });
  driverIdle = await makeUser({ role: 'driver', name: `Report Idle Driver ${RUN}`, locationId: storeA.id });
  await makeUser({ role: 'driver', name: `Report Off Driver ${RUN}`, locationId: storeA.id, isActive: false });
  cust1 = await makeUser({ role: 'customer', name: `Report Cust One ${RUN}` });
  cust2 = await makeUser({ role: 'customer', name: `Report Cust Two ${RUN}` });
  await setTimes('users', cust1.id, { created_at: '2021-02-01T05:00:00Z' }); // signed up before March
  await setTimes('users', cust2.id, { created_at: '2021-03-14T05:00:00Z' }); // signed up in March

  const app1 = { userId: cust1.id, customerName: cust1.name, customerPhone: cust1.phone };
  const app2 = { userId: cust2.id, customerName: cust2.name, customerPhone: cust2.phone };
  const pos = { orderType: 'offline', orderSource: 'pos' };

  // O1: cust1's order on 28 Feb 23:59 India time (18:29Z): before March, so cust1 is a returning customer
  O.o1 = await order({
    ...app1, createdAt: '2021-02-28T18:29:00Z', status: 'delivered', deliveredAt: new Date('2021-03-01T06:00:00Z'), paymentMethod: 'wallet',
    paymentStatus: 'paid', subtotal: 200, total: 200, amountPaid: 200, lines: [{ qty: 2, price: 100 }],
  });
  await payment(O.o1, '2021-02-28T18:29:00Z', { amount: 200, method: 'wallet', source: 'wallet' });

  // O2: app COD order, picked up by the partner, ready in 24 h, delivered on time (due 7 Mar 17:00 IST = 11:30Z)
  O.o2 = await order({
    ...app1, createdAt: '2021-03-05T06:00:00Z', status: 'delivered', deliveredAt: new Date('2021-03-07T10:00:00Z'), driverId: driverA.id,
    paymentStatus: 'paid', subtotal: 300, discount: 30, deliveryFee: 50, total: 320, amountPaid: 320,
    estimatedDeliveryDate: '2021-03-07', dueTime: '17:00', lines: [{ qty: 3, price: 100 }],
  });
  await event(O.o2, '2021-03-05T07:00:00Z', { type: 'driver_assigned', from: 'confirmed', to: 'pickup_scheduled', actorId: counterA.id });
  await status(O.o2, '2021-03-05T08:00:00Z', 'pickup_scheduled', 'picked_up', driverA.id);
  await status(O.o2, '2021-03-05T12:00:00Z', 'picked_up', 'in_process', workshopA.id);
  await status(O.o2, '2021-03-06T08:00:00Z', 'in_process', 'ready', workshopA.id);
  await status(O.o2, '2021-03-06T10:00:00Z', 'ready', 'out_for_delivery', counterA.id);
  await status(O.o2, '2021-03-07T10:00:00Z', 'out_for_delivery', 'delivered', counterA.id, { partnerId: driverA.id });
  await payment(O.o2, '2021-03-07T06:00:00Z', { amount: 320, method: 'cash', source: 'counter', collectedBy: counterA.id });
  await invoice(O.o2, {
    source: 'app', taxMode: 'inclusive', issuedAt: new Date('2021-03-05T06:00:00Z'), subtotal: 300, discount: 30, deliveryFee: 50,
    taxableAmount: 271.19, cgst: 24.41, sgst: 24.40, taxTotal: 48.81, total: 320,
  });

  // O3: app order placed 10 Mar 18:31Z = 11 Mar 00:01 India time (the day-boundary case), paid by Razorpay,
  // ready 10 h after it was placed, still not handed over: overdue (due 12 Mar)
  O.o3 = await order({
    ...app1, createdAt: '2021-03-10T18:31:00Z', status: 'ready', paymentMethod: 'upi', paymentStatus: 'paid',
    subtotal: 150, total: 150, amountPaid: 150, estimatedDeliveryDate: '2021-03-12', lines: [{ qty: 1, price: 150 }],
  });
  await status(O.o3, '2021-03-11T00:00:00Z', 'confirmed', 'in_process', workshopA.id);
  await status(O.o3, '2021-03-11T04:31:00Z', 'in_process', 'ready', workshopA.id);
  await payment(O.o3, '2021-03-10T18:31:00Z', { amount: 150, method: 'razorpay', source: 'online' });
  await invoice(O.o3, {
    source: 'app', taxMode: 'inclusive', issuedAt: new Date('2021-03-10T18:31:00Z'), subtotal: 150,
    taxableAmount: 127.12, cgst: 11.44, sgst: 11.44, taxTotal: 22.88, total: 150,
  });

  // O4: cust2's first order (new customer), part paid in cash to the partner, a failed pickup, overdue
  O.o4 = await order({
    ...app2, createdAt: '2021-03-15T05:00:00Z', status: 'confirmed', driverId: driverA.id, subtotal: 400, total: 400, amountPaid: 150,
    estimatedDeliveryDate: '2021-03-17', lines: [{ qty: 4, price: 100 }],
  });
  await event(O.o4, '2021-03-16T04:00:00Z', { type: 'pickup_failed', from: 'confirmed', to: 'confirmed', actorId: driverA.id, reason: 'Customer not home' });
  await payment(O.o4, '2021-03-16T05:00:00Z', { amount: 150, method: 'cash', source: 'driver', collectedBy: driverA.id });
  await invoice(O.o4, {
    source: 'app', taxMode: 'inclusive', issuedAt: new Date('2021-03-15T05:00:00Z'), subtotal: 400,
    taxableAmount: 338.98, cgst: 30.51, sgst: 30.51, taxTotal: 61.02, total: 400,
  });

  // O5: POS Pay Later for walk-in W1 with a ₹100 advance, Dry Cleaning, in process, overdue
  O.o5 = await order({
    ...pos, customerPhone: W1, customerName: `Walk In One ${RUN}`, createdAt: '2021-03-20T04:30:00Z', status: 'in_process',
    paymentMethod: 'wallet', paymentMethodDetail: 'Pay Later', subtotal: 500, gstAmount: 90, gstRate: 18, cgst: 45, sgst: 45, total: 590,
    amountPaid: 100, estimatedDeliveryDate: '2021-03-22', lines: [{ qty: 5, price: 100, serviceId: dryClean.id }],
  });
  await status(O.o5, '2021-03-20T06:00:00Z', 'confirmed', 'in_process', workshopA.id);
  await payment(O.o5, '2021-03-20T04:30:00Z', { amount: 100, method: 'cash', source: 'pos', collectedBy: counterA.id });
  await invoice(O.o5, {
    source: 'pos', taxMode: 'exclusive', issuedAt: new Date('2021-03-20T04:30:00Z'), issuedBy: counterA.id, subtotal: 500,
    taxableAmount: 500, cgst: 45, sgst: 45, taxTotal: 90, total: 590, seller: { gstin: '36ABCDE1234F1Z5' },
  });

  // O6: POS order for W1 (repeat walk-in), UPI, collected 23.5 h after its due time (22 Mar 18:00 IST = 12:30Z): late.
  // Its first invoice was cancelled and re-issued.
  O.o6 = await order({
    ...pos, customerPhone: W1, customerName: `Walk In One ${RUN}`, createdAt: '2021-03-20T08:00:00Z', status: 'collected',
    collectedAt: new Date('2021-03-23T12:00:00Z'), paymentStatus: 'paid', subtotal: 200, discount: 20, gstAmount: 32.40, gstRate: 18,
    cgst: 16.20, sgst: 16.20, total: 212.40, amountPaid: 212.40, estimatedDeliveryDate: '2021-03-22', dueTime: '18:00',
    lines: [{ qty: 2, price: 100 }],
  });
  await status(O.o6, '2021-03-20T09:00:00Z', 'confirmed', 'in_process', workshopA.id);
  await status(O.o6, '2021-03-21T09:00:00Z', 'in_process', 'ready', workshopA.id);
  await status(O.o6, '2021-03-21T10:00:00Z', 'ready', 'ready_for_pickup', counterA.id);
  await status(O.o6, '2021-03-23T12:00:00Z', 'ready_for_pickup', 'collected', counterA.id);
  const garmentEvent = await GarmentEvent.create({ bookingId: O.o6.id, type: 'created', actorId: counterA.id, tagNumber: `RPT${RUN}` });
  await setTimes('garment_events', garmentEvent.id, { created_at: '2021-03-20T08:05:00Z' });
  await payment(O.o6, '2021-03-20T08:00:00Z', { amount: 212.40, method: 'upi', source: 'pos', collectedBy: counterA.id });
  const firstBill = await invoice(O.o6, {
    source: 'pos', taxMode: 'exclusive', issuedAt: new Date('2021-03-20T08:00:00Z'), issuedBy: counterA.id, status: 'cancelled',
    cancelReason: 'Price changed', cancelledAt: new Date('2021-03-21T08:00:00Z'), subtotal: 200, taxableAmount: 200, cgst: 18, sgst: 18,
    taxTotal: 36, total: 236, seller: { gstin: '36ABCDE1234F1Z5' },
  });
  await invoice(O.o6, {
    source: 'pos', taxMode: 'exclusive', issuedAt: new Date('2021-03-21T08:00:00Z'), issuedBy: counterA.id, revision: 2,
    supersedesId: firstBill.id, subtotal: 200, discount: 20, taxableAmount: 180, cgst: 16.20, sgst: 16.20, taxTotal: 32.40,
    total: 212.40, seller: { gstin: '36ABCDE1234F1Z5' },
  });

  // O7: POS order for W2, paid in cash, cancelled by the branch manager: the money is kept, the invoice stays issued
  O.o7 = await order({
    ...pos, customerPhone: W2, customerName: `Walk In Two ${RUN}`, createdAt: '2021-03-25T05:00:00Z', status: 'cancelled',
    updatedAt: '2021-03-26T05:00:00Z', paymentStatus: 'paid', subtotal: 100, gstAmount: 18, gstRate: 18, cgst: 9, sgst: 9, total: 118,
    amountPaid: 118, lines: [{ qty: 1, price: 100 }],
  });
  await status(O.o7, '2021-03-26T05:00:00Z', 'confirmed', 'cancelled', managerA.id, { reason: 'Customer changed mind' });
  await payment(O.o7, '2021-03-25T05:00:00Z', { amount: 118, method: 'cash', source: 'pos', collectedBy: counterA.id });
  await invoice(O.o7, {
    source: 'pos', taxMode: 'exclusive', issuedAt: new Date('2021-03-25T05:00:00Z'), issuedBy: counterA.id, subtotal: 100,
    taxableAmount: 100, cgst: 9, sgst: 9, taxTotal: 18, total: 118,
  });

  // O8: cust2's wallet-paid app order, cancelled in the app (no event): refunded to the wallet
  O.o8 = await order({
    ...app2, createdAt: '2021-03-28T05:00:00Z', updatedAt: '2021-03-28T06:00:00Z', status: 'cancelled', paymentMethod: 'wallet',
    paymentStatus: 'refunded', subtotal: 250, total: 250, amountPaid: 250, estimatedDeliveryDate: '2021-03-30', lines: [{ qty: 2, price: 125 }],
  });
  await payment(O.o8, '2021-03-28T05:00:00Z', { amount: 250, method: 'wallet', source: 'wallet' });
  const wallet = await Wallet.create({ userId: cust2.id, balance: 0 });
  const spent = await WalletTransaction.create({
    walletId: wallet.id, userId: cust2.id, type: 'debit', amount: 250, balanceAfter: 0, description: `Order ${O.o8.orderNumber}`,
    referenceType: 'order_payment', referenceId: O.o8.id,
  });
  await setTimes('wallet_transactions', spent.id, { created_at: '2021-03-28T05:00:00Z' });
  const refund = await WalletTransaction.create({
    walletId: wallet.id, userId: cust2.id, type: 'credit', amount: 250, balanceAfter: 250,
    description: `Refund for cancelled order #${O.o8.orderNumber}`, referenceType: 'refund', referenceId: O.o8.id,
  });
  await setTimes('wallet_transactions', refund.id, { created_at: '2021-03-28T06:00:00Z' });

  // O9: an app card checkout that was never paid (abandoned): not a sale, not an order, not a due
  O.o9 = await order({
    ...app2, createdAt: '2021-03-29T05:00:00Z', status: 'pending', paymentMethod: 'card', subtotal: 999, total: 999, lines: [{ qty: 1, price: 999 }],
  });

  // O11: app COD order delivered by the partner without payment (handed over unpaid), no due date
  O.o11 = await order({
    ...app2, createdAt: '2021-03-18T05:00:00Z', status: 'delivered', deliveredAt: new Date('2021-03-19T05:00:00Z'), driverId: driverA.id,
    subtotal: 100, total: 100, lines: [{ qty: 1, price: 100 }],
  });
  await status(O.o11, '2021-03-19T05:00:00Z', 'out_for_delivery', 'delivered', counterA.id, { partnerId: driverA.id });

  // O10: store B's only order: a POS card bill by its manager
  O.o10 = await order({
    ...pos, locationId: storeB.id, customerPhone: W3, customerName: `Walk In Three ${RUN}`, createdAt: '2021-03-12T05:00:00Z',
    paymentMethod: 'card', paymentStatus: 'paid', subtotal: 1000, gstAmount: 180, gstRate: 18, cgst: 90, sgst: 90, total: 1180,
    amountPaid: 1180, lines: [{ qty: 10, price: 100 }],
  });
  await payment(O.o10, '2021-03-12T05:00:00Z', { amount: 1180, method: 'card', source: 'pos', collectedBy: managerB.id });
  await invoice(O.o10, {
    source: 'pos', taxMode: 'exclusive', issuedAt: new Date('2021-03-12T05:00:00Z'), issuedBy: managerB.id, subtotal: 1000,
    taxableAmount: 1000, cgst: 90, sgst: 90, taxTotal: 180, total: 1180,
  });

  // Store C: the two ledger refunds. O12 was paid ₹300 by Razorpay, re-priced to ₹200 and ₹100 refunded by Razorpay.
  // O13 was paid ₹250 cash for a ₹200 order and the ₹50 overpayment refunded to the wallet, which writes a wallet
  // refund AND a ledger wallet refund (the Refunds report must count it once).
  storeC = await newStore('C');
  O.o12 = await order({
    ...app1, locationId: storeC.id, createdAt: '2021-03-08T05:00:00Z', status: 'delivered', deliveredAt: new Date('2021-03-09T04:00:00Z'),
    paymentMethod: 'upi', paymentStatus: 'paid', subtotal: 200, total: 200, amountPaid: 200, lines: [{ qty: 2, price: 100 }],
  });
  await payment(O.o12, '2021-03-08T05:00:00Z', { amount: 300, method: 'razorpay', source: 'online' });
  await payment(O.o12, '2021-03-09T05:00:00Z', { kind: 'refund', amount: 100, method: 'razorpay', source: 'webhook' });
  O.o13 = await order({
    ...app1, locationId: storeC.id, createdAt: '2021-03-08T06:00:00Z', status: 'delivered', deliveredAt: new Date('2021-03-09T04:00:00Z'),
    paymentStatus: 'paid', subtotal: 200, total: 200, amountPaid: 200, lines: [{ qty: 2, price: 100 }],
  });
  await payment(O.o13, '2021-03-08T06:00:00Z', { amount: 250, method: 'cash', source: 'counter' });
  await payment(O.o13, '2021-03-09T06:00:00Z', { kind: 'refund', amount: 50, method: 'wallet', source: 'counter' });
  const wallet1 = await Wallet.create({ userId: cust1.id, balance: 0 });
  const overpaid = await WalletTransaction.create({
    walletId: wallet1.id, userId: cust1.id, type: 'credit', amount: 50, balanceAfter: 50,
    description: `Refund of overpayment for order #${O.o13.orderNumber}`, referenceType: 'refund', referenceId: O.o13.id,
  });
  await setTimes('wallet_transactions', overpaid.id, { created_at: '2021-03-09T06:00:00Z' });
});

afterAll(async () => {
  const q = (sql, replacements) => sequelize.query(sql, { replacements });
  const { users, locations } = made;
  if (users.length || locations.length) {
    const bookingIds = (await sequelize.query(
      'SELECT id FROM bookings WHERE location_id IN (:locations) OR user_id IN (:users)',
      { replacements: { locations: locations.length ? locations : [null], users: users.length ? users : [null] }, type: sequelize.QueryTypes.SELECT },
    )).map((r) => r.id);
    const ids = bookingIds.length ? bookingIds : [null];
    const people = users.length ? users : [null];
    await q('DELETE FROM payments WHERE booking_id IN (:ids) OR collected_by IN (:people)', { ids, people });
    await q('UPDATE invoices SET supersedes_id = NULL WHERE booking_id IN (:ids)', { ids });
    await q('DELETE FROM invoices WHERE booking_id IN (:ids)', { ids });
    await q('DELETE FROM garment_events WHERE booking_id IN (:ids)', { ids });
    await q('DELETE FROM booking_events WHERE booking_id IN (:ids) OR actor_id IN (:people) OR partner_id IN (:people)', { ids, people });
    await q('DELETE FROM booking_items WHERE booking_id IN (:ids)', { ids });
    await q('DELETE FROM bookings WHERE id IN (:ids)', { ids });
    await q('DELETE FROM wallet_transactions WHERE user_id IN (:people)', { people });
    await q('DELETE FROM wallets WHERE user_id IN (:people)', { people });
    await q('DELETE FROM users WHERE id IN (:people)', { people });
    if (locations.length) await q('DELETE FROM locations WHERE id IN (:locations)', { locations });
  }
  if (made.audit.length) await q('DELETE FROM auth_audit_logs WHERE id IN (:ids)', { ids: made.audit });
  await sequelize.close();
});

// ---------------------------------------------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------------------------------------------
describe('Who can open the reports', () => {
  test('the Owner gets the 14 store reports in 4 groups', async () => {
    const res = await get(adminToken, '/admin/reports');
    expect(res.status).toBe(200);
    expect(res.body.data.reports.map((r) => r.key)).toEqual(STORE_KEYS);
    expect(res.body.data.groups.map((g) => g.key)).toEqual(['sales', 'orders', 'catalogue', 'people']);
    expect((await owner('sales', MARCH)).status).toBe(200);
  });

  test('the Super Admin gets all 18 reports, platform ones last, and a store list', async () => {
    const res = await get(superToken, '/superadmin/reports');
    expect(res.status).toBe(200);
    expect(res.body.data.reports.map((r) => r.key)).toEqual(ALL_KEYS);
    expect(res.body.data.reports.filter((r) => r.platform).map((r) => r.key)).toEqual(PLATFORM_KEYS);
    expect(res.body.data.groups.map((g) => g.key)).toEqual(['sales', 'orders', 'catalogue', 'people', 'platform']);
    const stores = await get(superToken, '/superadmin/locations');
    expect(stores.status).toBe(200);
    expect(stores.body.data.locations.map((l) => l.id)).toEqual(expect.arrayContaining([storeA.id, storeB.id]));
  });

  test('a Branch Manager gets 200 but only ever their own store, whatever store the request names', async () => {
    const own = await get(managerAToken, '/admin/reports/sales', MARCH);
    expect(own.status).toBe(200);
    expect(own.body.data.filters).toMatchObject({ locationId: storeA.id, storeName: storeA.name });
    expect(kpis(own.body.data).orders).toBe(6);

    const other = await get(managerBToken, '/admin/reports/sales', { ...MARCH, locationId: storeA.id }, { 'X-Location-Id': storeA.id });
    expect(other.status).toBe(200);
    expect(other.body.data.filters.locationId).not.toBe(storeA.id);
    expect(other.body.data.filters.storeName).toBe(storeB.name);
    expect(kpis(other.body.data)).toMatchObject({ orders: 1, netSales: 1180 });
    expect((await get(managerBToken, '/admin/reports')).status).toBe(200);
  });

  test.each([
    ['Counter Staff', () => counterToken],
    ['Workshop Staff', () => workshopToken],
    ['the Super Admin', () => superToken],
  ])('%s gets 403 on the store reports', async (_, token) => {
    for (const res of await Promise.all([
      get(token(), '/admin/reports'), get(token(), '/admin/reports/sales', MARCH), get(token(), '/admin/reports/dues'),
    ])) expect(res.status).toBe(403);
  });

  test.each([
    ['the store Owner', () => adminToken],
    ['a Branch Manager', () => managerAToken],
    ['Counter Staff', () => counterToken],
  ])('%s gets 403 on the Super Admin reports', async (_, token) => {
    for (const res of await Promise.all([
      get(token(), '/superadmin/reports'), get(token(), '/superadmin/reports/sales', MARCH),
      get(token(), '/superadmin/reports/signups', MARCH), get(token(), '/superadmin/locations'),
    ])) expect(res.status).toBe(403);
  });

  test('no token: 401 on both panels', async () => {
    for (const res of await Promise.all([
      get(null, '/admin/reports'), get(null, '/admin/reports/sales', MARCH), get(null, '/superadmin/reports'),
      get(null, '/superadmin/reports/sales', MARCH), get(null, '/superadmin/locations'),
    ])) expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Bad input
// ---------------------------------------------------------------------------------------------------------------
describe('Bad input', () => {
  test('platform reports and unknown reports are 404 on the store panel; unknown is 404 for the Super Admin', async () => {
    for (const key of PLATFORM_KEYS) expect((await owner(key, MARCH)).status).toBe(404);
    expect((await get(managerAToken, '/admin/reports/wallet', MARCH)).status).toBe(404);
    expect((await owner('nope', MARCH)).status).toBe(404);
    expect((await superR('nope', MARCH)).status).toBe(404);
  });

  test.each([
    ['no dates', {}],
    ['only a start date', { from: '2021-03-01' }],
    ['a day that does not exist', { from: '2021-02-30', to: '2021-03-31' }],
    ['a date in the wrong form', { from: '01-03-2021', to: '2021-03-31' }],
    ['a start after the end', { from: '2021-03-31', to: '2021-03-01' }],
    ['more than 3 years', { from: '2018-01-01', to: '2021-03-31' }],
    ['a far-future year (would crash the query)', { from: '9999-12-01', to: '9999-12-31' }],
    ['a year after 2099', { from: '2100-01-01', to: '2100-01-31' }],
    ['a year before 2000', { from: '1999-12-01', to: '1999-12-31' }],
    ['an unknown group', { ...MARCH, group: 'week' }],
    ['an unknown type', { ...MARCH, type: 'walkin' }],
  ])('%s: 422', async (_, query) => {
    const res = await owner('sales', query);
    expect(res.status).toBe(422);
    expect(typeof res.body.message).toBe('string');
    expect((await superR('orders', query)).status).toBe(422);
  });

  test('exactly 3 years is allowed; dues may leave the dates out (all dates)', async () => {
    expect((await owner('sales', { from: '2018-04-01', to: '2021-03-31' })).status).toBe(200);
    const dues = await owner('dues', {}, storeA.id);
    expect(dues.status).toBe(200);
    expect(dues.body.data.filters).toMatchObject({ from: null, to: null, locationId: storeA.id });
  });

  test('the Super Admin\'s store must be a real store id (422, never 403)', async () => {
    expect((await superR('sales', { ...MARCH, locationId: 'not-a-store' })).status).toBe(422);
    expect((await superR('sales', { ...MARCH, locationId: crypto.randomUUID() })).status).toBe(422);
    const all = await superR('sales', { ...MARCH, locationId: 'all' });
    expect(all.status).toBe(200);
    expect(all.body.data.filters).toMatchObject({ locationId: null, storeName: 'All stores' });
  });

  test('an Owner\'s store id that matches no store shows nothing and is not labelled "All stores"', async () => {
    const res = await owner('sales', MARCH, crypto.randomUUID());
    expect(res.status).toBe(200);
    expect(res.body.data.filters.storeName).toBe('Unknown store');
    expect(kpis(res.body.data).orders).toBe(0);
  });

  test('platform reports ignore a store: they always cover the whole platform', async () => {
    const res = await superR('signups', { ...MARCH, locationId: storeA.id });
    expect(res.status).toBe(200);
    expect(res.body.data.filters).toMatchObject({ locationId: null, storeName: 'All stores', type: null });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Every report runs and keeps the contract
// ---------------------------------------------------------------------------------------------------------------
describe('Every report keeps the output contract', () => {
  test.each(ALL_KEYS)('%s for the Super Admin: real data (all stores, Jul-Dec 2026) and the seeded month (store A)', async (key) => {
    const real = await superR(key, H2);
    expect(real.status).toBe(200);
    expect(contractProblems(real.body.data)).toEqual([]);
    expect(real.body.data.key).toBe(key);
    expect(real.body.data.filters).toMatchObject({ from: H2.from, to: H2.to, group: 'month' });

    const seeded = await superR(key, { ...MARCH, locationId: storeA.id, group: 'day' });
    expect(seeded.status).toBe(200);
    expect(contractProblems(seeded.body.data)).toEqual([]);
    expect(seeded.body.data.filters.group).toBe('day');
    if (!PLATFORM_KEYS.includes(key)) expect(seeded.body.data.filters).toMatchObject({ locationId: storeA.id, storeName: storeA.name });
  });

  test.each(STORE_KEYS)('%s for the Owner: all stores by month, and store A by day for app orders only', async (key) => {
    const all = await owner(key, { ...H2, group: 'month' });
    expect(all.status).toBe(200);
    expect(contractProblems(all.body.data)).toEqual([]);
    expect(all.body.data.filters).toMatchObject({ locationId: null, storeName: 'All stores' });

    const one = await owner(key, { ...MARCH, group: 'day', type: 'online' }, storeA.id);
    expect(one.status).toBe(200);
    expect(contractProblems(one.body.data)).toEqual([]);
    expect(one.body.data.filters.type).toBe(one.body.data.usesType ? 'online' : null);
  });

  test('an empty month gives zeros (and no NaN) in every report', async () => {
    for (const key of ALL_KEYS) {
      const query = { from: '2021-01-01', to: '2021-01-31', ...(PLATFORM_KEYS.includes(key) ? {} : { locationId: storeA.id }) };
      const res = await superR(key, query);
      expect(res.status).toBe(200);
      expect(contractProblems(res.body.data)).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Seeded figures (store A, March 2021), worked out by hand from the rows in beforeAll
// ---------------------------------------------------------------------------------------------------------------
describe('Seeded figures for store A in March 2021', () => {
  const A = (key, query = {}) => owner(key, { ...MARCH, ...query }, storeA.id);

  test('sales: placed orders, not cancelled and not abandoned (O2, O3, O4, O5, O6, O11)', async () => {
    const { data } = (await A('sales', { group: 'month' })).body;
    expect(kpis(data)).toEqual({
      orders: 6, gross: 1650, discount: 50, itemDiscounts: 0, deliveryFees: 50, gstAdded: 122.4, netSales: 1772.4, avgOrder: 295.4, collected: 932.4, due: 840,
    });
    expect(tableOf(data, 'byChannel').rows).toEqual([
      { channel: 'App order', orders: 4, netSales: 970, collected: 620, due: 350 },
      { channel: 'Counter (POS)', orders: 2, netSales: 802.4, collected: 312.4, due: 490 },
    ]);
    const byPeriod = tableOf(data, 'byPeriod');
    expect(byPeriod.rows).toHaveLength(1);
    expect(byPeriod.rows[0]).toMatchObject({ bucket: '2021-03', orders: 6, netSales: 1772.4 });
    expect(byPeriod.totals).toMatchObject({ label: 'Total', orders: 6, netSales: 1772.4, due: 840 });
    expect(chartOf(data, 'netByPeriod').data[0]).toMatchObject({ online: 970, offline: 802.4 });

    const online = (await A('sales', { type: 'online' })).body.data;
    expect(kpis(online)).toMatchObject({ orders: 4, netSales: 970 });
    expect(chartOf(online, 'netByPeriod').series.map((s) => s.key)).toEqual(['online']);
  });

  test('payments: by the day the money came in, by mode and by who took it', async () => {
    const { data } = (await A('payments')).body;
    expect(kpis(data)).toEqual({
      received: 1300.4, refunded: 0, net: 1300.4, payments: 7, cash: 688, wallet: 250,
    });
    expect(tableOf(data, 'byMode').rows).toEqual([
      { mode: 'Cash', payments: 4, received: 688, refunded: 0, net: 688, share: 52.9 },
      { mode: 'UPI', payments: 1, received: 212.4, refunded: 0, net: 212.4, share: 16.3 },
      { mode: 'Online (Razorpay)', payments: 1, received: 150, refunded: 0, net: 150, share: 11.5 },
      { mode: 'Customer wallet', payments: 1, received: 250, refunded: 0, net: 250, share: 19.2 },
    ]);
    expect(tableOf(data, 'byCollector').rows).toEqual([
      { who: `${counterA.name} (Counter Staff)`, payments: 4, amount: 750.4 },
      { who: 'Online / app', payments: 2, amount: 400 },
      { who: `${driverA.name} (Delivery partner)`, payments: 1, amount: 150 },
    ]);
    expect(chartOf(data, 'byMode').data).toEqual([
      { label: 'Cash', value: 688 }, { label: 'UPI', value: 212.4 }, { label: 'Online (Razorpay)', value: 150 }, { label: 'Customer wallet', value: 250 },
    ]);
    // O1's wallet payment at 28 Feb 23:59 India time is not in March
    expect(kpis((await A('payments', { type: 'offline' })).body.data)).toMatchObject({ received: 430.4, cash: 218, payments: 3 });
  });

  test('dues: category by first match, oldest first', async () => {
    const { data, ...rest } = (await A('dues')).body;
    expect(rest.success).toBe(true);
    expect(kpis(data)).toEqual({
      totalDue: 840, orders: 3, handedOver: 100, payLater: 490, over30: 840,
    });
    expect(tableOf(data, 'byCategory').rows).toEqual([
      { category: 'Handed over unpaid', orders: 1, due: 100 },
      { category: 'Pay Later (POS)', orders: 1, due: 490 },
      { category: 'Part paid', orders: 1, due: 250 },
      { category: 'To collect', orders: 0, due: 0 },
    ]);
    const today = istDay(data.generatedAt);
    expect(tableOf(data, 'orders').rows.map((r) => [r.orderNumber, r.placed, r.category, r.due, r.ageDays])).toEqual([
      [O.o4.orderNumber, '2021-03-15', 'Part paid', 250, daysBetween('2021-03-15', today)],
      [O.o11.orderNumber, '2021-03-18', 'Handed over unpaid', 100, daysBetween('2021-03-18', today)],
      [O.o5.orderNumber, '2021-03-20', 'Pay Later (POS)', 490, daysBetween('2021-03-20', today)],
    ]);
    expect(chartOf(data, 'ageing').data.find((d) => d.label === 'Over 60 days').due).toBe(840);
    expect(kpis((await A('dues', { type: 'offline' })).body.data).totalDue).toBe(490);
    // All dates for store A: O1 is fully paid, so the same three orders
    expect(kpis((await owner('dues', {}, storeA.id)).body.data).totalDue).toBe(840);
  });

  test('refunds: the wallet refund of the app cancellation, and the money kept on the POS cancellation', async () => {
    const { data } = (await A('refunds')).body;
    expect(kpis(data)).toEqual({
      toWallet: 250, toGateway: 0, refunds: 1, kept: 118,
    });
    expect(tableOf(data, 'refunds').rows).toEqual([expect.objectContaining({
      at: '2021-03-28T06:00:00.000Z', orderNumber: O.o8.orderNumber, refundedTo: 'Customer wallet', amount: 250,
    })]);
    expect(tableOf(data, 'kept').rows).toEqual([expect.objectContaining({
      orderNumber: O.o7.orderNumber, cancelledAt: '2021-03-26T05:00:00.000Z', channel: 'Counter (POS)', paid: 118,
    })]);
  });

  test('gst: issued invoices of orders that were not cancelled, grouped by GSTIN and tax mode', async () => {
    const { data } = (await A('gst', { group: 'month' })).body;
    expect(kpis(data)).toEqual({
      invoices: 5, taxable: 1417.29, cgst: 127.56, sgst: 127.55, igst: 0, tax: 255.11, invoiceValue: 1672.4,
    });
    expect(tableOf(data, 'summary').rows).toEqual([
      {
        period: 'Mar 2021', store: storeA.name, gstin: 'Not set', taxMode: 'Price includes GST', rate: 18, invoices: 3,
        taxable: 737.29, cgst: 66.36, sgst: 66.35, igst: 0, tax: 132.71, roundOff: 0, invoiceValue: 870,
      },
      {
        period: 'Mar 2021', store: storeA.name, gstin: '36ABCDE1234F1Z5', taxMode: 'GST added on top', rate: 18, invoices: 2,
        taxable: 680, cgst: 61.2, sgst: 61.2, igst: 0, tax: 122.4, roundOff: 0, invoiceValue: 802.4,
      },
    ]);
    expect(tableOf(data, 'register').rows).toHaveLength(5);
    expect(tableOf(data, 'excluded').rows.map((r) => [r.orderNumber, r.reason, r.total])).toEqual([
      [O.o6.orderNumber, 'Invoice cancelled: Price changed', 236],
      [O.o7.orderNumber, 'Order cancelled but invoice still issued', 118],
    ]);
    expect(data.notes.some((n) => n.startsWith('3 invoices') && n.includes('no GSTIN'))).toBe(true);
  });

  test('orders: every placed order except the abandoned checkout, cancelled ones included', async () => {
    const { data } = (await A('orders')).body;
    expect(kpis(data)).toEqual({
      orders: 8, online: 5, offline: 3, completed: 3, open: 3, cancelled: 2, cancelRate: 25,
    });
    expect(tableOf(data, 'byStatus').rows).toEqual([
      { status: 'confirmed', online: 1, offline: 0, total: 1 },
      { status: 'in_process', online: 0, offline: 1, total: 1 },
      { status: 'ready', online: 1, offline: 0, total: 1 },
      { status: 'delivered', online: 2, offline: 0, total: 2 },
      { status: 'collected', online: 0, offline: 1, total: 1 },
      { status: 'cancelled', online: 1, offline: 1, total: 2 },
    ]);
    expect(data.notes.some((n) => n.startsWith('1 unpaid online checkout'))).toBe(true);
  });

  test('turnaround: on time against the due date and time, medians from the step history', async () => {
    const { data } = (await A('turnaround', { group: 'month' })).body;
    expect(kpis(data)).toEqual({
      onTimePct: 50, onTime: 1, late: 1, overdueOpen: 3, medianReady: 24, medianHandover: 52,
    });
    const hint = (k) => data.kpis.find((x) => x.key === k).hint;
    expect(hint('medianReady')).toBe('3 of 8 orders have a ready time');
    expect(hint('medianHandover')).toBe('3 of 8 orders handed over');
    expect(chartOf(data, 'punctuality').data).toEqual([
      { label: 'On time', value: 1 }, { label: 'Late', value: 1 }, { label: 'Overdue (open)', value: 3 },
      { label: 'No due date', value: 2 }, { label: 'Cancelled', value: 1 },
    ]);
    const late = tableOf(data, 'late').rows;
    expect(late.map((r) => r.orderNumber)).toEqual([O.o3.orderNumber, O.o4.orderNumber, O.o5.orderNumber, O.o6.orderNumber]);
    expect(late[3]).toMatchObject({
      due: '2021-03-22T12:30:00.000Z', handedOver: '2021-03-23T12:00:00.000Z', hoursLate: 23.5, status: 'collected',
    });
    expect(late[0]).toMatchObject({ due: '2021-03-12T18:29:00.000Z', handedOver: null }); // no due time = 11:59 PM India time
    expect(tableOf(data, 'byStore').rows).toEqual([{
      store: storeA.name, orders: 8, onTime: 1, late: 1, overdueOpen: 3, onTimePct: 50, medianReady: 24, medianHandover: 52,
    }]);
  });

  test('cancellations: by staff with a reason, by the customer in the app, and what happened to the money', async () => {
    const { data } = (await A('cancellations')).body;
    expect(kpis(data)).toEqual({
      cancelled: 2, value: 368, byCustomer: 1, byStaff: 1, refunded: 250, kept: 118,
    });
    expect(tableOf(data, 'list').rows).toEqual([
      {
        orderNumber: O.o8.orderNumber, cancelledAt: '2021-03-28T06:00:00.000Z', store: storeA.name, customer: cust2.name, channel: 'App order',
        fromStatus: null, reason: 'Cancelled by customer (app)', by: 'Customer (app)', total: 250, paid: 250, refund: 'Refunded to wallet',
      },
      {
        orderNumber: O.o7.orderNumber, cancelledAt: '2021-03-26T05:00:00.000Z', store: storeA.name, customer: `Walk In Two ${RUN}`,
        channel: 'Counter (POS)', fromStatus: 'confirmed', reason: 'Customer changed mind', by: `${managerA.name} (Branch Manager)`,
        total: 118, paid: 118, refund: 'Not refunded',
      },
    ]);
  });

  test('services: lines of the placed orders, a missing service counts as the default', async () => {
    const { data } = (await A('services')).body;
    expect(kpis(data)).toMatchObject({ pieces: 16, orders: 6, itemValue: 1650, topGarment: item.name });
    const byService = tableOf(data, 'byService').rows;
    if (dryClean.id === laundry.id) {
      expect(byService).toEqual([{ service: laundry.name, orders: 6, pieces: 16, itemValue: 1650, share: 100 }]);
    } else {
      expect(byService).toEqual([
        { service: laundry.name, orders: 5, pieces: 11, itemValue: 1150, share: 69.7 },
        { service: dryClean.name, orders: 1, pieces: 5, itemValue: 500, share: 30.3 },
      ]);
      expect(kpis(data).topService).toBe(laundry.name);
    }
    expect(tableOf(data, 'byGarment').rows).toEqual([expect.objectContaining({ garment: item.name, orders: 6, pieces: 16, itemValue: 1650 })]);
  });

  test('customers: new / returning by the first order at this store, matched by phone', async () => {
    const { data } = (await A('customers', { group: 'month' })).body;
    expect(kpis(data)).toEqual({
      customers: 3, newCustomers: 2, returning: 1, repeatRate: 100, appCustomers: 2, walkIns: 1, avgSpend: 590.8,
    });
    expect(tableOf(data, 'top').rows.map((r) => [r.customer, r.type, r.orders, r.spend, r.paid, r.due, r.firstOrder, r.lastOrder])).toEqual([
      [`Walk In One ${RUN}`, 'Walk-in', 2, 802.4, 312.4, 490, '2021-03-20', '2021-03-20'],
      [cust2.name, 'App', 2, 500, 150, 350, '2021-03-15', '2021-03-18'],
      [cust1.name, 'App', 2, 470, 470, 0, '2021-02-28', '2021-03-11'],
    ]);
    expect(tableOf(data, 'byPeriod').rows[0]).toMatchObject({ bucket: '2021-03', customers: 3, new: 2, returning: 1 });
  });

  test('promos: discounts on placed orders and wallet payments by payment date', async () => {
    const { data } = (await A('promos')).body;
    expect(kpis(data)).toEqual({
      promoOrders: 0, promoDiscount: 0, allDiscounts: 50, walletPaid: 250, walletOrders: 1,
    });
    expect(tableOf(data, 'byChannel').rows).toEqual([
      { channel: 'App order', ordersWithDiscount: 1, discount: 30 },
      { channel: 'Counter (POS)', ordersWithDiscount: 1, discount: 20 },
    ]);
  });

  test('staff: actions on the store\'s orders, POS bills, payments taken; the store\'s team is listed', async () => {
    const { data } = (await A('staff')).body;
    expect(kpis(data)).toEqual({
      staff: 3, actions: 15, posOrders: 3, amountTaken: 750.4,
    });
    const row = (name) => tableOf(data, 'staff').rows.find((r) => r.name === name);
    expect(tableOf(data, 'staff').rows.map((r) => r.name).sort()).toEqual([counterA.name, managerA.name, workshopA.name].sort());
    expect(row(counterA.name)).toMatchObject({
      role: 'Counter Staff', store: storeA.name, posOrders: 3, started: 0, sentOut: 2, handovers: 3, partnersAssigned: 1,
      garmentsAdded: 1, paymentsTaken: 4, amountTaken: 750.4,
    });
    expect(row(workshopA.name)).toMatchObject({ role: 'Workshop Staff', started: 4, markedReady: 3, handovers: 0, posOrders: 0 });
    expect(row(managerA.name)).toMatchObject({ role: 'Branch Manager', cancels: 1 });
  });

  test('partners: deliveries, partner-app pickups, failed attempts and cash; inactive idle partners left out', async () => {
    const { data } = (await A('partners')).body;
    expect(kpis(data)).toEqual({
      partners: 2, deliveries: 2, pickups: 1, failed: 1, cashCollected: 150,
    });
    expect(tableOf(data, 'partners').rows).toEqual([
      {
        partner: driverA.name, store: storeA.name, active: 'Yes', deliveries: 2, pickups: 1, failedPickups: 1, failedDeliveries: 0,
        cashCollected: 150, upiAtDoor: 0, openNow: 1,
      },
      {
        partner: driverIdle.name, store: storeA.name, active: 'Yes', deliveries: 0, pickups: 0, failedPickups: 0, failedDeliveries: 0,
        cashCollected: 0, upiAtDoor: 0, openNow: 0,
      },
    ]);
    expect(tableOf(data, 'failures').rows).toEqual([{
      at: '2021-03-16T04:00:00.000Z', partner: driverA.name, orderNumber: O.o4.orderNumber, type: 'Pickup failed', reason: 'Customer not home',
    }]);
  });

  test('stores: one row for the picked store', async () => {
    const { data } = (await A('stores')).body;
    expect(kpis(data)).toEqual({
      stores: 1, orders: 8, netSales: 1772.4, collected: 1300.4,
    });
    expect(tableOf(data, 'stores').rows).toEqual([{
      store: storeA.name, active: 'Yes', orders: 8, online: 5, offline: 3, completed: 3, cancelled: 2, netSales: 1772.4, collected: 1300.4,
      dueNow: 840, onTimePct: 50, medianReady: 24, customers: 3, staff: 3, partners: 2,
    }]);
    expect(data.notes[0]).toBe('Pick All stores to compare.');
  });
});

describe('Ledger refunds (store C, March 2021)', () => {
  const C = (key, query = {}) => owner(key, { ...MARCH, ...query }, storeC.id);

  test('payments: refunds come off the money received, the wallet refund included', async () => {
    const { data } = (await C('payments')).body;
    expect(kpis(data)).toEqual({
      received: 550, refunded: 150, net: 400, payments: 2, cash: 250, wallet: 0,
    });
    expect(tableOf(data, 'byMode').rows).toEqual([
      { mode: 'Cash', payments: 1, received: 250, refunded: 0, net: 250, share: 45.5 },
      { mode: 'Online (Razorpay)', payments: 1, received: 300, refunded: 100, net: 200, share: 54.5 },
      { mode: 'Customer wallet', payments: 0, received: 0, refunded: 50, net: -50, share: 0 },
    ]);
    expect(tableOf(data, 'byCollector').rows).toEqual([
      { who: 'Online / app', payments: 1, amount: 300 },
      { who: 'Not recorded', payments: 1, amount: 250 },
    ]);
    const byPeriod = tableOf(data, 'byPeriod');
    expect(byPeriod.columns.map((c) => c.key)).toEqual(['label', 'cash', 'online', 'total', 'refunded', 'net']);
    expect(byPeriod.rows.find((r) => r.bucket === '2021-03-09')).toMatchObject({ total: 0, refunded: 150, net: -150 });
  });

  test('refunds: the overpayment refund counts once (the wallet row), the Razorpay refund as card/UPI', async () => {
    const { data } = (await C('refunds')).body;
    expect(kpis(data)).toEqual({
      toWallet: 50, toGateway: 100, refunds: 2, kept: 0,
    });
    expect(tableOf(data, 'refunds').rows.map((r) => [r.orderNumber, r.refundedTo, r.amount])).toEqual([
      [O.o13.orderNumber, 'Customer wallet', 50],
      [O.o12.orderNumber, 'Card/UPI (Razorpay)', 100],
    ]);
  });

  test('sales: the orders at their re-priced totals, fully paid', async () => {
    expect(kpis((await C('sales')).body.data)).toMatchObject({ orders: 2, netSales: 400, collected: 400, due: 0 });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// India time and store scope
// ---------------------------------------------------------------------------------------------------------------
describe('India time', () => {
  test('an order at 2021-03-10T18:31Z is on 11 March (00:01 India time), not 10 March', async () => {
    const days = { from: '2021-03-10', to: '2021-03-11', group: 'day' };
    const sales = (await owner('sales', days, storeA.id)).body.data;
    expect(tableOf(sales, 'byPeriod').rows.map((r) => [r.bucket, r.orders, r.netSales])).toEqual([
      ['2021-03-10', 0, 0], ['2021-03-11', 1, 150],
    ]);
    const payments = (await owner('payments', days, storeA.id)).body.data;
    expect(tableOf(payments, 'byPeriod').rows.map((r) => [r.bucket, r.total])).toEqual([['2021-03-10', 0], ['2021-03-11', 150]]);
    const gst = (await owner('gst', days, storeA.id)).body.data;
    expect(tableOf(gst, 'register').rows).toEqual([expect.objectContaining({ orderNumber: O.o3.orderNumber, issued: '2021-03-11', orderDate: '2021-03-11' })]);
    // A single India day picks it up; the UTC day it was placed on does not
    expect(kpis((await owner('orders', { from: '2021-03-11', to: '2021-03-11' }, storeA.id)).body.data).orders).toBe(1);
    expect(kpis((await owner('orders', { from: '2021-03-10', to: '2021-03-10' }, storeA.id)).body.data).orders).toBe(0);
  });

  test('an order at 28 Feb 23:59 India time (18:29Z) stays in February', async () => {
    expect(kpis((await owner('sales', { from: '2021-02-28', to: '2021-02-28' }, storeA.id)).body.data)).toMatchObject({ orders: 1, netSales: 200 });
    expect(kpis((await owner('sales', { from: '2021-03-01', to: '2021-03-01' }, storeA.id)).body.data).orders).toBe(0);
  });
});

describe('Store scope', () => {
  test('the Owner with a store picked and the Super Admin with ?locationId see the same, store-only figures', async () => {
    for (const key of ['sales', 'payments', 'gst', 'orders', 'customers']) {
      const o = (await owner(key, MARCH, storeA.id)).body.data;
      const s = (await superR(key, { ...MARCH, locationId: storeA.id })).body.data;
      expect(s.filters).toMatchObject({ locationId: storeA.id, storeName: storeA.name });
      expect(kpis(s)).toEqual(kpis(o));
    }
    const b = (await superR('sales', { ...MARCH, locationId: storeB.id })).body.data;
    expect(kpis(b)).toMatchObject({ orders: 1, netSales: 1180, collected: 1180, gstAdded: 180 });
    expect(kpis((await superR('gst', { ...MARCH, locationId: storeB.id })).body.data)).toMatchObject({ invoices: 1, tax: 180 });
    expect(kpis((await superR('payments', { ...MARCH, locationId: storeB.id })).body.data)).toMatchObject({ received: 1180, cash: 0 });
  });

  test('all stores add the three test stores to what was there before', async () => {
    const add = (before, n) => Math.round(((before || 0) + n) * 100) / 100;
    for (const res of [await owner('sales', MARCH), await superR('sales', MARCH)]) {
      expect(res.body.data.filters.locationId).toBeNull();
      expect(kpis(res.body.data)).toMatchObject({
        orders: add(baseline.sales.orders, 9), netSales: add(baseline.sales.netSales, 3352.4), collected: add(baseline.sales.collected, 2512.4),
      });
    }
    expect(kpis((await owner('orders', MARCH)).body.data).orders).toBe(add(baseline.orders.orders, 11));

    // The store comparison: store A's row is the same as when it is picked; store B has its one order
    const stores = (await owner('stores', MARCH)).body.data;
    const picked = (await owner('stores', MARCH, storeA.id)).body.data;
    const rows = tableOf(stores, 'stores').rows;
    expect(rows.find((r) => r.store === storeA.name)).toEqual(tableOf(picked, 'stores').rows[0]);
    expect(rows.find((r) => r.store === storeB.name)).toMatchObject({
      orders: 1, offline: 1, netSales: 1180, collected: 1180, dueNow: 0, customers: 1, staff: 1, partners: 0,
    });
  });

  test('platform reports count the seeded sign-up and wallet movements (no store)', async () => {
    const add = (before, n) => Math.round(((before || 0) + n) * 100) / 100;
    const signups = kpis((await superR('signups', MARCH)).body.data);
    expect(signups).toMatchObject({
      started: add(baseline.signups.started, 1), verified: add(baseline.signups.verified, 1), placedOrder: add(baseline.signups.placedOrder, 1),
    });
    const wallet = kpis((await superR('wallet', MARCH)).body.data);
    expect(wallet).toMatchObject({ refunds: add(baseline.wallet.refunds, 300), spentOrders: add(baseline.wallet.spentOrders, 250) });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Regression tests for the review fixes: stores D (sales, GST, discounts), E (cancellations, turnaround) and
// F (partners, staff, store comparison), May and June 2022. Seeded when this block starts, so the blocks above
// never see these rows; the top-level afterAll deletes them with the rest.
// ---------------------------------------------------------------------------------------------------------------
describe('Review fixes (stores D, E and F, May-June 2022)', () => {
  const MAY = { from: '2022-05-01', to: '2022-05-31' };
  const JUNE = { from: '2022-06-01', to: '2022-06-30' };
  const R = {}; // the seeded orders by name
  let storeD; let storeE; let storeF; let custE; let custEToken; let counterE; let workshopE;
  let ownerX; let managerF; let managerFToken; let counterF; let driverF1; let driverF2;
  const D = (key, query = {}) => owner(key, { ...MAY, ...query }, storeD.id);
  const E = (key, query = {}) => owner(key, { ...MAY, ...query }, storeE.id);
  const F = (key, query = {}) => owner(key, { ...MAY, ...query }, storeF.id);
  const shiftDay = (day, n) => {
    const d = new Date(`${day}T12:00:00+05:30`);
    d.setUTCDate(d.getUTCDate() + n);
    return istDay(d);
  };
  let garmentSeq = 0;
  /** A garment priced at the counter (or at receiving), with its own discount */
  const garment = (booking, { price, discount = 0 }) => {
    garmentSeq += 1;
    return sequelize.query(
      `INSERT INTO booking_garments (booking_id, sequence, tag_number, name, price, discount, line_total)
       VALUES (:bookingId, :sequence, :tag, :name, :price, :discount, :lineTotal)`,
      {
        replacements: {
          bookingId: booking.id, sequence: garmentSeq, tag: `RG${RUN}-${garmentSeq}`, name: item.name, price, discount, lineTotal: price - discount,
        },
      },
    );
  };

  beforeAll(async () => {
    storeD = await newStore('D');
    storeE = await newStore('E');
    storeF = await newStore('F');
    const pos = { orderType: 'offline', orderSource: 'pos', paymentMethod: 'upi' };
    const line = (price) => [{ qty: 1, price }];

    // ---- Store D: sales, GST and discounts
    // D1: a counter bill made while GST was set to inclusive: the ₹180 GST is inside the ₹1,180 price
    R.d1 = await order({
      ...pos, locationId: storeD.id, customerPhone: phone(), createdAt: '2022-05-05T05:00:00Z', status: 'collected',
      collectedAt: new Date('2022-05-05T09:00:00Z'), paymentStatus: 'paid', subtotal: 1180, gstAmount: 180, gstRate: 18, cgst: 90,
      sgst: 90, total: 1180, amountPaid: 1180, lines: line(1180),
    });
    await invoice(R.d1, {
      source: 'pos', taxMode: 'inclusive', issuedAt: new Date('2022-05-05T05:00:00Z'), subtotal: 1180, taxableAmount: 1000, cgst: 90,
      sgst: 90, taxTotal: 180, total: 1180,
    });
    // D2: a counter bill whose one garment had ₹50 off (₹200 → ₹150), a ₹10 order discount and GST on top. Its invoice
    // was cancelled on 5 June (after May was filed) and issued again that day.
    R.d2 = await order({
      ...pos, locationId: storeD.id, customerPhone: phone(), createdAt: '2022-05-10T05:00:00Z', status: 'collected',
      collectedAt: new Date('2022-05-11T05:00:00Z'), paymentStatus: 'paid', subtotal: 150, discount: 10, gstAmount: 25.2, gstRate: 18,
      cgst: 12.6, sgst: 12.6, total: 165.2, amountPaid: 165.2, lines: line(150),
    });
    await garment(R.d2, { price: 200, discount: 50 });
    R.d2Bill = await invoice(R.d2, {
      source: 'pos', taxMode: 'exclusive', issuedAt: new Date('2022-05-10T05:00:00Z'), status: 'cancelled', cancelReason: 'Wrong customer GSTIN',
      cancelledAt: new Date('2022-06-05T06:00:00Z'), subtotal: 150, discount: 10, taxableAmount: 140, cgst: 12.6, sgst: 12.6, taxTotal: 25.2,
      total: 165.2,
    });
    await invoice(R.d2, {
      source: 'pos', taxMode: 'exclusive', issuedAt: new Date('2022-06-05T06:00:00Z'), revision: 2, supersedesId: R.d2Bill.id, subtotal: 150,
      discount: 10, taxableAmount: 140, cgst: 12.6, sgst: 12.6, taxTotal: 25.2, total: 165.2,
    });
    // D3: a delivered app order whose payment was refunded: still a sale, but nothing is due on it
    R.d3 = await order({
      locationId: storeD.id, createdAt: '2022-05-15T05:00:00Z', status: 'delivered', deliveredAt: new Date('2022-05-16T05:00:00Z'),
      paymentMethod: 'wallet', paymentStatus: 'refunded', subtotal: 500, total: 500, amountPaid: 0, lines: line(500),
    });
    // D4: an unpaid app COD order with a delivery fee
    R.d4 = await order({
      locationId: storeD.id, createdAt: '2022-05-20T05:00:00Z', subtotal: 300, deliveryFee: 40, total: 340, lines: line(300),
    });
    // D5: an app order priced garment by garment (finalised), ₹20 off its garment
    R.d5 = await order({
      locationId: storeD.id, createdAt: '2022-05-22T05:00:00Z', status: 'delivered', deliveredAt: new Date('2022-05-23T05:00:00Z'),
      pricingStatus: 'finalized', paymentMethod: 'wallet', paymentStatus: 'paid', subtotal: 80, total: 80, amountPaid: 80, lines: line(80),
    });
    await garment(R.d5, { price: 100, discount: 20 });
    // D6: an app order whose garment pricing is still open: its garment discount isn't on the bill yet (invoice rule)
    R.d6 = await order({
      locationId: storeD.id, createdAt: '2022-05-25T05:00:00Z', pricingStatus: 'pending', paymentMethod: 'wallet', paymentStatus: 'paid',
      subtotal: 100, total: 100, amountPaid: 100, lines: line(100),
    });
    await garment(R.d6, { price: 130, discount: 30 });

    // ---- Store E: cancellations and turnaround
    custE = await makeUser({ role: 'customer', name: `Report Cust E ${RUN}` });
    custEToken = generateToken({ id: custE.id, role: 'customer' });
    counterE = await makeUser({ role: 'counter_staff', name: `Report Counter E ${RUN}`, locationId: storeE.id });
    workshopE = await makeUser({ role: 'workshop_staff', name: `Report Workshop E ${RUN}`, locationId: storeE.id });
    // E1: cust E's wallet-paid app order, placed now and cancelled through the app in a test below
    R.e1 = await order({
      userId: custE.id, customerName: custE.name, customerPhone: custE.phone, locationId: storeE.id, createdAt: new Date().toISOString(),
      paymentMethod: 'wallet', paymentStatus: 'paid', subtotal: 250, total: 250, amountPaid: 250, lines: line(250),
    });
    // E2: a counter order cancelled with no record of who did it (older data)
    R.e2 = await order({
      ...pos, locationId: storeE.id, customerPhone: phone(), customerName: `Walk In E2 ${RUN}`, createdAt: '2022-05-18T05:00:00Z',
      updatedAt: '2022-05-19T06:00:00Z', status: 'cancelled', subtotal: 200, total: 200, lines: line(200),
    });
    // E3: a paid counter order cancelled by counter staff on 21 May; the order was saved again on 10 June
    R.e3 = await order({
      ...pos, locationId: storeE.id, customerPhone: phone(), customerName: `Walk In E3 ${RUN}`, createdAt: '2022-05-20T05:00:00Z',
      updatedAt: '2022-06-10T05:00:00Z', status: 'cancelled', paymentStatus: 'paid', subtotal: 100, total: 100, amountPaid: 100, lines: line(100),
    });
    await status(R.e3, '2022-05-21T05:00:00Z', 'confirmed', 'cancelled', counterE.id, { reason: 'Duplicate bill' });
    // E4: marked ready by mistake 6 minutes after it was placed, put back by the owner's correction, really ready 48 h
    // after it was placed, then collected
    R.e4 = await order({
      ...pos, locationId: storeE.id, customerPhone: phone(), customerName: `Walk In E4 ${RUN}`, createdAt: '2022-05-02T04:00:00Z',
      status: 'collected', collectedAt: new Date('2022-05-05T04:00:00Z'), paymentStatus: 'paid', subtotal: 300, total: 300, amountPaid: 300,
      lines: line(300),
    });
    await status(R.e4, '2022-05-02T04:03:00Z', 'confirmed', 'in_process', workshopE.id);
    await status(R.e4, '2022-05-02T04:06:00Z', 'in_process', 'ready', workshopE.id);
    await event(R.e4, '2022-05-02T04:30:00Z', { type: 'correction', from: 'ready', to: 'in_process', reason: 'Marked ready by mistake' });
    await status(R.e4, '2022-05-04T04:00:00Z', 'in_process', 'ready', workshopE.id);
    await status(R.e4, '2022-05-04T05:00:00Z', 'ready', 'ready_for_pickup', counterE.id);
    await status(R.e4, '2022-05-05T04:00:00Z', 'ready_for_pickup', 'collected', counterE.id);

    // ---- Store F: partners, staff and the branch manager's view
    ownerX = await makeUser({ role: 'admin', name: `Report Owner ${RUN}`, isActive: false }); // never signs in here
    managerF = await makeUser({ role: 'manager', name: `Report Manager F ${RUN}`, locationId: storeF.id });
    managerFToken = generateToken({ id: managerF.id, role: 'manager' });
    counterF = await makeUser({ role: 'counter_staff', name: `Report Counter F ${RUN}`, locationId: storeF.id });
    driverF1 = await makeUser({ role: 'driver', name: `Report Driver F1 ${RUN}`, locationId: storeF.id });
    driverF2 = await makeUser({ role: 'driver', name: `Report Driver F2 ${RUN}`, locationId: storeF.id, isActive: false });
    for (const [u, at] of [[ownerX, '2022-05-30T10:00:00Z'], [managerF, '2022-05-31T10:00:00Z'], [counterF, '2022-05-31T11:00:00Z'],
      [workshopE, '2022-05-31T12:00:00Z']]) await setTimes('users', u.id, { last_login_at: at });
    const appF = { locationId: storeF.id, customerName: `Report Cust F ${RUN}` };
    // F1: delivered by partner F1, who took ₹200 in cash at the door; sent out by counter staff
    R.f1 = await order({
      ...appF, customerPhone: phone(), createdAt: '2022-05-05T05:00:00Z', status: 'delivered', deliveredAt: new Date('2022-05-06T10:00:00Z'),
      driverId: driverF1.id, paymentStatus: 'paid', subtotal: 200, total: 200, amountPaid: 200, lines: line(200),
    });
    await status(R.f1, '2022-05-06T08:00:00Z', 'ready', 'out_for_delivery', counterF.id);
    await status(R.f1, '2022-05-06T10:00:00Z', 'out_for_delivery', 'delivered', driverF1.id, { partnerId: driverF1.id });
    await payment(R.f1, '2022-05-06T10:00:00Z', { amount: 200, method: 'cash', source: 'driver', collectedBy: driverF1.id });
    // F2: delivered by partner F1 and paid ₹300 by UPI at the door (no cash to hand in); marked ready by store E's workshop
    R.f2 = await order({
      ...appF, customerPhone: phone(), createdAt: '2022-05-06T05:00:00Z', status: 'delivered', deliveredAt: new Date('2022-05-07T10:00:00Z'),
      driverId: driverF1.id, paymentStatus: 'paid', subtotal: 300, total: 300, amountPaid: 300, lines: line(300),
    });
    await status(R.f2, '2022-05-07T06:00:00Z', 'in_process', 'ready', workshopE.id);
    await status(R.f2, '2022-05-07T10:00:00Z', 'out_for_delivery', 'delivered', driverF1.id, { partnerId: driverF1.id });
    await payment(R.f2, '2022-05-07T10:00:00Z', { amount: 300, method: 'upi', source: 'driver', collectedBy: driverF1.id });
    // F3: marked delivered for partner F1 by counter staff, then corrected by the owner: out for delivery again
    R.f3 = await order({
      ...appF, customerPhone: phone(), createdAt: '2022-05-07T05:00:00Z', status: 'out_for_delivery', driverId: driverF1.id, subtotal: 150,
      total: 150, lines: line(150),
    });
    await status(R.f3, '2022-05-08T10:00:00Z', 'out_for_delivery', 'delivered', counterF.id, { partnerId: driverF1.id });
    await event(R.f3, '2022-05-08T11:00:00Z', {
      type: 'correction', from: 'delivered', to: 'out_for_delivery', actorId: ownerX.id, reason: 'Not delivered yet',
    });
    // F4: a pickup still assigned to partner F2, who has been deactivated
    R.f4 = await order({
      ...appF, customerPhone: phone(), createdAt: '2022-05-09T05:00:00Z', status: 'pickup_scheduled', driverId: driverF2.id, subtotal: 100,
      total: 100, lines: line(100),
    });

    // ---- OTP log rows written only by the static test code (no other OTP rows are dated May 2022)
    for (const [action, outcome] of [['otp_send', 'sent'], ['otp_verify', 'expired'], ['otp_verify', 'refused'], ['otp_verify', 'refused']]) {
      const id = crypto.randomUUID();
      made.audit.push(id);
      await sequelize.query(
        `INSERT INTO auth_audit_logs (id, action, outcome, provider, created_at) VALUES (:id, :action, :outcome, 'static', :at)`,
        { replacements: { id, action, outcome, at: new Date('2022-05-10T05:00:00Z') } },
      );
    }
  });

  test('sales: GST inside counter prices is not "GST added (POS)", a refunded order is not due, garment discounts show apart', async () => {
    const { data } = (await D('sales', { group: 'month' })).body;
    expect(contractProblems(data)).toEqual([]);
    expect(kpis(data)).toEqual({
      orders: 6, gross: 2310, discount: 10, itemDiscounts: 70, deliveryFees: 40, gstAdded: 25.2, netSales: 2365.2, avgOrder: 394.2,
      collected: 1525.2, due: 340,
    });
    const kpi = (k) => data.kpis.find((x) => x.key === k);
    expect(kpi('discount').label).toBe('Order discounts');
    expect(kpi('itemDiscounts')).toMatchObject({ label: 'Item discounts', hint: 'Already taken off item value' });
    expect(kpi('gross').hint).toBe('After item discounts; before order discounts, delivery fees and GST');
    expect(tableOf(data, 'byChannel').rows).toEqual([
      { channel: 'App order', orders: 4, netSales: 1020, collected: 180, due: 340 },
      { channel: 'Counter (POS)', orders: 2, netSales: 1345.2, collected: 1345.2, due: 0 },
    ]);
    expect(tableOf(data, 'byPeriod').totals).toMatchObject({ itemDiscounts: 70, discount: 10, gstAdded: 25.2, due: 340 });
    // Item value − order discounts + delivery fees + GST added = net sales exactly, so no round-off is mentioned
    expect(data.notes.some((n) => n.endsWith('Net sales = item value − order discounts + delivery fees + GST added (POS).'))).toBe(true);
    expect(data.notes).toContain('₹180.00 of GST is already inside counter prices (GST set to inclusive), so it is not in "GST added (POS)".');
    expect(data.notes).toContain('1 refunded order still counts in Net sales but not in "Still due", as in Unpaid dues.');
    // "Still due" matches Unpaid dues
    expect(kpis((await D('dues')).body.data).totalDue).toBe(340);
  });

  test('promos: "All discounts given" adds the garment discounts of priced orders to the order discounts', async () => {
    const { data } = (await D('promos')).body;
    expect(contractProblems(data)).toEqual([]);
    expect(kpis(data)).toMatchObject({ promoOrders: 0, promoDiscount: 0, allDiscounts: 80 });
    expect(data.kpis.find((k) => k.key === 'allDiscounts').hint).toBe('On 2 orders');
    expect(tableOf(data, 'byChannel').rows).toEqual([
      { channel: 'App order', ordersWithDiscount: 1, discount: 20 },
      { channel: 'Counter (POS)', ordersWithDiscount: 1, discount: 60 },
    ]);
  });

  test('gst: an invoice issued in May and cancelled in June is listed once in May with a note; June lists the cancel', async () => {
    const may = (await D('gst', { group: 'month' })).body.data;
    expect(contractProblems(may)).toEqual([]);
    expect(kpis(may)).toEqual({
      invoices: 1, taxable: 1000, cgst: 90, sgst: 90, igst: 0, tax: 180, invoiceValue: 1180,
    });
    expect(tableOf(may, 'excluded').rows).toEqual([{
      invoiceNumber: R.d2Bill.invoiceNumber, date: '2022-05-10', orderNumber: R.d2.orderNumber,
      reason: 'Issued in this period, cancelled on 5 Jun 2022: Wrong customer GSTIN', total: 165.2,
    }]);
    expect(may.notes).toContain('1 invoice issued in this period was cancelled later; the totals show invoices as they stand now.');
    expect(may.notes).toContain('Counter (POS) prices already include 18% GST (GST was set to inclusive).');

    const june = (await D('gst', { ...JUNE, group: 'month' })).body.data;
    expect(contractProblems(june)).toEqual([]);
    expect(kpis(june)).toMatchObject({ invoices: 1, tax: 25.2, invoiceValue: 165.2 });
    expect(tableOf(june, 'excluded').rows.map((r) => [r.invoiceNumber, r.date, r.reason])).toEqual([
      [R.d2Bill.invoiceNumber, '2022-06-05', 'Invoice cancelled: Wrong customer GSTIN'],
    ]);
    expect(june.notes.some((n) => n.includes('cancelled later'))).toBe(false);
    expect(june.notes).toContain('Counter (POS) bills add 18% GST on top.');
  });

  test('a customer\'s cancel in the app (the real endpoint) is recorded and stays on its day when the order is saved again', async () => {
    const res = await request(app).patch(`${API}/bookings/${R.e1.id}/cancel`).set('Authorization', `Bearer ${custEToken}`)
      .send({ reason: 'Plans changed' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'cancelled', paymentStatus: 'refunded', refundedAmount: 250 });
    const events = await sequelize.query(
      `SELECT actor_id, from_status, to_status, reason, note, created_at FROM booking_events WHERE booking_id = :id AND type = 'status'`,
      { replacements: { id: R.e1.id }, type: sequelize.QueryTypes.SELECT },
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_id: custE.id, from_status: 'confirmed', to_status: 'cancelled', reason: 'Plans changed', note: 'Cancelled by the customer in the app',
    });
    const cancelledAt = new Date(events[0].created_at);

    // The order is saved again 45 days later (e.g. its invoice is cancelled): the cancel keeps its own day
    const later = new Date(cancelledAt.getTime() + 45 * 86400000);
    await setTimes('bookings', R.e1.id, { updated_at: later.toISOString() });
    const day = istDay(cancelledAt);
    const { data } = (await owner('cancellations', { from: shiftDay(day, -1), to: shiftDay(day, 1) }, storeE.id)).body;
    expect(contractProblems(data)).toEqual([]);
    expect(kpis(data)).toEqual({
      cancelled: 1, value: 250, byCustomer: 1, byStaff: 0, refunded: 250, kept: 0,
    });
    expect(tableOf(data, 'list').rows).toEqual([expect.objectContaining({
      orderNumber: R.e1.orderNumber, cancelledAt: cancelledAt.toISOString(), channel: 'App order', fromStatus: 'confirmed',
      reason: 'Plans changed', by: 'Customer (app)', total: 250, paid: 250, refund: 'Refunded to wallet',
    })]);
    const laterDay = istDay(later);
    expect(kpis((await owner('cancellations', { from: laterDay, to: laterDay }, storeE.id)).body.data).cancelled).toBe(0);
  });

  test('cancellations and refunds: a counter cancel with no record is the store\'s; a staff cancel keeps its day after a later save', async () => {
    const { data } = (await E('cancellations')).body;
    expect(contractProblems(data)).toEqual([]);
    expect(kpis(data)).toEqual({
      cancelled: 2, value: 300, byCustomer: 0, byStaff: 2, refunded: 0, kept: 100,
    });
    expect(tableOf(data, 'list').rows).toEqual([
      {
        orderNumber: R.e3.orderNumber, cancelledAt: '2022-05-21T05:00:00.000Z', store: storeE.name, customer: `Walk In E3 ${RUN}`,
        channel: 'Counter (POS)', fromStatus: 'confirmed', reason: 'Duplicate bill', by: `${counterE.name} (Counter Staff)`, total: 100,
        paid: 100, refund: 'Not refunded',
      },
      {
        orderNumber: R.e2.orderNumber, cancelledAt: '2022-05-19T06:00:00.000Z', store: storeE.name, customer: `Walk In E2 ${RUN}`,
        channel: 'Counter (POS)', fromStatus: null, reason: 'Cancelled at the store (not recorded)', by: 'Staff (not recorded)', total: 200,
        paid: 0, refund: '—',
      },
    ]);
    expect(data.notes).toContain('Counter orders cancelled with no record of who did it count as cancelled by staff: only the store can cancel them.');
    expect(kpis((await E('cancellations', JUNE)).body.data).cancelled).toBe(0);

    // Refunds: the money kept on E3 counts in May (the cancel), not June (the later save)
    const refunds = (await E('refunds')).body.data;
    expect(tableOf(refunds, 'kept').rows).toEqual([expect.objectContaining({
      orderNumber: R.e3.orderNumber, cancelledAt: '2022-05-21T05:00:00.000Z', paid: 100,
    })]);
    expect(kpis((await E('refunds', JUNE)).body.data).kept).toBe(0);
  });

  test('turnaround, store comparison and staff: time to ready uses the last move to ready after the owner\'s correction', async () => {
    const turnaround = (await E('turnaround', { group: 'month' })).body.data;
    expect(contractProblems(turnaround)).toEqual([]);
    expect(kpis(turnaround).medianReady).toBe(48);
    expect(turnaround.kpis.find((k) => k.key === 'medianReady').hint).toBe('1 of 3 orders have a ready time');
    expect(tableOf((await E('stores')).body.data, 'stores').rows).toEqual([expect.objectContaining({ store: storeE.name, medianReady: 48 })]);
    // The mistaken ready step is still an action, but not a "marked ready"
    const staffRows = tableOf((await E('staff')).body.data, 'staff').rows;
    expect(staffRows.find((r) => r.name === workshopE.name)).toMatchObject({ started: 1, markedReady: 1 });
    expect(staffRows.find((r) => r.name === counterE.name)).toMatchObject({ sentOut: 1, handovers: 1, cancels: 1 });
  });

  test('partners: UPI at the door is not cash, a corrected delivery doesn\'t count, a deactivated partner holding an order is listed', async () => {
    const { data } = (await F('partners')).body;
    expect(contractProblems(data)).toEqual([]);
    expect(kpis(data)).toEqual({
      partners: 2, deliveries: 2, pickups: 0, failed: 0, cashCollected: 200,
    });
    expect(tableOf(data, 'partners').rows).toEqual([
      {
        partner: driverF1.name, store: storeF.name, active: 'Yes', deliveries: 2, pickups: 0, failedPickups: 0, failedDeliveries: 0,
        cashCollected: 200, upiAtDoor: 300, openNow: 1,
      },
      {
        partner: driverF2.name, store: storeF.name, active: 'No', deliveries: 0, pickups: 0, failedPickups: 0, failedDeliveries: 0,
        cashCollected: 0, upiAtDoor: 0, openNow: 1,
      },
    ]);
    expect(tableOf(data, 'partners').totals).toMatchObject({ cashCollected: 200, upiAtDoor: 300, openNow: 2 });
  });

  test('a branch manager\'s staff report hides the owner\'s and other stores\' sign-in times; store comparison shows one store', async () => {
    const ownerView = (await F('staff')).body.data;
    const asManager = await get(managerFToken, '/admin/reports/staff', MAY);
    expect(asManager.status).toBe(200);
    const managerView = asManager.body.data;
    expect(contractProblems(managerView)).toEqual([]);
    const byName = (d) => Object.fromEntries(tableOf(d, 'staff').rows.map((r) => [r.name, r]));
    const o = byName(ownerView);
    const m = byName(managerView);
    expect(Object.keys(m).sort()).toEqual([ownerX.name, managerF.name, counterF.name, workshopE.name].sort());
    expect(o[ownerX.name]).toMatchObject({ role: 'Owner', store: 'All stores', lastLogin: '2022-05-30T10:00:00.000Z' });
    expect(m[ownerX.name]).toMatchObject({ role: 'Owner', store: '—', lastLogin: null });
    expect(o[workshopE.name]).toMatchObject({ store: storeE.name, markedReady: 1, lastLogin: '2022-05-31T12:00:00.000Z' });
    expect(m[workshopE.name]).toMatchObject({ store: 'Other store', markedReady: 1, lastLogin: null });
    // The corrected delivery is an action of the counter staff but not a handover
    expect(m[counterF.name]).toMatchObject({ store: storeF.name, sentOut: 1, handovers: 0, lastLogin: '2022-05-31T11:00:00.000Z' });
    expect(m[managerF.name].lastLogin).not.toBeNull();
    // The same figures in both views
    const figures = ({ store, lastLogin, ...rest }) => rest;
    for (const name of Object.keys(o)) expect(figures(m[name])).toEqual(figures(o[name]));
    expect(kpis(ownerView)).toEqual({
      staff: 3, actions: 4, posOrders: 0, amountTaken: 0,
    });
    expect(kpis(managerView)).toEqual(kpis(ownerView));
    expect(managerView.notes[managerView.notes.length - 1])
      .toBe('Last sign-in is the latest one, whatever the period, and is shown only for your store\'s own staff.');
    expect(ownerView.notes[ownerView.notes.length - 1]).toBe('Last sign-in is the latest one, whatever the period.');

    const storesAsManager = await get(managerFToken, '/admin/reports/stores', MAY);
    expect(storesAsManager.status).toBe(200);
    expect(storesAsManager.body.data.notes[0]).toBe('Shows your store only.');
    expect((await F('stores')).body.data.notes[0]).toBe('Pick All stores to compare.');
  });

  test('OTP & SMS: the outcomes only the static test code writes have their own labels', async () => {
    const { data } = (await superR('otp', MAY)).body;
    expect(contractProblems(data)).toEqual([]);
    expect(tableOf(data, 'verifyOutcomes').rows).toEqual([
      { outcome: 'Verified', count: 0 },
      { outcome: 'Wrong code', count: 0 },
      { outcome: 'Static test code no longer valid', count: 1 },
      { outcome: 'Static test code refused (too many wrong codes today)', count: 2 },
    ]);
    expect(kpis(data)).toMatchObject({ sent: 1, staticUsed: 1 });
  });
});
