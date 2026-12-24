/**
 * The Invoices page (docs/ENHANCEMENT-DELIVERABLES.md §27): GET /admin/invoices.
 *
 * Covers who may read it, the store scope, the search, the tabs and their counts, the money, the dates (India time),
 * paging and bad input. Runs against the development database through the real Express app. The seeded rows live in
 * March 2021 in two throw-away stores, with users tagged with a RUN suffix; all of it is deleted in afterAll.
 *
 *   npx jest tests/integration/invoices-list.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, Booking } = require('../../src/models');
const { Invoice } = require('../../src/models/billing.model');
const { paymentSummary } = require('../../src/services/payment-ledger.service');

jest.setTimeout(60000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const made = { users: [], locations: [] };
const token = {};
const inv = {}; // the seeded invoices by name
let storeA; let storeB;
const PHONE = phone();

const list = (who, query = {}, storeId) => {
  let r = request(app).get('/api/v1/admin/invoices').query(query);
  if (who) r = r.set('Authorization', `Bearer ${token[who]}`);
  return storeId ? r.set('X-Location-Id', storeId) : r;
};
/** The invoice numbers of an answer, in order, without the run's prefix */
const numbers = (res) => res.body.data.invoices.map((i) => i.invoiceNumber.replace(`${RUN}-`, ''));
const inA = async (query) => {
  const res = await list('admin', query, storeA.id);
  expect(res.status).toBe(200);
  return res;
};

