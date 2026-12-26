/**
 * Clothes billed by weight (items.per_kg, kg and kg_rate on lines and garments), and the invoice link sent to customers.
 * Runs against the development database through the real Express app; what it makes is deleted in afterAll.
 *
 *   npx jest tests/integration/weight-and-invoice-link.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Category, Item, Location, Booking, BookingItem, PosDraft } = require('../../src/models');
const { BookingGarment, Invoice } = require('../../src/models/billing.model');
const { byWeight } = require('../../src/utils/weight');

jest.setTimeout(60000);
const RUN = `W${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
let store; let category; let wash; let shirt; const users = []; const token = {};

const call = (who, method, path, body) => {
  let r = request(app)[method](`/api/v1${path}`);
  if (who) r = r.set('Authorization', `Bearer ${token[who]}`).set('X-Location-Id', store.id);
  return body ? r.send(body) : r;
};
const bag = (over = {}) => ({ itemId: wash.id, name: wash.name, price: 1, kg: 2.5, kgRate: 60, ...over });
const order = (garments, over = {}) => call('owner', 'post', '/admin/pos/create-order', {
  locationId: store.id, customerName: 'Sara Ali', customerPhone: phone(), garments, paymentMethod: 'cod', paymentStatus: 'paid', ...over,
});
const pathOf = (url) => new URL(url).pathname;

beforeAll(async () => {
  store = await Location.create({ name: `Kg ${RUN}`, code: RUN, invoicePrefix: RUN, city: 'Hyderabad', state: 'Telangana', isActive: true });
  category = await Category.create({ name: `Kg ${RUN}`, slug: `kg-${RUN.toLowerCase()}`, isActive: true });
  for (const [who, role] of [['owner', 'admin'], ['workshop', 'workshop_staff'], ['customer', 'customer']]) {
    const u = await User.create({ name: `${who} ${RUN}`, role, phone: phone(), locationId: role === 'workshop_staff' ? store.id : null, isVerified: true, isProfileComplete: true, isActive: true });
    users.push(u.id);
    token[who] = generateToken({ id: u.id, role });
  }
  shirt = await Item.create({ categoryId: category.id, name: `Shirt ${RUN}`, price: 40, isActive: true });
  const res = await call('owner', 'post', '/admin/items', { categoryId: category.id, name: `Clothes ${RUN}`, price: 60, perKg: true });
  expect(res.status).toBe(201);
  wash = res.body.data;
});

afterAll(async () => {
  const bookings = (await Booking.findAll({ where: { locationId: store.id }, attributes: ['id'] })).map(b => b.id);
  await Invoice.destroy({ where: { bookingId: bookings } });
  for (const table of ['garment_events', 'booking_events', 'payments']) await sequelize.query(`DELETE FROM ${table} WHERE booking_id IN (:ids)`, { replacements: { ids: [...bookings, '11111111-1111-4111-8111-111111111111'] } }).catch(() => {});
  await PosDraft.destroy({ where: { locationId: store.id } });
  await BookingGarment.destroy({ where: { bookingId: bookings } });
  await BookingItem.destroy({ where: { bookingId: bookings } });
  await Booking.destroy({ where: { id: bookings } });
  await Item.destroy({ where: { categoryId: category.id } });
  await category.destroy();
  await User.destroy({ where: { id: users } }).catch(() => {});
  await store.destroy().catch(() => {});
  await sequelize.close();
});

test('a weight times the price of 1 kg, to the nearest cent', () => {
  const fail = (m) => new Error(m);
  expect(byWeight({ kg: 1.2, kgRate: 60 }, 'x', fail)).toEqual({ kg: 1.2, kgRate: 60, price: 72, pieces: null });
  expect(byWeight({ kg: '2.5', kgRate: '4.75' }, 'x', fail)).toEqual({ kg: 2.5, kgRate: 4.75, price: 11.88, pieces: null });
  expect(byWeight({ kg: 0.125, kgRate: 9.99 }, 'x', fail).price).toBe(1.25);
  expect(byWeight({ kgRate: 60 }, 'x', fail)).toBeNull();
  for (const kg of [0, -1, 1001, 'abc', true]) expect(() => byWeight({ kg, kgRate: 60 }, 'x', fail)).toThrow('the weight must be');
  expect(() => byWeight({ kg: 1 }, 'x', fail)).toThrow('price of 1 kg');
});

test('customers can not put it in the cart; the store sees it', async () => {
  const names = async (who) => (await call(who, 'get', `/categories/${category.id}/items`)).body.data.items.map(i => i.name);
  expect(await names('customer')).toEqual([shirt.name]);
  expect((await names('owner')).sort()).toEqual([wash.name, shirt.name].sort());
  expect((await call('customer', 'post', '/cart', { itemId: wash.id })).status).toBe(422);
});

test('a counter bill: 1.2 kg and 2.5 kg beside a shirt', async () => {
  const res = await order([bag({ kg: 1.2 }), bag(), { itemId: shirt.id, name: shirt.name, price: 40.5 }]);
  expect(res.status).toBe(201);
  const { booking, garments, invoiceId } = res.body.data;
  expect(Number(booking.subtotal)).toBe(72 + 150 + 40.5);
  expect(garments.map(g => [Number(g.price), g.kg && Number(g.kg)])).toEqual([[72, 1.2], [150, 2.5], [40.5, null]]);
  expect(booking.items.every(i => i.quantity === 1)).toBe(true);
  const invoice = await Invoice.findByPk(invoiceId);
  expect(invoice.lines.map(l => [l.quantity, l.kg, l.kgRate, l.lineTotal])).toEqual([[1, 1.2, 60, 72], [1, 2.5, 60, 150], [1, undefined, undefined, 40.5]]);
});

test('without its weight it is not billed', async () => {
  for (const g of [bag({ kg: undefined, price: 60 }), bag({ kg: 0 })]) {
    const res = await order([g]);
    expect(res.status).toBe(422);
    expect(res.body.message).toContain('weight');
  }
  const old = await order(undefined, { items: [{ itemId: wash.id, name: wash.name, quantity: 2, price: 60 }] });
  expect(old.status).toBe(422);
});

test('a bill on hold keeps the weight', async () => {
  const { draft } = (await call('owner', 'post', '/admin/pos/drafts', { locationId: store.id })).body.data;
  const put = await call('owner', 'put', `/admin/pos/drafts/${draft.id}`, { bill: { garments: [{ seq: 1, ...bag() }] }, hold: true, holder: draft.holder });
  expect(put.status).toBe(200);
  expect(put.body.data.draft.total).toBeGreaterThanOrEqual(150);
  expect(put.body.data.draft.bill.garments[0]).toMatchObject({ kg: 2.5, kgRate: 60, price: 150 });
});

test('changing the weight on the order, and the invoice after it; the customer\'s link follows', async () => {
  const id = (await order([bag()], { paymentMethod: 'wallet', paymentStatus: 'pending' })).body.data.booking.id;
  const { invoiceUrl, orderNumber } = (await call('owner', 'get', `/bookings/${id}`)).body.data;
  expect(pathOf(invoiceUrl)).toMatch(new RegExp(`^/invoice/${orderNumber}-[0-9a-hjkmnp-tv-z]{8}$`));
  const listed = (await call('owner', 'get', `/bookings?search=${orderNumber}`)).body.data.bookings.find(b => b.id === id);
  expect(pathOf(listed.invoiceUrl)).toBe(pathOf(invoiceUrl));
  expect((await call('workshop', 'get', `/bookings/${id}`)).body.data.invoiceUrl ?? null).toBeNull();

  const { oldInvoiceKey } = require('../../src/services/print.service');
  expect((await request(app).get(`/api/v1/invoice/${orderNumber}-${oldInvoiceKey(id)}`)).status).toBe(200); // sent before
  const first = await request(app).get(pathOf(invoiceUrl)); // no login
  expect(first.status).toBe(200);
  expect(first.text).toContain('2.5 kg');
  expect(first.text).toContain('Download invoice (PDF)');
  expect(first.text).not.toContain('80MM');

  const garment = await BookingGarment.findOne({ where: { bookingId: id } });
  expect((await call('owner', 'post', `/admin/bookings/${id}/reopen-pricing`, { reason: 'Weighed again' })).status).toBeLessThan(300);
  const changed = await call('owner', 'patch', `/admin/garments/${garment.id}`, { kg: 3.25 });
  expect(changed.status).toBe(200);
  await garment.reload();
  expect([Number(garment.kg), Number(garment.kgRate), Number(garment.price), Number(garment.lineTotal)]).toEqual([3.25, 60, 195, 195]);
  expect((await call('owner', 'post', `/admin/bookings/${id}/finalize-pricing`, {})).status).toBeLessThan(300);
  const later = await request(app).get(pathOf(invoiceUrl));
  expect(later.text).toContain('3.25 kg');
  expect(later.text).not.toContain('2.5 kg');
});

test('a link can not be guessed or changed, and a cancelled invoice is not shown', async () => {
  const id = (await order([bag()])).body.data.booking.id;
  const url = pathOf((await call('owner', 'get', `/bookings/${id}`)).body.data.invoiceUrl);
  const other = (await order([bag()])).body.data.booking;
  for (const bad of [`${url.slice(0, -1)}${url.endsWith('0') ? '1' : '0'}`, url.replace(/invoice\/.*-/, `invoice/${other.orderNumber}-`), '/invoice/x', '/invoice/%00-00000000', '/api/v1/invoice/x', '/api/v1/invoice/%00-0']) {
    expect((await request(app).get(bad)).status).toBe(404);
  }
  await Invoice.update({ status: 'cancelled' }, { where: { bookingId: id } });
  expect((await request(app).get(url)).status).toBe(404);
});

test('a pickup billed by weight', async () => {
  const b = await Booking.create({ orderNumber: `K${RUN}`, locationId: store.id, orderType: 'online', orderSource: 'pickup', bookingType: 'bulk_pickup', status: 'picked_up', paymentMethod: 'cod', paymentStatus: 'pending', subtotal: 0, total: 0, customerName: 'P', customerPhone: phone() });
  const bill = (items) => call('owner', 'put', `/admin/bookings/${b.id}/bill`, { items });
  expect((await bill([{ itemId: wash.id, quantity: 1 }])).status).toBe(422);
  expect((await bill([{ itemId: wash.id, quantity: 2, kg: 1.2 }])).status).toBe(422);
  const res = await bill([{ itemId: wash.id, quantity: 1, kg: 1.2 }, { itemId: shirt.id, quantity: 2 }]);
  expect(res.status).toBe(200);
  expect(res.body.data.subtotal).toBe(152);
  const lines = await BookingItem.findAll({ where: { bookingId: b.id }, order: [['price', 'DESC']] });
  expect(lines.map(l => [Number(l.price), l.kg && Number(l.kg)])).toEqual([[72, 1.2], [40, null]]);
  // Split into garments: the weight and its price go along
  expect((await call('owner', 'post', `/admin/bookings/${b.id}/garments/expand`, {})).status).toBeLessThan(300);
  const g = await BookingGarment.findOne({ where: { bookingId: b.id, itemId: wash.id } });
  expect([Number(g.kg), Number(g.kgRate), Number(g.price)]).toEqual([1.2, 60, 72]);
});

test('how many clothes are in the weight, on the bill, the order and the invoice', async () => {
  const res = await order([bag({ pieces: 9 }), { itemId: shirt.id, name: shirt.name, price: 40 }], { paymentMethod: 'wallet', paymentStatus: 'pending' });
  expect(res.status).toBe(201);
  const { booking, garments, invoiceId } = res.body.data;
  expect(garments[0].pieces).toBe(9);
  expect(booking.items.map(i => i.pieces).sort()).toEqual([9, null].sort());
  const issued = await Invoice.findByPk(invoiceId);
  expect(issued.lines[0].pieces).toBe(9);
  expect(issued.totalGarments).toBe(10);
  const url = pathOf((await call('owner', 'get', `/bookings/${booking.id}`)).body.data.invoiceUrl);
  expect((await request(app).get(url)).text).toContain('(9 clothes)');

  for (const wrong of [0.5, -1, 1001, 'many', true]) expect((await order([bag({ pieces: wrong })])).status).toBe(422);
  expect((await order([bag({ pieces: '' })])).status).toBe(201);

  // Changed on the order: only while its pricing is open, and the invoice follows
  expect((await call('owner', 'patch', `/admin/garments/${garments[0].id}`, { pieces: 8 })).status).toBe(409);
  expect((await call('owner', 'post', `/admin/bookings/${booking.id}/reopen-pricing`, { reason: 'Counted again' })).status).toBeLessThan(300);
  expect((await call('owner', 'patch', `/admin/garments/${garments[0].id}`, { kg: 2 })).status).toBe(200);
  expect((await BookingGarment.findByPk(garments[0].id)).pieces).toBe(9); // another weight keeps the count
  expect((await call('owner', 'patch', `/admin/garments/${garments[0].id}`, { pieces: 8 })).status).toBe(200);
  expect((await call('owner', 'post', `/admin/bookings/${booking.id}/finalize-pricing`, {})).status).toBeLessThan(300);
  expect((await request(app).get(url)).text).toContain('(8 clothes)');
});

test('the payment QR code is on every invoice that still has something to pay, also those issued before it', async () => {
  const link = async (body) => pathOf((await call('owner', 'get', `/bookings/${(await order([bag()], body)).body.data.booking.id}`)).body.data.invoiceUrl);
  const open = await link({ paymentMethod: 'wallet', paymentStatus: 'pending' });
  const paid = await link();
  expect((await request(app).get(open)).text).not.toContain('Scan to pay');
  const before = (await call('owner', 'get', '/admin/invoice-settings')).body.data.global;
  try {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const { url, path: file } = (await call('owner', 'post', '/admin/invoice-settings/upload', { kind: 'paymentQr', image: png })).body.data;
    require('fs').rmSync(require('../../src/services/upload.service').uploadedFilePath(file));
    expect((await call('owner', 'put', '/admin/invoice-settings', { settings: { paymentQrUrl: url, paymentId: 'shop@examplebank' } })).status).toBe(200);
    const page = (await request(app).get(open)).text;
    expect(page).toContain('Scan to pay via UPI');
    expect(page).toContain('shop@examplebank');
    expect(page).toContain(url);
    expect((await request(app).get(paid)).text).not.toContain('Scan to pay');
    await call('owner', 'put', '/admin/invoice-settings', { settings: { show: { paymentQr: false } } });
    expect((await request(app).get(open)).text).not.toContain('Scan to pay');
  } finally {
    await call('owner', 'put', '/admin/invoice-settings', { reset: true });
    if (Object.keys(before).length) await call('owner', 'put', '/admin/invoice-settings', { settings: before });
  }
});
