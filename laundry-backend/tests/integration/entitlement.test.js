/**
 * SA-3 acceptance tests: plan entitlement enforcement — the entitlement service's resolve/usage
 * and the plan caps biting on the real vendor-facing create routes (stores, staff, promos) with
 * a 402 "upgrade" error, while an unlimited/untiered vendor is never blocked.
 *
 *   npx jest tests/integration/entitlement.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { User, Vendor } = require('../../src/models');
const { Location } = require('../../src/models/location.model');
const { PromoCode } = require('../../src/models/promocode.model');
const SaasPlan = require('../../src/models/saas-plan.model');
const VendorSubscription = require('../../src/models/vendor-subscription.model');
const entitlements = require('../../src/services/entitlement.service');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `1${crypto.randomInt(100000000, 999999999)}`;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
});

const created = { users: [], vendors: [], plans: [], locations: [], promos: [] };

// Build a vendor on a plan with the given limits, plus its owner login + token.
const makeVendor = async (limits, { internal = false } = {}) => {
  const v = await Vendor.create({ name: `EntV ${RUN}${crypto.randomBytes(2).toString('hex')}`, code: `EV${crypto.randomBytes(3).toString('hex').toUpperCase()}`, status: 'active', isActive: true });
  created.vendors.push(v.id);
  const plan = await SaasPlan.create({ name: `EntP ${RUN}`, code: `EP${crypto.randomBytes(3).toString('hex').toUpperCase()}`, commissionPercent: 10, limits, isInternal: internal, isPublic: !internal });
  created.plans.push(plan.id);
  await VendorSubscription.create({ vendorId: v.id, planId: plan.id, status: 'active', billingCycle: 'monthly', commissionPercentSnapshot: 10, limitsSnapshot: limits });
  const owner = await User.create({ name: `EntOwner ${RUN}`, email: `ento.${crypto.randomBytes(4).toString('hex')}@t.local`, phone: phone(), role: 'vendor', vendorId: v.id, isActive: true, isVerified: true, isProfileComplete: true });
  created.users.push(owner.id);
  return { vendor: v, plan, token: generateToken({ id: owner.id, role: 'vendor' }) };
};

afterAll(async () => {
  if (created.promos.length) await PromoCode.destroy({ where: { id: created.promos } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) {
    await Location.destroy({ where: { vendorId: created.vendors } });
    await PromoCode.destroy({ where: { vendorId: created.vendors } });
    await VendorSubscription.destroy({ where: { vendorId: created.vendors } });
  }
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.plans.length) await SaasPlan.destroy({ where: { id: created.plans } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('entitlement.service.resolve / usage', () => {
  it('treats a vendor with no subscription as unlimited', async () => {
    const v = await Vendor.create({ name: `NoSub ${RUN}`, code: `NS${crypto.randomBytes(3).toString('hex').toUpperCase()}`, status: 'active', isActive: true });
    created.vendors.push(v.id);
    const ent = await entitlements.resolve(v.id);
    expect(ent.unlimited).toBe(true);
    await expect(entitlements.assertCanAdd(v.id, 'maxStores')).resolves.toBeUndefined();
  });

  it('treats an internal plan as unlimited', async () => {
    const { vendor } = await makeVendor({ maxStores: 1 }, { internal: true });
    const ent = await entitlements.resolve(vendor.id);
    expect(ent.unlimited).toBe(true);
    await expect(entitlements.assertCanAdd(vendor.id, 'maxStores')).resolves.toBeUndefined();
  });

  it('reports usage against limits', async () => {
    const { vendor } = await makeVendor({ maxStores: 3, maxStaff: null });
    const u = await entitlements.usage(vendor.id);
    expect(u.limits.maxStores).toBe(3);
    expect(u.usage).toHaveProperty('stores', 0);
    expect(u.unlimited).toBe(false);
  });
});

describe('caps enforced on vendor create routes', () => {
  it('blocks a 2nd store on a maxStores:1 plan (402), allows the 1st', async () => {
    const { token } = await makeVendor({ maxStores: 1, maxStaff: 1, maxPromos: 1 });
    const first = await as(token).post('/vendor/stores', { name: `S1 ${RUN}`, code: `SA${crypto.randomBytes(2).toString('hex').toUpperCase()}` });
    expect(first.status).toBe(201);
    created.locations.push(first.body.data.id);

    const second = await as(token).post('/vendor/stores', { name: `S2 ${RUN}`, code: `SB${crypto.randomBytes(2).toString('hex').toUpperCase()}` });
    expect(second.status).toBe(402);
    expect(second.body.message).toMatch(/limit of 1 stores/i);
  });

  it('blocks a 2nd promo on a maxPromos:1 plan (402)', async () => {
    const { token } = await makeVendor({ maxPromos: 1 });
    const first = await as(token).post('/vendor/promos', { code: `P1${crypto.randomBytes(3).toString('hex').toUpperCase()}`, title: 'First', discountType: 'flat', discountValue: 10 });
    expect(first.status).toBe(201);
    created.promos.push(first.body.data.id);

    const second = await as(token).post('/vendor/promos', { code: `P2${crypto.randomBytes(3).toString('hex').toUpperCase()}`, title: 'Second', discountType: 'flat', discountValue: 10 });
    expect(second.status).toBe(402);
    expect(second.body.message).toMatch(/upgrade/i);
  });

  it('blocks a 2nd staff member on a maxStaff:1 plan (402)', async () => {
    const { token } = await makeVendor({ maxStores: 5, maxStaff: 1 });
    const store = await as(token).post('/vendor/stores', { name: `StaffStore ${RUN}`, code: `ST${crypto.randomBytes(2).toString('hex').toUpperCase()}` });
    expect(store.status).toBe(201);
    created.locations.push(store.body.data.id);
    const storeId = store.body.data.id;

    const m1 = await as(token).post(`/vendor/stores/${storeId}/managers`, { name: 'Mgr One', email: `m1.${crypto.randomBytes(4).toString('hex')}@t.local`, phone: phone(), password: 'password123' });
    expect(m1.status).toBe(201);

    const m2 = await as(token).post(`/vendor/stores/${storeId}/managers`, { name: 'Mgr Two', email: `m2.${crypto.randomBytes(4).toString('hex')}@t.local`, phone: phone(), password: 'password123' });
    expect(m2.status).toBe(402);
    expect(m2.body.message).toMatch(/limit of 1 staff/i);
  });

  it('does not block when the limit is null (unlimited key)', async () => {
    const { token } = await makeVendor({ maxStores: null, maxPromos: null });
    const a = await as(token).post('/vendor/promos', { code: `U1${crypto.randomBytes(3).toString('hex').toUpperCase()}`, title: 'U1', discountType: 'flat', discountValue: 5 });
    const b = await as(token).post('/vendor/promos', { code: `U2${crypto.randomBytes(3).toString('hex').toUpperCase()}`, title: 'U2', discountType: 'flat', discountValue: 5 });
    expect(a.status).toBe(201); created.promos.push(a.body.data.id);
    expect(b.status).toBe(201); created.promos.push(b.body.data.id);
  });

  it('exposes plan + usage on GET /vendor/entitlements', async () => {
    const { token } = await makeVendor({ maxStores: 2 });
    const res = await as(token).get('/vendor/entitlements');
    expect(res.status).toBe(200);
    expect(res.body.data.limits.maxStores).toBe(2);
    expect(res.body.data.usage).toHaveProperty('promos');
  });
});