const makeUser = async (role, locationId = null) => {
  const user = await User.create({ name: `Invoice ${role} ${RUN}`, role, locationId, phone: phone(), isVerified: true, isProfileComplete: true, isActive: true });
  made.users.push(user.id);
  return user;
};
const makeStore = async (key) => {
  const store = await Location.create({ name: `Invoice Store ${key} ${RUN}`, code: `I${key}${RUN}`, invoicePrefix: `I${key}${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive: true });
  made.locations.push(store.id);
  return store;
};

let seq = 0;
/** An order with an invoice. order: booking fields; the rest: invoice fields */
const seed = async (name, { store = storeA, order = {}, booking = null, customer, ...fields }) => {
  seq += 1;
  const b = booking || await Booking.create({
    orderNumber: `I${RUN}${seq}`, locationId: store.id, orderType: 'offline', orderSource: 'pos', paymentMethod: 'cod', paymentStatus: 'pending',
    status: 'confirmed', subtotal: 100, total: 100, amountPaid: 0, customerName: 'Walk In', customerPhone: phone(), ...order,
  });
  inv[name] = await Invoice.create({
    bookingId: b.id, locationId: store.id, revision: 1, status: 'issued', source: 'pos', taxMode: 'inclusive', gstRate: 18, total: b.total, taxTotal: 10,
    customer: customer || { name: b.customerName, phone: b.customerPhone }, lines: [], ...fields, invoiceNumber: `${RUN}-${fields.invoiceNumber}`,
  });
  return b;
};

beforeAll(async () => {
  [storeA, storeB] = [await makeStore('A'), await makeStore('B')];
  for (const [who, role, store] of [['admin', 'admin'], ['managerA', 'manager', storeA], ['managerB', 'manager', storeB], ['counter', 'counter_staff', storeA],
    ['workshop', 'workshop_staff', storeA], ['driver', 'driver'], ['customer', 'customer'], ['superadmin', 'superadmin']]) {
    const user = await makeUser(role, store?.id);
    token[who] = generateToken({ id: user.id, role: user.role });
  }
  // Store A, oldest first
  await seed('paid', { invoiceNumber: '00012', issuedAt: '2021-03-01T10:00:00+05:30', order: { total: 118, amountPaid: 118, paymentStatus: 'paid', customerName: 'Asha Rao', customerPhone: PHONE }, taxTotal: 18 });
  await seed('unpaid', { invoiceNumber: '00112', issuedAt: '2021-03-02T10:00:00+05:30', order: { total: 200.1, customerName: '100% Cotton_Co' }, taxTotal: 30.52 });
  await seed('part', { invoiceNumber: '00003', issuedAt: '2021-03-03T10:00:00+05:30', order: { total: 300.2, amountPaid: 100.1, orderType: 'online', orderSource: 'app', customerName: 'Bala' }, taxTotal: 45.8 });
  await seed('over', { invoiceNumber: '00004', issuedAt: '2021-03-04T10:00:00+05:30', order: { total: 50, amountPaid: 60, paymentStatus: 'paid' }, taxTotal: 0 });
  await seed('refunded', { invoiceNumber: '00005', issuedAt: '2021-03-05T10:00:00+05:30', order: { total: 80, amountPaid: 80, paymentStatus: 'refunded', status: 'cancelled' } });
  await seed('orderCancelled', { invoiceNumber: '00006', issuedAt: '2021-03-06T10:00:00+05:30', order: { total: 90, status: 'cancelled' } });
  const corrected = await seed('wrong', { invoiceNumber: '00007', issuedAt: '2021-03-07T10:00:00+05:30', status: 'cancelled', cancelReason: 'Wrong price', order: { total: 70, amountPaid: 70, paymentStatus: 'paid' }, total: 75 });
  await seed('right', { invoiceNumber: '00008', issuedAt: '2021-03-07T11:00:00+05:30', booking: corrected, revision: 2, supersedesId: inv.wrong.id });
  // Either side of midnight in India (still 8 March in UTC)
  await seed('lateNight', { invoiceNumber: '00009', issuedAt: '2021-03-08T23:59:59+05:30', order: { total: 10, amountPaid: 10, paymentStatus: 'paid' } });
  await seed('nextDay', { invoiceNumber: '00010', issuedAt: '2021-03-09T00:00:00+05:30', order: { total: 10, amountPaid: 10, paymentStatus: 'paid' } });
  await seed('storeB', { store: storeB, invoiceNumber: 'B0001', issuedAt: '2021-03-01T10:00:00+05:30', order: { total: 999, customerName: 'Asha Rao', customerPhone: PHONE } });
});

afterAll(async () => {
  const q = (sql, replacements) => sequelize.query(sql, { replacements });
  if (made.locations.length) {
    const inStores = '(SELECT id FROM bookings WHERE location_id IN (:locations))';
    await q(`UPDATE invoices SET supersedes_id = NULL WHERE booking_id IN ${inStores}`, made);
    await q(`DELETE FROM invoices WHERE booking_id IN ${inStores}`, made);
    await q('DELETE FROM bookings WHERE location_id IN (:locations)', made);
  }
  if (made.users.length) await q('DELETE FROM users WHERE id IN (:users)', made);
  if (made.locations.length) await q('DELETE FROM locations WHERE id IN (:locations)', made);
  await sequelize.close();
});

describe('Who may read it', () => {
  test.each(['admin', 'managerA'])('%s can', async (who) => { expect((await list(who)).status).toBe(200); });
  test.each(['counter', 'workshop', 'driver', 'customer', 'superadmin'])('%s cannot', async (who) => { expect((await list(who)).status).toBe(403); });
  test('nobody without signing in', async () => { expect((await list(null)).status).toBe(401); });
});

describe('Stores', () => {
  test('the owner sees the picked store, or every store', async () => {
    expect(numbers(await inA({}))).not.toContain('B0001');
    const every = await list('admin', { search: `${RUN}-`, limit: 100 });
    expect(numbers(every)).toEqual(expect.arrayContaining(['B0001', '00012']));
    expect(every.body.data.total).toBe(11);
    expect(every.body.data.invoices.find((i) => i.invoiceNumber.endsWith('B0001'))).toMatchObject({ locationId: storeB.id, storeName: storeB.name });
  });
  test('a branch manager only sees their own, whatever store they ask for', async () => {
    for (const res of [await list('managerB'), await list('managerB', { locationId: storeA.id }, storeA.id)]) {
      expect(numbers(res)).toEqual(['B0001']);
      expect(res.body.data.counts.all).toBe(1);
    }
    expect((await list('managerB', { search: 'Asha Rao' })).body.data.total).toBe(1);
  });
});

describe('The list', () => {
  test('is newest first, with the order, the customer and the money of each invoice', async () => {
    const res = await inA({});
    expect(numbers(res)).toEqual(['00010', '00009', '00008', '00007', '00006', '00005', '00004', '00003', '00112', '00012']);
    const by = Object.fromEntries(res.body.data.invoices.map((i) => [i.invoiceNumber.replace(`${RUN}-`, ''), i]));
    expect(by['00012']).toMatchObject({ total: 118, taxTotal: 18, state: 'paid', balanceDue: 0, customerName: 'Asha Rao', customerPhone: PHONE, orderType: 'offline', bookingId: inv.paid.bookingId });
    expect(by['00003']).toMatchObject({ state: 'partially_paid', balanceDue: 200.1, orderType: 'online' });
    expect(by['00007']).toMatchObject({ state: 'cancelled', total: 75, balanceDue: 0, cancelReason: 'Wrong price', replacedBy: `${RUN}-00008` });
    expect(by['00008']).toMatchObject({ state: 'paid', revision: 2, replacedBy: null });
    expect(by['00006']).toMatchObject({ state: 'order_cancelled', balanceDue: 0 });
  });
  test('a cancelled invoice names the valid one of its order, also when that was made later on its own', async () => {
    await inv.right.update({ supersedesId: null });
    try {
      const { invoices } = (await inA({ search: `${RUN}-00007` })).body.data;
      expect(invoices[0].replacedBy).toBe(`${RUN}-00008`);
      await inv.right.update({ status: 'cancelled' });
      expect((await inA({ search: `${RUN}-00007` })).body.data.invoices[0].replacedBy).toBeNull();
    } finally { await inv.right.update({ supersedesId: inv.wrong.id, status: 'issued' }); }
  });
  test('an order refunded at the gateway (nothing paid any more) is refunded, not unpaid', async () => {
    const order = await Booking.findByPk(inv.refunded.bookingId);
    await order.update({ amountPaid: 0, status: 'confirmed' });
    try {
      const { invoices, summary } = (await inA({ tab: 'refunded' })).body.data;
      expect(invoices).toHaveLength(1);
      expect(invoices[0]).toMatchObject({ state: 'refunded', balanceDue: 0 });
      expect(summary.toCollect).toBe(0);
      expect((await inA({})).body.data.summary.toCollect).toBe(400.2);
    } finally { await order.update({ amountPaid: 80, status: 'cancelled' }); }
  });
  test('an order moved to another store keeps its invoice here and says where it went', async () => {
    const order = await Booking.findByPk(inv.paid.bookingId);
    await order.update({ locationId: storeB.id });
    try {
      const found = (await list('managerA', { search: `${RUN}-00012` })).body.data.invoices;
      expect(found[0]).toMatchObject({ locationId: storeA.id, orderLocationId: storeB.id, orderStoreName: storeB.name });
      expect((await list('managerB')).body.data.total).toBe(1);
    } finally { await order.update({ locationId: storeA.id }); }
  });
  test('each tab holds its own invoices and the counts add up', async () => {
    const want = { paid: ['00010', '00009', '00008', '00004', '00012'], due: ['00003', '00112'], refunded: ['00005'], cancelled: ['00007', '00006'] };
    const counts = { all: 10, paid: 5, due: 2, refunded: 1, cancelled: 2 };
    for (const [tab, expected] of Object.entries(want)) {
      const res = await inA({ tab });
      expect(numbers(res)).toEqual(expected);
      expect(res.body.data).toMatchObject({ total: counts[tab], counts }); // the counts don't depend on the open tab
    }
    expect(counts.paid + counts.due + counts.refunded + counts.cancelled).toBe(counts.all);
  });
  test('the money leaves out cancelled invoices, and what cancelled or refunded orders owe', async () => {
    // 118 + 200.10 + 300.20 + 50 + 80 + 90 + 70 + 10 + 10; not the cancelled 75
    expect((await inA({})).body.data.summary).toEqual({ invoiced: 928.3, gst: 144.32, toCollect: 400.2 });
    expect((await inA({ tab: 'due' })).body.data.summary).toEqual({ invoiced: 500.3, gst: 76.32, toCollect: 400.2 });
    expect((await inA({ tab: 'paid' })).body.data.summary).toEqual({ invoiced: 258, gst: 48, toCollect: 0 });
  });
  test('online and offline orders', async () => {
    expect(numbers(await inA({ orderType: 'online' }))).toEqual(['00003']);
    expect((await inA({ orderType: 'offline' })).body.data.total).toBe(9);
  });
  test('dates are the invoice date in India, both days included', async () => {
    expect(numbers(await inA({ dateFrom: '2021-03-08', dateTo: '2021-03-08' }))).toEqual(['00009']);
    expect(numbers(await inA({ dateFrom: '2021-03-09' }))).toEqual(['00010']);
    expect(numbers(await inA({ dateTo: '2021-03-01' }))).toEqual(['00012']);
  });
  test('pages', async () => {
    const pages = [];
    for (const page of [1, 2, 3, 4]) pages.push(await inA({ limit: 4, page }));
    expect(pages.map((p) => p.body.data.invoices.length)).toEqual([4, 4, 2, 0]);
    expect(new Set(pages.flatMap(numbers)).size).toBe(10);
    expect(pages[3].body.data).toMatchObject({ total: 10, totalPages: 3, page: 4 });
    expect((await inA({ limit: 5000, page: -3 })).body.data.page).toBe(1);
  });
});

describe('Search', () => {
  test.each([
    ['the invoice number', () => `${RUN}-00003`, ['00003']],
    ['the invoice number in small letters', () => `${RUN}-00003`.toLowerCase(), ['00003']],
    ['the customer name', () => 'asha', ['00012']],
    ['the mobile', () => PHONE, ['00012']],
    ['the mobile with +91 and spaces', () => `+91 ${PHONE.slice(0, 5)} ${PHONE.slice(5)}`, ['00012']],
    ['% and _ as themselves', () => '100% cotton_', ['00112']],
    ['% alone, not as "anything"', () => '%', ['00112']],
    ['_ in place of another letter', () => '100_ cotton', []],
    ['nothing that matches', () => 'zzz-no-such', []],
  ])('finds %s', async (_, text, expected) => { expect(numbers(await inA({ search: text() }))).toEqual(expected); });
  test('finds the order number, with or without #', async () => {
    const { orderNumber } = await Booking.findByPk(inv.part.bookingId);
    for (const search of [orderNumber, `#${orderNumber}`]) expect(numbers(await inA({ search }))).toEqual(['00003']);
  });
  test('a short number puts the invoice with exactly that number first', async () => {
    const found = numbers(await inA({ search: '12' })); // 00112 is newer and contains 12 too
    expect(found[0]).toBe('00012');
    expect(found).toContain('00112');
  });
  test('the counts and the money are those of the search', async () => {
    expect((await inA({ search: 'asha' })).body.data).toMatchObject({ counts: { all: 1, paid: 1, due: 0 }, summary: { invoiced: 118, gst: 18, toCollect: 0 } });
  });
  test('quotes, colons and backslashes are just text', async () => {
    for (const search of ["O'Brien", "'; DROP TABLE invoices; --", ':like', '\\', '[a-z](']) expect((await inA({ search })).body.data.total).toBe(0);
  });
});

