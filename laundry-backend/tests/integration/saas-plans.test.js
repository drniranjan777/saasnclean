/**
 * SA-2 acceptance tests: SaaS subscription plans — plan CRUD + validation, assigning a plan
 * to a vendor (writes a VendorSubscription, snapshots commission/limits, and drives the
 * settlement commission via a CommissionRule), trial handling, and the super_admin guard.
 *
 * In-process (supertest) against the dev database; all rows are throw-away and cleaned up.
 *
 *   npx jest tests/integration/saas-plans.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { User, Vendor } = require('../../src/models');
const SaasPlan = require('../../src/models/saas-plan.model');
const VendorSubscription = require('../../src/models/vendor-subscription.model');
const { CommissionRule } = require('../../src/models/finance.model');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `1${crypto.randomInt(100000000, 999999999)}`;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
  put: (p, b) => request(app).put(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
});

const created = { users: [], vendors: [], plans: [] };
let superToken; let adminToken; let vendorId;

beforeAll(async () => {
  const su = await User.create({ phone: phone(), role: 'super_admin', name: `SU ${RUN}`, isActive: true, isVerified: true });
  const ad = await User.create({ phone: phone(), role: 'admin', name: `AD ${RUN}`, isActive: true, isVerified: true });
  created.users.push(su.id, ad.id);
  superToken = generateToken({ id: su.id, role: 'super_admin' });
  adminToken = generateToken({ id: ad.id, role: 'admin' });

  const v = await Vendor.create({ name: `PlanVendor ${RUN}`, code: `PV${RUN}`, status: 'active', isActive: true });
  vendorId = v.id;
  created.vendors.push(v.id);
});

afterAll(async () => {
  if (created.vendors.length) {
    await VendorSubscription.destroy({ where: { vendorId: created.vendors } });
    await CommissionRule.destroy({ where: { vendorId: created.vendors } });
  }
  if (created.plans.length) await SaasPlan.destroy({ where: { id: created.plans } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
});

describe('Plan CRUD + validation', () => {
  let planId;

  it('creates a plan (code upper-cased) with limits and features', async () => {
    const res = await as(superToken).post('/admin/platform/plans', {
      name: `Starter ${RUN}`, code: `st_${RUN}`, priceMonthlyPaise: 49900, priceYearlyPaise: 499000,
      commissionPercent: 15, trialDays: 14,
      limits: { maxStores: 2, maxStaff: 5, maxPromos: 5, maxOrdersPerMonth: 500, bogus: 9 },
      features: { analytics: true, prioritySupport: false },
    });
    expect(res.status).toBe(201);
    planId = res.body.data.id; created.plans.push(planId);
    expect(res.body.data.code).toBe(`ST_${RUN}`);
    expect(res.body.data.commissionPercent).toBe('15.00');
    expect(res.body.data.priceMonthlyPaise).toBe(49900);
    // unknown limit keys are dropped
    expect(res.body.data.limits).toEqual({ maxStores: 2, maxStaff: 5, maxPromos: 5, maxOrdersPerMonth: 500 });
  });

  it('rejects an invalid code (422)', async () => {
    const res = await as(superToken).post('/admin/platform/plans', { name: 'Bad', code: 'has space!' });
    expect(res.status).toBe(422);
  });

  it('rejects commission out of range (422)', async () => {
    const res = await as(superToken).post('/admin/platform/plans', { name: 'Hi', code: `HI${RUN}`, commissionPercent: 150 });
    expect(res.status).toBe(422);
  });

  it('rejects a duplicate code (409)', async () => {
    const res = await as(superToken).post('/admin/platform/plans', { name: 'Dup', code: `ST_${RUN}` });
    expect(res.status).toBe(409);
  });

  it('lists plans with a vendor count', async () => {
    const res = await as(superToken).get('/admin/platform/plans');
    expect(res.status).toBe(200);
    const mine = res.body.data.find((p) => p.id === planId);
    expect(mine).toBeTruthy();
    expect(mine.vendorCount).toBe(0);
  });

  it('updates price/commission/limits but ignores the code', async () => {
    const res = await as(superToken).put(`/admin/platform/plans/${planId}`, {
      priceMonthlyPaise: 59900, commissionPercent: 12, code: 'HACKED',
      limits: { maxStores: 3 },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.priceMonthlyPaise).toBe(59900);
    expect(Number(res.body.data.commissionPercent)).toBe(12);
    expect(res.body.data.code).toBe(`ST_${RUN}`); // unchanged
    expect(res.body.data.limits).toEqual({ maxStores: 3 });
  });
});

describe('Assign a plan to a vendor', () => {
  let trialPlanId; let flatPlanId;

  beforeAll(async () => {
    const trial = await SaasPlan.create({ name: `Trial ${RUN}`, code: `TR${RUN}`, commissionPercent: 10, trialDays: 7, isActive: true });
    const flat = await SaasPlan.create({ name: `Flat ${RUN}`, code: `FL${RUN}`, commissionPercent: 8, trialDays: 0, isActive: true });
    const off = await SaasPlan.create({ name: `Off ${RUN}`, code: `OFF${RUN}`, commissionPercent: 5, isActive: false });
    trialPlanId = trial.id; flatPlanId = flat.id;
    created.plans.push(trial.id, flat.id, off.id);
    created.offPlanId = off.id;
  });

  it('assigns a trial plan: subscription is trialing with a trial end, and an active commission rule is created', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vendorId}/plan`, { planId: trialPlanId, billingCycle: 'monthly' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('trialing');
    expect(res.body.data.trialEndsAt).toBeTruthy();
    expect(res.body.data.commissionPercentSnapshot).toBe('10.00');

    const sub = await VendorSubscription.findOne({ where: { vendorId } });
    expect(sub.planId).toBe(trialPlanId);

    const rules = await CommissionRule.findAll({ where: { vendorId, isActive: true } });
    expect(rules).toHaveLength(1);
    expect(Number(rules[0].percent)).toBe(10);
    expect(rules[0].note).toBe(`plan:TR${RUN}`);
  });

  it('changing the plan updates the same subscription row and retires the old commission rule', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vendorId}/plan`, { planId: flatPlanId, billingCycle: 'yearly' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('active'); // no trial
    expect(res.body.data.billingCycle).toBe('yearly');

    const subs = await VendorSubscription.findAll({ where: { vendorId } });
    expect(subs).toHaveLength(1); // one row per vendor

    const active = await CommissionRule.findAll({ where: { vendorId, isActive: true } });
    expect(active).toHaveLength(1);
    expect(Number(active[0].percent)).toBe(8);
    const retired = await CommissionRule.count({ where: { vendorId, isActive: false } });
    expect(retired).toBe(1);
  });

  it('surfaces the subscription on the vendor detail endpoint', async () => {
    const res = await as(superToken).get(`/admin/platform/vendors/${vendorId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.subscription).toBeTruthy();
    expect(res.body.data.subscription.plan.code).toBe(`FL${RUN}`);
  });

  it('rejects assigning an inactive plan (409)', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vendorId}/plan`, { planId: created.offPlanId });
    expect(res.status).toBe(409);
  });

  it('rejects a missing/invalid plan id (422)', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vendorId}/plan`, { planId: 'not-a-uuid' });
    expect(res.status).toBe(422);
  });
});

describe('super_admin guard', () => {
  it('blocks a plain admin from plan management (403)', async () => {
    expect((await as(adminToken).get('/admin/platform/plans')).status).toBe(403);
    expect((await as(adminToken).post('/admin/platform/plans', { name: 'x', code: `XX${RUN}` })).status).toBe(403);
    expect((await as(adminToken).post(`/admin/platform/vendors/${vendorId}/plan`, { planId: 'x' })).status).toBe(403);
  });
});
