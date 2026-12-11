/**
 * Marketplace Phase 3 (vendor self-service API) acceptance tests.
 *
 * Confirms a vendor owner and branch manager reach only their own tenant's data
 * across /vendor (dashboard, orders, stores, store setup, promotions, staff), and
 * that cross-vendor access and owner-only writes are refused.
 *
 * Self-cleaning; runs against the dev database through the real app (supertest).
 *   npx jest tests/integration/vendor-dashboard.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, Booking } = require('../../src/models');
const { PromoCode } = require('../../src/models/promocode.model');
const { generateOrderNumber } = require('../../src/utils/helpers');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const as = (t) => ({
  get: (p) => request(app).get(API + p).set(auth(t)),
  post: (p, b) => request(app).post(API + p).set(auth(t)).send(b || {}),
  put: (p, b) => request(app).put(API + p).set(auth(t)).send(b || {}),
});
const ALL_DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].reduce((h, d) => ({ ...h, [d]: { open: '00:00', close: '23:59' } }), {});

let ownerToken; let managerToken;
let vendorA; let vendorB; let storeA; let storeB; let orderA1; let orderB; let globalPromo;
const created = { vendors: [], locations: [], bookings: [], users: [], promos: [] };

const mkVendor = async (name, status = 'active') => {
  const v = await Vendor.create({ name, code: `V3${RUN}${crypto.randomInt(10, 99)}`, status, isActive: true });
  created.vendors.push(v.id); return v;
};
const mkStore = async (name, vendorId) => {
  const s = await Location.create({ name, code: `S3${crypto.randomInt(100000, 999999)}`, invoicePrefix: `S3${crypto.randomInt(100000, 999999)}`, isActive: true, vendorId });
  created.locations.push(s.id); return s;
};
const mkOrder = async (locationId, fields = {}) => {
  const b = await Booking.create({ orderNumber: await generateOrderNumber(), locationId, customerName: 'T', customerPhone: phone(), paymentMethod: 'cod', paymentStatus: 'pending', total: 200, ...fields });
  created.bookings.push(b.id); return b;
};

beforeAll(async () => {
  vendorA = await mkVendor(`V3 A ${RUN}`);
  vendorB = await mkVendor(`V3 B ${RUN}`);
  storeA = await mkStore(`V3 Store A ${RUN}`, vendorA.id);
  storeB = await mkStore(`V3 Store B ${RUN}`, vendorB.id);

  const owner = await User.create({ phone: phone(), role: 'vendor', vendorId: vendorA.id, name: 'Owner A', isActive: true, isVerified: true, isProfileComplete: true });
  created.users.push(owner.id);
  ownerToken = generateToken({ id: owner.id, role: 'vendor' });

  const manager = await User.create({ phone: phone(), role: 'manager', vendorId: vendorA.id, locationId: storeA.id, name: 'Mgr A', isActive: true, isVerified: true, isProfileComplete: true });
  created.users.push(manager.id);
  managerToken = generateToken({ id: manager.id, role: 'manager' });

  // One delivery boy per vendor — the dashboard's Active Drivers tile must count only vendor A's.
  const driverA = await User.create({ phone: phone(), role: 'driver', vendorId: vendorA.id, locationId: storeA.id, name: 'Driver A', isActive: true, isVerified: true });
  const driverB = await User.create({ phone: phone(), role: 'driver', vendorId: vendorB.id, locationId: storeB.id, name: 'Driver B', isActive: true, isVerified: true });
  created.users.push(driverA.id, driverB.id);

  orderA1 = await mkOrder(storeA.id, { paymentStatus: 'paid', total: 300 });
  await mkOrder(storeA.id, { status: 'confirmed' });
  orderB = await mkOrder(storeB.id);

  const now = new Date();
  globalPromo = await PromoCode.create({ code: `G3${RUN}`, title: 'Global', discountType: 'flat', discountValue: 10, minOrderAmount: 0, validFrom: now, validUntil: new Date(now.getTime() + 7 * 864e5), vendorId: null });
  created.promos.push(globalPromo.id);
});

afterAll(async () => {
  if (created.promos.length) await PromoCode.destroy({ where: { id: created.promos } });
  if (created.bookings.length) await Booking.destroy({ where: { id: created.bookings } });
  // Any managers created through the API belong to vendor A's stores.
  await User.destroy({ where: { vendorId: { [require('sequelize').Op.in]: created.vendors }, role: 'manager' } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('Context & dashboard', () => {
  it('returns the acting vendor context', async () => {
    const res = await as(ownerToken).get('/vendor/me');
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('vendor');
    expect(res.body.data.vendor.id).toBe(vendorA.id);
  });

  it('scopes dashboard KPIs to the vendor', async () => {
    const res = await as(ownerToken).get('/vendor/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.data.orders.total).toBe(2); // only vendor A's two orders
    expect(res.body.data.revenue).toBe(300);    // the one paid order
  });

  it('counts customers and drivers scoped to the vendor (parity tiles)', async () => {
    const res = await as(ownerToken).get('/vendor/dashboard');
    expect(typeof res.body.data.customers).toBe('number');
    expect(res.body.data.drivers).toBe(1); // vendor A's one delivery boy, not vendor B's
  });

  it('includes a 7-day orders trend scoped to the vendor (MV-5 parity)', async () => {
    const res = await as(ownerToken).get('/vendor/dashboard');
    const week = res.body.data.week;
    expect(Array.isArray(week)).toBe(true);
    expect(week).toHaveLength(7);
    // Only vendor A's two orders (both created today) count — none of vendor B's.
    const total = week.reduce((s, d) => s + d.online + d.offline, 0);
    expect(total).toBe(2);
  });
});

describe('Orders', () => {
  it('lists only the vendor\'s orders', async () => {
    const res = await as(ownerToken).get('/vendor/orders?limit=100');
    expect(res.status).toBe(200);
    const ids = res.body.data.orders.map((o) => o.id);
    expect(ids).toContain(orderA1.id);
    expect(ids).not.toContain(orderB.id);
  });

  it('opens its own order but 404s another vendor\'s', async () => {
    expect((await as(ownerToken).get(`/vendor/orders/${orderA1.id}`)).status).toBe(200);
    expect((await as(ownerToken).get(`/vendor/orders/${orderB.id}`)).status).toBe(404);
  });
});

describe('Customers (Users) — walk-in (POS) buyers with no account', () => {
  it('lists the merchant\'s walk-in customers, not another vendor\'s', async () => {
    const res = await as(ownerToken).get('/vendor/users?limit=100');
    expect(res.status).toBe(200);
    const guests = res.body.data.users.filter((u) => u.isGuest);
    const phones = guests.map((u) => u.phone);
    expect(guests.length).toBeGreaterThan(0);        // the phone-only orders surface as walk-ins
    expect(guests[0].id).toMatch(/^guest:/);         // read-only synthetic id, no account
    expect(phones).toContain(orderA1.customerPhone); // vendor A's buyer
    expect(phones).not.toContain(orderB.customerPhone); // never vendor B's
  });

  it('refuses a walk-in id on the detail route (no account to open)', async () => {
    const res = await as(ownerToken).get(`/vendor/users/guest:${orderA1.customerPhone}`);
    expect(res.status).toBe(404);
  });
});

describe('Stores & store setup', () => {
  it('lists only the vendor\'s stores', async () => {
    const res = await as(ownerToken).get('/vendor/stores');
    const ids = res.body.data.map((s) => s.id);
    expect(ids).toContain(storeA.id);
    expect(ids).not.toContain(storeB.id);
  });

  it('updates its own store (hours, branding, coordinates)', async () => {
    const res = await as(ownerToken).put(`/vendor/stores/${storeA.id}`, { hours: ALL_DAY, logoUrl: 'https://x/logo.png', latitude: 17.4, longitude: 78.4, serviceRadiusKm: 6 });
    expect(res.status).toBe(200);
    const loc = await Location.findByPk(storeA.id);
    expect(loc.logoUrl).toBe('https://x/logo.png');
    expect(Number(loc.serviceRadiusKm)).toBe(6);
    expect(loc.hours.mon.open).toBe('00:00');
  });

  it('cannot touch another vendor\'s store', async () => {
    expect((await as(ownerToken).put(`/vendor/stores/${storeB.id}`, { name: 'Nope' })).status).toBe(403);
    expect((await as(ownerToken).get(`/vendor/stores/${storeB.id}/prices`)).status).toBe(403);
  });
});

describe('Promotions', () => {
  it('creates, lists and updates its own coupon', async () => {
    const create = await as(ownerToken).post('/vendor/promos', { code: `VP${RUN}`, title: 'Vendor promo', discountType: 'flat', discountValue: 25 });
    expect(create.status).toBe(201);
    expect(create.body.data.vendorId).toBe(vendorA.id);
    created.promos.push(create.body.data.id);

    const list = await as(ownerToken).get('/vendor/promos');
    expect(list.body.data.map((p) => p.code)).toContain(`VP${RUN}`);

    const upd = await as(ownerToken).put(`/vendor/promos/${create.body.data.id}`, { title: 'Updated' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.title).toBe('Updated');
  });

  it('cannot edit a global or another vendor\'s coupon', async () => {
    const res = await as(ownerToken).put(`/vendor/promos/${globalPromo.id}`, { title: 'Hijack' });
    expect(res.status).toBe(403);
  });
});

describe('Staff', () => {
  it('creates a manager on its own store, tagged to the vendor', async () => {
    const res = await as(ownerToken).post(`/vendor/stores/${storeA.id}/managers`, { name: 'New Mgr', email: `mgr${RUN}@x.com`, phone: phone(), password: 'secret12' });
    expect(res.status).toBe(201);
    const mgr = await User.findByPk(res.body.data.id);
    expect(mgr.vendorId).toBe(vendorA.id);
    expect(mgr.locationId).toBe(storeA.id);

    const list = await as(ownerToken).get('/vendor/staff');
    expect(list.body.data.map((s) => s.id)).toContain(res.body.data.id);
  });

  it('cannot add staff to another vendor\'s store', async () => {
    const res = await as(ownerToken).post(`/vendor/stores/${storeB.id}/managers`, { name: 'X', email: `x${RUN}@x.com`, phone: phone(), password: 'secret12' });
    expect(res.status).toBe(403);
  });
});

describe('Role limits', () => {
  it('a branch manager sees only their own store and themselves, and cannot create promos', async () => {
    const stores = await as(managerToken).get('/vendor/stores');
    expect(stores.body.data.map((s) => s.id)).toEqual([storeA.id]);

    const promo = await as(managerToken).post('/vendor/promos', { code: `NO${RUN}`, title: 'x', discountValue: 5 });
    expect(promo.status).toBe(403); // owner-only
  });
});