test.each([
  { tab: 'other' }, { tab: 'constructor' }, { orderType: 'both' }, { dateFrom: '01-03-2021' }, { dateTo: '2021-02-30' }, { dateFrom: '2021-13-01' }, { tab: ['paid', 'due'] },
  { dateFrom: '0000-01-01' },
])('refuses %j', async (query) => { expect((await list('admin', query)).status).toBe(422); });

test('every invoice in the database gets the same payment position as its order', async () => {
  let page = 1; let pages = 1; let seen = 0;
  while (page <= pages) {
    const { body: { data } } = await list('admin', { limit: 100, page });
    pages = data.totalPages;
    const orders = new Map((await Booking.findAll({ where: { id: data.invoices.map((i) => i.bookingId) } })).map((b) => [b.id, b]));
    for (const i of data.invoices) {
      seen += 1;
      const order = orders.get(i.bookingId);
      const pay = paymentSummary(order);
      const expected = i.status !== 'issued' ? 'cancelled' : pay.paymentState !== 'refunded' && order.status === 'cancelled' ? 'order_cancelled' : pay.paymentState;
      expect([i.invoiceNumber, i.state]).toEqual([i.invoiceNumber, expected]);
      if (['unpaid', 'partially_paid'].includes(i.state)) expect(i.balanceDue).toBeCloseTo(Number(pay.balanceDue), 2);
    }
    page += 1;
  }
  expect(seen).toBeGreaterThanOrEqual(11);
});
