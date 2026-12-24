/**
 * The five-tab Orders board:
 * - the Delivered tab's ?finishedFrom= / ?finishedTo= (the day it was handed over, not the order date)
 * - ?due=today|late and the same figures in GET /admin/bookings/status-counts
 * - PATCH /admin/bookings/:id/process-step, for orders with and without garments, and readySince on ready cards
 * - out for pickup (store and pickup boy), and how it is taken back
 * - POST /admin/bookings/:id/undo: only one's own last change, right after it, never a handover
 *
 * Creates a throw-away store with staff and orders, deleted in afterAll.
 *
 *   npx jest tests/integration/order-board.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, Booking } = require('../../src/models');
const { BookingGarment } = require('../../src/models/billing.model');
const BookingEvent = require('../../src/models/booking-event.model');
const { customerTimeline } = require('../../src/controllers/booking-event.controller');
const { TIME_ZONE } = require('../../src/config/store-time');

jest.setTimeout(60000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const DAY = 24 * 60 * 60 * 1000;
const day = (shift = 0) => new Date(Date.now() + shift * DAY).toLocaleDateString('en-CA', { timeZone: TIME_ZONE });

let boys; let store; let otherStore; let owner; const token = {}; const made = [];
const call = (method, path, { as = 'counter_staff', body, query } = {}) => {
  const r = request(app)[method](`${API}${path}`).set('Authorization', `Bearer ${token[as]}`).set('X-Location-Id', store.id);
  if (query) r.query(query);
  return body ? r.send(body) : r;
};
const order = async (key, fields = {}) => {
  const b = await Booking.create({
    orderNumber: `B${RUN}-${key}`, orderType: 'offline', locationId: store.id, paymentMethod: 'cod', paymentStatus: 'pending',
    status: 'in_process', customerName: `Board ${RUN}`, subtotal: 100, total: 100, ...fields,
  });
  made.push(b.id);
  return b;
};
const garment = (b, n, status) => BookingGarment.create({ bookingId: b.id, sequence: n, tagNumber: `T${RUN}${b.orderNumber.split('-')[1]}${n}`, name: 'Shirt', price: 10, status });
const move = (b, status, as) => call('patch', `/bookings/${b.id}/status`, { as, body: { status } });
const step = (b, s, as = 'workshop_staff') => call('patch', `/admin/bookings/${b.id}/process-step`, { as, body: { step: s } });
const undo = (b, eventId, as = 'workshop_staff') => call('post', `/admin/bookings/${b.id}/undo`, { as, body: { eventId } });
const list = async (query) => {
  const res = await call('get', '/bookings', { query: { limit: 100, ...query } });
  expect(res.status).toBe(200);
  return res.body.data.bookings;
};
const keys = async (query) => (await list(query)).map(b => b.orderNumber.split('-')[1]).sort();
const card = async (b) => (await list({ search: b.orderNumber }))[0];
const garmentStatuses = async (b) => (await BookingGarment.findAll({ where: { bookingId: b.id }, order: [['tagNumber', 'ASC']] })).map(g => g.status);

beforeAll(async () => {
  owner = await User.findOne({ where: { role: 'admin', isActive: true } });
  token.admin = generateToken({ id: owner.id, role: 'admin' });
  const newStore = (p) => Location.create({ name: `Board ${p}${RUN}`, code: `${p}${RUN}`, invoicePrefix: `${p}${RUN}`, pincode: `9${crypto.randomInt(10000, 99999)}`, city: 'Hyderabad', state: 'Telangana', isActive: true });
  store = await newStore('X');
  otherStore = await newStore('Y');
  const staff = async (key, role, locationId) => {
    const u = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, role, name: `${key} ${RUN}`, locationId, isVerified: true });
    token[key] = generateToken({ id: u.id, role });
  };
  await staff('counter_staff', 'counter_staff', store.id);
  await staff('workshop_staff', 'workshop_staff', store.id);
  boys = await Promise.all([1, 2].map(n => User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, role: 'driver', name: `Boy ${n} ${RUN}`, locationId: store.id, isVerified: true })));
  await staff('outsider', 'workshop_staff', otherStore.id);
});

afterAll(async () => {
  await BookingGarment.destroy({ where: { bookingId: made } });
  await BookingEvent.destroy({ where: { bookingId: made } });
  await Booking.destroy({ where: { id: made } });
  await User.destroy({ where: { locationId: [store.id, otherStore.id] } });
  await Location.destroy({ where: { id: [store.id, otherStore.id] } });
  await sequelize.close();
});

describe('Delivered tab', () => {
  it('lists orders by the day they were handed over', async () => {
    await order('D0', { status: 'delivered', deliveredAt: new Date() });
    await order('C0', { status: 'collected', collectedAt: new Date() });
    await order('D1', { status: 'delivered', deliveredAt: new Date(Date.now() - DAY) });
    await order('D9', { status: 'delivered', deliveredAt: new Date(Date.now() - 9 * DAY) });
    const status = 'delivered,collected';
    expect(await keys({ status, finishedFrom: day(), finishedTo: day() })).toEqual(['C0', 'D0']);
    expect(await keys({ status, finishedFrom: day(-1), finishedTo: day(-1) })).toEqual(['D1']);
    expect(await keys({ status, finishedFrom: day(-6), finishedTo: day() })).toEqual(['C0', 'D0', 'D1']);
    expect((await call('get', '/bookings', { query: { finishedFrom: 'today' } })).status).toBe(422);
  });
});

describe('Due today and Late', () => {
  it('uses the date the card shows, and the counts agree with the lists', async () => {
    await order('T', { estimatedDeliveryDate: day() });
    await order('TM', { estimatedDeliveryDate: day(), dueTime: '00:00' }); // today, its time has passed
    await order('L', { status: 'ready', estimatedDeliveryDate: day(-2) });
    await order('N', { estimatedDeliveryDate: day(3) });
    // An app order waiting for its pickup: the pickup date counts, not the due date
    await order('P', { orderType: 'online', status: 'pickup_scheduled', pickupDate: day(), estimatedDeliveryDate: day(3) });
    await order('PL', { orderType: 'online', status: 'pickup_scheduled', pickupDate: day(-1), estimatedDeliveryDate: day(3) });
    await order('FL', { status: 'delivered', deliveredAt: new Date(Date.now() - 20 * DAY), estimatedDeliveryDate: day(-21) }); // finished: never late
    expect(await keys({ due: 'today' })).toEqual(['P', 'T', 'TM']);
    const late = await keys({ due: 'late' });
    expect(late.filter(k => k !== 'TM')).toEqual(['L', 'PL']);
    expect(await keys({ due: 'late', status: 'ready' })).toEqual(['L']);
    expect((await call('get', '/bookings', { query: { due: 'soon' } })).status).toBe(422);

    const { due } = (await call('get', '/admin/bookings/status-counts', { query: { due: 'late' } })).body.data;
    expect(due.today).toMatchObject({ pickup_scheduled: 1, in_process: 2, ready: 0, delivered: 0 });
    expect(due.late).toMatchObject({ pickup_scheduled: 1, ready: 1, delivered: 0 });
    expect(Object.values(due.late).reduce((a, b) => a + b, 0)).toBe(late.length);
  });
});

describe('Cleaning steps', () => {
  it('keeps the step on the order when it has no garments, and starts again at the first step', async () => {
    const b = await order('S1', { status: 'picked_up' });
    expect((await step(b, 'cleaning')).status).toBe(409); // not started yet
    await move(b, 'in_process', 'workshop_staff');
    expect((await card(b)).processStage).toBeNull();
    const res = await step(b, 'ironing');
    expect(res.body.data).toMatchObject({ processStage: 'ironing', undoEventId: expect.any(String) });
    expect((await card(b)).processStage).toBe('ironing');
    expect((await step(b, 'ironing')).body.data.undoEventId).toBeNull(); // nothing changed
    expect((await step(b, 'boiling')).status).toBe(422);
    expect((await step(b, 'packing', 'outsider')).status).toBe(404);
    expect((await undo(b, res.body.data.undoEventId)).status).toBe(200);
    expect((await card(b)).processStage).toBeNull();
  });

  it('moves the garments: forward only those behind, back only those past the step; undo puts each one back', async () => {
    const b = await order('S2');
    await garment(b, 1, 'received'); await garment(b, 2, 'washing'); await garment(b, 3, 'quality_check'); await garment(b, 4, 'delivered');
    const forward = await step(b, 'ironing');
    expect(await garmentStatuses(b)).toEqual(['ironing', 'ironing', 'quality_check', 'delivered']);
    expect((await card(b)).processStage).toBe('ironing');
    expect((await undo(b, forward.body.data.undoEventId)).status).toBe(200);
    expect(await garmentStatuses(b)).toEqual(['received', 'washing', 'quality_check', 'delivered']);
    await step(b, 'packing');
    expect(await garmentStatuses(b)).toEqual(['packed', 'packed', 'quality_check', 'delivered']);
    await step(b, 'cleaning');
    expect(await garmentStatuses(b)).toEqual(['washing', 'washing', 'washing', 'delivered']);
    expect((await card(b)).processStage).toBe('cleaning');
  });
});

describe('Out for pickup', () => {
  const start = (b, as = 'counter_staff') => call('post', `/admin/bookings/${b.id}/start-pickup`, { as });
  const started = async (b) => (await Booking.findByPk(b.id)).pickupStartedAt;

  it('needs an accepted order with a pickup boy, and can be undone', async () => {
    const b = await order('R1', { orderType: 'online', status: 'confirmed', pickupDate: day() });
    expect((await start(b)).status).toBe(409);
    const accepted = await move(b, 'pickup_scheduled');
    expect(accepted.body.data.undoEventId).toBeTruthy(); // accepted without a pickup boy
    expect((await start(b)).body.message).toMatch(/pickup boy/);
    await call('post', `/admin/bookings/${b.id}/assign-driver`, { body: { driverId: boys[0].id } });
    expect((await start(b, 'workshop_staff')).status).toBe(403);
    const res = await start(b);
    expect(res.status).toBe(200);
    expect((await card(b)).pickupStartedAt).toBeTruthy();
    expect((await start(b)).body.data.undoEventId).toBeNull(); // already on the way
    expect((await undo(b, res.body.data.undoEventId, 'counter_staff')).status).toBe(200);
    expect(await started(b)).toBeNull();
  });

  it('ends when the pickup boy or the day changes, or the pickup fails', async () => {
    const b = await order('R2', { orderType: 'online', status: 'pickup_scheduled', pickupDate: day(), driverId: boys[0].id });
    const own = (path, body, i = 0) => request(app).post(`${API}/drivers/orders/${b.id}/${path}`).set('Authorization', `Bearer ${generateToken({ id: boys[i].id, role: 'driver' })}`).send(body);
    expect((await own('start-pickup', {}, 1)).status).toBe(404); // not his order
    expect((await own('start-pickup', {})).status).toBe(200);
    expect(await started(b)).toBeTruthy();
    await call('post', `/admin/bookings/${b.id}/assign-driver`, { body: { driverId: boys[1].id } });
    expect(await started(b)).toBeNull();
    await start(b);
    expect((await own('failed', { reason: 'Not at home' }, 1)).status).toBe(200);
    expect(await started(b)).toBeNull();
    await start(b);
    expect((await call('patch', `/admin/bookings/${b.id}/schedule`, { body: { pickupDate: day(1) } })).status).toBe(200);
    expect(await started(b)).toBeNull();
    await start(b);
    await move(b, 'picked_up');
    expect(await started(b)).toBeTruthy(); // kept as a record
  });

  it('counts store orders not started apart from new app orders', async () => {
    await order('CF', { status: 'confirmed', estimatedDeliveryDate: day(-4) });
    const { due } = (await call('get', '/admin/bookings/status-counts')).body.data;
    expect(due.late.confirmed_offline).toBe(1);
    expect(due.late.confirmed || 0).toBe(0);
  });
});

describe('Undo', () => {
  it('takes back one\'s own last move, without leaving it in the customer\'s timeline', async () => {
    const b = await order('U1');
    const moved = await move(b, 'ready', 'workshop_staff');
    expect((await card(b)).readySince).toBeTruthy();
    const id = moved.body.data.undoEventId;
    expect((await undo(b, id, 'counter_staff')).status).toBe(403); // someone else's
    expect((await undo(b, id)).body.data.status).toBe('in_process');
    expect((await undo(b, id)).status).toBe(409); // only once
    expect(await customerTimeline(b.id)).toEqual([]);
    const events = await BookingEvent.findAll({ where: { bookingId: b.id }, order: [['created_at', 'ASC']] });
    expect(events.map(e => e.type)).toEqual(['status', 'correction']);
    expect(events[1]).toMatchObject({ fromStatus: 'ready', toStatus: 'in_process', details: { undo: true } });
  });

  it('is refused once something else happened, after two minutes, for another order and for handovers', async () => {
    const b = await order('U2');
    const first = (await move(b, 'ready')).body.data.undoEventId;
    await move(b, 'ready_for_pickup');
    expect((await undo(b, first, 'counter_staff')).status).toBe(409);

    const c = await order('U3');
    const old = (await move(c, 'ready')).body.data.undoEventId;
    expect((await undo(b, old, 'counter_staff')).status).toBe(403);
    await sequelize.query('UPDATE booking_events SET created_at = created_at - INTERVAL \'3 minutes\' WHERE id = :old', { replacements: { old } });
    expect((await undo(c, old, 'counter_staff')).status).toBe(409);

    expect((await call('post', `/admin/bookings/${b.id}/collect`, { body: { collectedBy: 'Asha' } })).status).toBe(200);
    const handover = await BookingEvent.findOne({ where: { bookingId: b.id, toStatus: 'collected' } });
    expect((await undo(b, handover.id, 'counter_staff')).status).toBe(403);
    expect((await Booking.findByPk(b.id)).status).toBe('collected');
  });
});
