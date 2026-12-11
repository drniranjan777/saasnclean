/**
 * MV-0 — merchant-panel tenant isolation.
 *
 * Proves a vendor owner, logged into the /vendor merchant panel, sees only their own
 * vendor's data and cannot reach another vendor's, and that the requireVendorScope
 * guardrail rejects a vendor account with no vendor link.
 *
 * Self-cleaning: every row belongs to two throw-away vendors, removed in afterAll.
 *
 *   npx jest tests/integration/vendor-isolation.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, Booking } = require('../../src/models');
const { generateOrderNumber } = require('../../src/utils/helpers');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
});
const bodyHas = (res, id) => JSON.stringify(res.body).includes(id);

let vendorA; let vendorB;
let ownerA; let ownerB; let orphanOwner;
let tokenA; let tokenB; let tokenOrphan;
let storeA; let storeB; let staffA; let staffB; let orderA; let orderB;

const created = { bookings: [], users: [], locations: [], vendors: [] };

beforeAll(async () => {
  const a = await Vendor.create({ name: `Iso A ${RUN}`, code: `IA${RUN}`, status: 'active' });
  const b = await Vendor.create({ name: `Iso B ${RUN}`, code: `IB${RUN}`, status: 'active' });
  vendorA = a.id; vendorB = b.id; created.vendors.push(vendorA, vendorB);

  const sa = await Location.create({ name: `Iso Store A ${RUN}`, code: `ISA${RUN}`, invoicePrefix: `ISA${RUN}`, vendorId: vendorA });
  const sb = await Location.create({ name: `Iso Store B ${RUN}`, code: `ISB${RUN}`, invoicePrefix: `ISB${RUN}`, vendorId: vendorB });
  storeA = sa.id; storeB = sb.id; created.locations.push(storeA, storeB);

  const mk = (suffix, role, vendorId, locationId) => User.create({
    name: `Iso ${suffix} ${RUN}`, phone: `9${RUN}${suffix}`.slice(0, 15),
    role, vendorId, locationId: locationId || null, isActive: true, isVerified: true,
  });
  ownerA = await mk('OA', 'vendor', vendorA);
  ownerB = await mk('OB', 'vendor', vendorB);
  staffA = await mk('MA', 'manager', vendorA, storeA);
  staffB = await mk('MB', 'manager', vendorB, storeB);
  orphanOwner = await mk('OX', 'vendor', null);
  created.users.push(ownerA.id, ownerB.id, staffA.id, staffB.id, orphanOwner.id);

  tokenA = generateToken({ id: ownerA.id, role: 'vendor' });
  tokenB = generateToken({ id: ownerB.id, role: 'vendor' });
  tokenOrphan = generateToken({ id: orphanOwner.id, role: 'vendor' });

  const ba = await Booking.create({ orderNumber: await generateOrderNumber(), locationId: storeA, customerName: 'IsoCustA', customerPhone: '9000000001', paymentMethod: 'cod', paymentStatus: 'pending' });
  const bb = await Booking.create({ orderNumber: await generateOrderNumber(), locationId: storeB, customerName: 'IsoCustB', customerPhone: '9000000002', paymentMethod: 'cod', paymentStatus: 'pending' });
  orderA = ba.id; orderB = bb.id; created.bookings.push(orderA, orderB);
});

afterAll(async () => {
  if (created.bookings.length) await Booking.destroy({ where: { id: created.bookings } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('requireVendorScope guardrail', () => {
  it('rejects a vendor account with no vendor link (403)', async () => {
    const res = await as(tokenOrphan).get('/vendor/me');
    expect(res.status).toBe(403);
  });
});

describe('merchant sees only their own vendor', () => {
  it('/vendor/me returns the caller\'s own vendor', async () => {
    const res = await as(tokenA).get('/vendor/me');
    expect(res.status).toBe(200);
    expect(res.body.data.vendor.id).toBe(vendorA);
  });

  it('/vendor/orders lists own orders, not another vendor\'s', async () => {
    const res = await as(tokenA).get('/vendor/orders');
    expect(res.status).toBe(200);
    expect(bodyHas(res, orderA)).toBe(true);
    expect(bodyHas(res, orderB)).toBe(false);
  });

  it('/vendor/stores lists own stores, not another vendor\'s', async () => {
    const res = await as(tokenA).get('/vendor/stores');
    expect(res.status).toBe(200);
    expect(bodyHas(res, storeA)).toBe(true);
    expect(bodyHas(res, storeB)).toBe(false);
  });

  it('/vendor/staff lists own staff, not another vendor\'s', async () => {
    const res = await as(tokenA).get('/vendor/staff');
    expect(res.status).toBe(200);
    expect(bodyHas(res, staffA.id)).toBe(true);
    expect(bodyHas(res, staffB.id)).toBe(false);
  });
});

describe('merchant cannot reach another vendor\'s row', () => {
  it('blocks reading another vendor\'s order detail', async () => {
    const res = await as(tokenA).get(`/vendor/orders/${orderB}`);
    expect([403, 404]).toContain(res.status);
  });

  it('is symmetric: vendor B cannot see vendor A\'s order', async () => {
    const res = await as(tokenB).get('/vendor/orders');
    expect(res.status).toBe(200);
    expect(bodyHas(res, orderB)).toBe(true);
    expect(bodyHas(res, orderA)).toBe(false);
  });
});
