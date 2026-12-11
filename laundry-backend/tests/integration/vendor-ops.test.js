/**
 * MV-1 — merchant operations (Order Status, Delivery Boys, Receiving) tenant scoping.
 *
 * Proves the reused admin operations controllers, mounted under /vendor, are bounded to the
 * caller's own stores: a merchant lists/acts on only their own orders and drivers, and cannot
 * touch another vendor's booking or create a driver at another vendor's store.
 *
 *   npx jest tests/integration/vendor-ops.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, Booking } = require('../../src/models');
const BookingEvent = require('../../src/models/booking-event.model');
const { generateOrderNumber } = require('../../src/utils/helpers');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
});
const bodyHas = (res, id) => JSON.stringify(res.body).includes(id);

let vendorA; let vendorB; let storeA; let storeB; let tokenA; let tokenB; let orderA; let orderB; let driverAId;
const created = { bookings: [], users: [], locations: [], vendors: [] };

beforeAll(async () => {
  const a = await Vendor.create({ name: `Ops A ${RUN}`, code: `OA${RUN}`, status: 'active' });
  const b = await Vendor.create({ name: `Ops B ${RUN}`, code: `OB${RUN}`, status: 'active' });
  vendorA = a.id; vendorB = b.id; created.vendors.push(vendorA, vendorB);

  const sa = await Location.create({ name: `Ops Store A ${RUN}`, code: `OSA${RUN}`, invoicePrefix: `OSA${RUN}`, vendorId: vendorA });
  const sb = await Location.create({ name: `Ops Store B ${RUN}`, code: `OSB${RUN}`, invoicePrefix: `OSB${RUN}`, vendorId: vendorB });
  storeA = sa.id; storeB = sb.id; created.locations.push(storeA, storeB);

  const ownerA = await User.create({ name: `Ops OA ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorA, isActive: true, isVerified: true });
  const ownerB = await User.create({ name: `Ops OB ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorB, isActive: true, isVerified: true });
  created.users.push(ownerA.id, ownerB.id);
  tokenA = generateToken({ id: ownerA.id, role: 'vendor' });
  tokenB = generateToken({ id: ownerB.id, role: 'vendor' });

  const ba = await Booking.create({ orderNumber: await generateOrderNumber(), locationId: storeA, customerName: 'OpsCustA', customerPhone: '9000000001', paymentMethod: 'cod', paymentStatus: 'paid', status: 'out_for_delivery' });
  const bb = await Booking.create({ orderNumber: await generateOrderNumber(), locationId: storeB, customerName: 'OpsCustB', customerPhone: '9000000002', paymentMethod: 'cod', paymentStatus: 'paid', status: 'out_for_delivery' });
  orderA = ba.id; orderB = bb.id; created.bookings.push(orderA, orderB);
});

afterAll(async () => {
  if (created.bookings.length) await BookingEvent.destroy({ where: { bookingId: created.bookings } });
  if (created.bookings.length) await Booking.destroy({ where: { id: created.bookings } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('Order Status board is scoped', () => {
  it('/vendor/bookings lists own orders only', async () => {
    const res = await as(tokenA).get('/vendor/bookings');
    expect(res.status).toBe(200);
    expect(bodyHas(res, orderA)).toBe(true);
    expect(bodyHas(res, orderB)).toBe(false);
  });

  it('/vendor/bookings/status-counts responds for the merchant', async () => {
    const res = await as(tokenA).get('/vendor/bookings/status-counts');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('counts');
  });
});

describe('Delivery Boys are scoped to the merchant\'s stores', () => {
  it('creates a delivery boy at the merchant\'s own store', async () => {
    const res = await as(tokenA).post('/vendor/delivery-boys', { name: `Rider A ${RUN}`, phone: mobile(), locationId: storeA });
    expect(res.status).toBe(201);
    driverAId = res.body.data.id; created.users.push(driverAId);
  });

  it('refuses to create a delivery boy at another vendor\'s store (403)', async () => {
    const res = await as(tokenA).post('/vendor/delivery-boys', { name: `Rider X ${RUN}`, phone: mobile(), locationId: storeB });
    expect(res.status).toBe(403);
  });

  it('lists own delivery boys only', async () => {
    const a = await as(tokenA).get('/vendor/delivery-boys');
    expect(a.status).toBe(200);
    expect(bodyHas(a, driverAId)).toBe(true);
    const b = await as(tokenB).get('/vendor/delivery-boys');
    expect(bodyHas(b, driverAId)).toBe(false);
  });
});

describe('a merchant cannot act on another vendor\'s order', () => {
  it('blocks assigning a driver to another vendor\'s booking (404)', async () => {
    const res = await as(tokenA).post(`/vendor/bookings/${orderB}/assign-driver`, { driverId: driverAId });
    expect(res.status).toBe(404);
  });

  it('blocks delivering another vendor\'s booking (404)', async () => {
    const res = await as(tokenA).post(`/vendor/bookings/${orderB}/deliver`, { receiverName: 'Hijacker' });
    expect(res.status).toBe(404);
  });

  it('delivers the merchant\'s own out-for-delivery order', async () => {
    const res = await as(tokenA).post(`/vendor/bookings/${orderA}/deliver`, { receiverName: 'Real Customer' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('delivered');
  });
});
