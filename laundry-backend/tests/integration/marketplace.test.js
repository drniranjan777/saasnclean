/**
 * Marketplace Phase 2 (discovery, storefront, store favourites, vendor coupons,
 * ranking weights) acceptance tests.
 *
 * Runs against the development database through the real Express app (supertest).
 * Every row it creates belongs to throw-away vendors/stores/users and is deleted in
 * afterAll. Existing data is only read.
 *
 *   npx jest tests/integration/marketplace.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, FavoriteStore } = require('../../src/models');
const { PromoCode } = require('../../src/models/promocode.model');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const auth = (token) => ({ Authorization: `Bearer ${token}` });
const as = (token) => ({
  get: (p) => request(app).get(API + p).set(token ? auth(token) : {}),
  post: (p, b) => request(app).post(API + p).set(token ? auth(token) : {}).send(b || {}),
  put: (p, b) => request(app).put(API + p).set(token ? auth(token) : {}).send(b || {}),
  del: (p) => request(app).delete(API + p).set(token ? auth(token) : {}),
});

// Always-open hours, so isOpen is deterministic.
const ALL_DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  .reduce((h, d) => ({ ...h, [d]: { open: '00:00', close: '23:59' } }), {});

const ORIGIN = { lat: 17.4, lng: 78.4 };

let admin; let adminToken; let customer; let customerToken;
let vendorA; let vendorB; let vendorSuspended;
let storeNear; let storeFar; let storeOutside; let storeB; let storeHidden;
const created = { vendors: [], locations: [], promos: [], users: [] };

const mkVendor = async (fields) => {
  const v = await Vendor.create({ code: `MV${RUN}${crypto.randomInt(100, 999)}`, status: 'active', isActive: true, ...fields });
  created.vendors.push(v.id); return v;
};
const mkStore = async (fields) => {
  const s = await Location.create({ code: `MS${crypto.randomInt(100000, 999999)}`, invoicePrefix: `MS${crypto.randomInt(100000, 999999)}`, isActive: true, ...fields });
  created.locations.push(s.id); return s;
};

beforeAll(async () => {
  admin = await User.findOne({ where: { role: { [require('sequelize').Op.in]: ['admin', 'super_admin'] }, isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: admin.role });
  customer = await User.create({ phone: phone(), role: 'customer', name: 'MP Tester', isVerified: true, isProfileComplete: true });
  created.users.push(customer.id);
  customerToken = generateToken({ id: customer.id, role: 'customer' });

  vendorA = await mkVendor({ name: `MP Vendor A ${RUN}` });
  vendorB = await mkVendor({ name: `MP Vendor B ${RUN}` });
  vendorSuspended = await mkVendor({ name: `MP Vendor S ${RUN}`, status: 'suspended' });

  // ~1.5 km from origin, no radius limit, always open.
  storeNear = await mkStore({ name: `MP Near ${RUN}`, vendorId: vendorA.id, latitude: 17.41, longitude: 78.41, hours: ALL_DAY });
  // ~30 km from origin, no radius limit.
  storeFar = await mkStore({ name: `MP Far ${RUN}`, vendorId: vendorA.id, latitude: 17.6, longitude: 78.6 });
  // ~30 km away but only serves 2 km → excluded for this origin.
  storeOutside = await mkStore({ name: `MP Outside ${RUN}`, vendorId: vendorA.id, latitude: 17.6, longitude: 78.6, serviceRadiusKm: 2 });
  // Vendor B's store (for coupon scoping).
  storeB = await mkStore({ name: `MP StoreB ${RUN}`, vendorId: vendorB.id, latitude: 17.42, longitude: 78.42 });
  // Suspended vendor's store → hidden from the marketplace.
  storeHidden = await mkStore({ name: `MP Hidden ${RUN}`, vendorId: vendorSuspended.id, latitude: 17.4, longitude: 78.4 });
});

afterAll(async () => {
  if (created.promos.length) await PromoCode.destroy({ where: { id: created.promos } });
  await FavoriteStore.destroy({ where: { userId: customer.id } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
});

describe('Discovery', () => {
  it('returns nearby active stores and excludes out-of-radius and suspended-vendor stores', async () => {
    const res = await as(customerToken).get(`/stores/discover?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}&limit=100`);
    expect(res.status).toBe(200);
    const ids = res.body.data.map((s) => s.id);
    expect(ids).toContain(storeNear.id);
    expect(ids).toContain(storeFar.id);
    expect(ids).not.toContain(storeOutside.id);   // outside its 2 km service radius
    expect(ids).not.toContain(storeHidden.id);    // suspended vendor
  });

  it('ranks a nearer store above a farther one', async () => {
    const res = await as(customerToken).get(`/stores/discover?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}&limit=100`);
    const ids = res.body.data.map((s) => s.id);
    expect(ids.indexOf(storeNear.id)).toBeLessThan(ids.indexOf(storeFar.id));
    const near = res.body.data.find((s) => s.id === storeNear.id);
    expect(near.distanceKm).toBeGreaterThan(0);
    expect(near.distanceKm).toBeLessThan(5);
  });
});

describe('Search', () => {
  it('finds a store by name', async () => {
    const res = await as().get(`/stores/search?q=MP Near ${RUN}`);
    expect(res.status).toBe(200);
    expect(res.body.data.stores.map((s) => s.id)).toContain(storeNear.id);
  });
  it('rejects a too-short query', async () => {
    const res = await as().get('/stores/search?q=a');
    expect(res.status).toBe(422);
  });
});

describe('Storefront', () => {
  it('returns branding, hours/open, rating, categories, services and offers', async () => {
    const res = await as(customerToken).get(`/stores/${storeNear.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(storeNear.id);
    expect(res.body.data.vendor.id).toBe(vendorA.id);
    expect(res.body.data.isOpen).toBe(true);
    expect(res.body.data.rating).toHaveProperty('average');
    expect(Array.isArray(res.body.data.categories)).toBe(true);
    expect(Array.isArray(res.body.data.offers)).toBe(true);
  });
  it('404s for a suspended vendor store', async () => {
    const res = await as(customerToken).get(`/stores/${storeHidden.id}`);
    expect(res.status).toBe(404);
  });
});

describe('Store favourites', () => {
  it('adds, lists and removes a favourite store', async () => {
    const add = await as(customerToken).post(`/stores/${storeNear.id}/favorite`);
    expect(add.status).toBe(201);

    const list = await as(customerToken).get('/stores/favorites');
    expect(list.status).toBe(200);
    expect(list.body.data.map((s) => s.id)).toContain(storeNear.id);
    expect(list.body.data.find((s) => s.id === storeNear.id).isFavorite).toBe(true);

    const detail = await as(customerToken).get(`/stores/${storeNear.id}`);
    expect(detail.body.data.isFavorite).toBe(true);

    const del = await as(customerToken).del(`/stores/${storeNear.id}/favorite`);
    expect(del.status).toBe(200);
    const after = await as(customerToken).get('/stores/favorites');
    expect(after.body.data.map((s) => s.id)).not.toContain(storeNear.id);
  });
});

describe('Vendor-scoped coupons', () => {
  let globalPromo; let vendorAPromo;
  beforeAll(async () => {
    const now = new Date();
    const until = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    globalPromo = await PromoCode.create({ code: `GLOB${RUN}`, title: 'Global', discountType: 'flat', discountValue: 50, minOrderAmount: 0, validFrom: now, validUntil: until, vendorId: null });
    vendorAPromo = await PromoCode.create({ code: `VA${RUN}`, title: 'Vendor A only', discountType: 'flat', discountValue: 50, minOrderAmount: 0, validFrom: now, validUntil: until, vendorId: vendorA.id });
    created.promos.push(globalPromo.id, vendorAPromo.id);
  });

  it('applies a global coupon at any store', async () => {
    const res = await as(customerToken).post('/promocodes/apply', { code: `GLOB${RUN}`, orderAmount: 500, storeId: storeB.id });
    expect(res.status).toBe(200);
    expect(res.body.data.discount).toBe(50);
  });

  it("applies a vendor's coupon at that vendor's store", async () => {
    const res = await as(customerToken).post('/promocodes/apply', { code: `VA${RUN}`, orderAmount: 500, storeId: storeNear.id });
    expect(res.status).toBe(200);
    expect(res.body.data.discount).toBe(50);
  });

  it("rejects a vendor's coupon at another vendor's store", async () => {
    const res = await as(customerToken).post('/promocodes/apply', { code: `VA${RUN}`, orderAmount: 500, storeId: storeB.id });
    expect(res.status).toBe(400);
  });

  it('lists global codes by default and includes a vendor code only when scoped', async () => {
    const plain = await as(customerToken).get('/promocodes');
    expect(plain.body.data.map((p) => p.code)).toContain(`GLOB${RUN}`);
    expect(plain.body.data.map((p) => p.code)).not.toContain(`VA${RUN}`);

    const scoped = await as(customerToken).get(`/promocodes?vendorId=${vendorA.id}`);
    expect(scoped.body.data.map((p) => p.code)).toContain(`VA${RUN}`);
  });
});

describe('Ranking weights (super admin)', () => {
  it('reads and updates the configurable weights', async () => {
    const get = await as(adminToken).get('/admin/marketplace/ranking-weights');
    expect(get.status).toBe(200);
    expect(get.body.data.weights).toHaveProperty('distance');

    const put = await as(adminToken).put('/admin/marketplace/ranking-weights', { distance: 0.6 });
    expect(put.status).toBe(200);
    expect(Number(put.body.data.weights.distance)).toBe(0.6);

    // restore the default so other suites are unaffected
    await as(adminToken).put('/admin/marketplace/ranking-weights', { distance: 0.45 });
  });
});
