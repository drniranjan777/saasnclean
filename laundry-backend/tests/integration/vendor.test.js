/**
 * Marketplace Phase 1 (vendor/tenant foundation) acceptance tests.
 *
 * Runs against the development database through the real Express app (supertest).
 * Every row it creates belongs to two throw-away vendors and their throw-away
 * stores/orders, and is deleted in afterAll. Existing data is only read.
 *
 *   npx jest tests/integration/vendor.test.js --runInBand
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

const auth = (token, vendorId) => {
  const h = { Authorization: `Bearer ${token}` };
  if (vendorId) h['X-Vendor-Id'] = vendorId;
  return h;
};
const as = (token, vendorId) => ({
  get: (p) => request(app).get(API + p).set(auth(token, vendorId)),
  post: (p, b) => request(app).post(API + p).set(auth(token, vendorId)).send(b || {}),
  put: (p, b) => request(app).put(API + p).set(auth(token, vendorId)).send(b || {}),
});

let admin; let adminToken;
let vendorA; let vendorB; let storeA; let storeB; let orderA;
const created = { vendors: [], locations: [], bookings: [] };

beforeAll(async () => {
  admin = await User.findOne({ where: { role: { [require('sequelize').Op.in]: ['admin', 'super_admin'] }, isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: admin.role });
});

afterAll(async () => {
  // Orders → stores → vendors (locations.vendor_id is ON DELETE RESTRICT).
  if (created.bookings.length) await Booking.destroy({ where: { id: created.bookings } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('Migration backfill', () => {
  it('creates the default vendor and maps all existing stores and orders to it', async () => {
    const def = await Vendor.findOne({ where: { code: 'NCLEAN' } });
    expect(def).toBeTruthy();
    expect(def.status).toBe('active');

    const orphanStores = await Location.count({ where: { vendorId: null } });
    expect(orphanStores).toBe(0);

    const orphanOrders = await Booking.count({
      where: { vendorId: null, locationId: { [require('sequelize').Op.ne]: null } },
    });
    expect(orphanOrders).toBe(0);
  });
});

describe('Super-admin vendor onboarding', () => {
  it('creates two vendors, lists them, and reports counts', async () => {
    const a = await as(adminToken).post('/admin/vendors', { name: `Vendor A ${RUN}`, code: `VA${RUN}`, status: 'active', commissionPercent: 15 });
    expect(a.status).toBe(201);
    vendorA = a.body.data.id; created.vendors.push(vendorA);
    expect(a.body.data.counts).toEqual({ stores: 0, orders: 0, staff: 0 });

    const b = await as(adminToken).post('/admin/vendors', { name: `Vendor B ${RUN}`, code: `VB${RUN}`, status: 'active' });
    expect(b.status).toBe(201);
    vendorB = b.body.data.id; created.vendors.push(vendorB);

    const list = await as(adminToken).get('/admin/vendors');
    expect(list.status).toBe(200);
    const codes = list.body.data.map((v) => v.code);
    expect(codes).toContain(`VA${RUN}`);
    expect(codes).toContain(`VB${RUN}`);
    expect(codes).toContain('NCLEAN');
  });

  it('rejects the reserved default code and duplicate codes', async () => {
    const reserved = await as(adminToken).post('/admin/vendors', { name: 'X', code: 'NCLEAN' });
    expect(reserved.status).toBe(409);
    const dup = await as(adminToken).post('/admin/vendors', { name: 'X', code: `VA${RUN}` });
    expect(dup.status).toBe(409);
  });

  it('updates a vendor (suspend, commission)', async () => {
    const res = await as(adminToken).put(`/admin/vendors/${vendorB}`, { status: 'suspended', commissionPercent: 20 });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('suspended');
    expect(Number(res.body.data.commissionPercent)).toBe(20);
  });
});

describe('Store ownership', () => {
  it('attaches a new store to the chosen vendor', async () => {
    const res = await as(adminToken).post('/admin/locations', { name: `Store A ${RUN}`, code: `SA${RUN}`, invoicePrefix: `SA${RUN}`, vendorId: vendorA });
    expect(res.status).toBe(201);
    storeA = res.body.data.id; created.locations.push(storeA);
    const loc = await Location.findByPk(storeA);
    expect(loc.vendorId).toBe(vendorA);
  });

  it('attaches a store created with no vendor to the default vendor (model hook)', async () => {
    const res = await as(adminToken).post('/admin/locations', { name: `Store Def ${RUN}`, code: `SD${RUN}`, invoicePrefix: `SD${RUN}` });
    expect(res.status).toBe(201);
    const id = res.body.data.id; created.locations.push(id);
    const def = await Vendor.findOne({ where: { code: 'NCLEAN' } });
    const loc = await Location.findByPk(id);
    expect(loc.vendorId).toBe(def.id);
  });

  it('derives an order vendor from its store (model hook)', async () => {
    const booking = await Booking.create({
      orderNumber: await generateOrderNumber(), locationId: storeA,
      customerName: 'VTest', customerPhone: '9000000000', paymentMethod: 'cod', paymentStatus: 'pending',
    });
    created.bookings.push(booking.id); orderA = booking.id;
    expect(booking.vendorId).toBe(vendorA);
  });
});

describe('Vendor scoping (platform-admin X-Vendor-Id switcher)', () => {
  beforeAll(async () => {
    const res = await as(adminToken).post('/admin/locations', { name: `Store B ${RUN}`, code: `SB${RUN}`, invoicePrefix: `SB${RUN}`, vendorId: vendorB });
    storeB = res.body.data.id; created.locations.push(storeB);
  });

  it('lists all stores with no vendor picked', async () => {
    const res = await as(adminToken).get('/admin/locations');
    expect(res.status).toBe(200);
    const ids = res.body.data.map((l) => l.id);
    expect(ids).toEqual(expect.arrayContaining([storeA, storeB]));
  });

  it('filters stores to the picked vendor', async () => {
    const res = await as(adminToken, vendorA).get('/admin/locations');
    expect(res.status).toBe(200);
    const ids = res.body.data.map((l) => l.id);
    expect(ids).toContain(storeA);
    expect(ids).not.toContain(storeB);
  });

  it('blocks editing a store that belongs to another vendor', async () => {
    const res = await as(adminToken, vendorB).put(`/admin/locations/${storeA}`, { name: 'Hijack' });
    expect(res.status).toBe(403);
    const loc = await Location.findByPk(storeA);
    expect(loc.name).not.toBe('Hijack');
  });

  it('allows editing a store that belongs to the picked vendor', async () => {
    const res = await as(adminToken, vendorA).put(`/admin/locations/${storeA}`, { name: `Store A ${RUN} v2` });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe(`Store A ${RUN} v2`);
  });
});
