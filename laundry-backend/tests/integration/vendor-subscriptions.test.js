/**
 * MV-6 — per-merchant customer subscription (wash) plans.
 *
 * A merchant owns its own subscription plans and sees only those; cross-vendor edits/deletes are refused,
 * and only an owner (not a branch manager) may manage plans. The customer-facing /subscriptions/plans list
 * is scoped to the caller's vendor.
 *
 * Self-cleaning; runs against the dev database through the real app (supertest).
 *   npx jest tests/integration/vendor-subscriptions.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location } = require('../../src/models');
const { SubscriptionPlan, UserSubscription } = require('../../src/models/subscription.model');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const as = (t) => ({
  get: (p) => request(app).get(API + p).set(auth(t)),
  post: (p, b) => request(app).post(API + p).set(auth(t)).send(b || {}),
  put: (p, b) => request(app).put(API + p).set(auth(t)).send(b || {}),
  del: (p) => request(app).delete(API + p).set(auth(t)),
});

let vendorA; let vendorB; let storeA; let storeB;
let ownerA; let managerA; let ownerB;
let planB;
const created = { vendors: [], locations: [], users: [], plans: [] };

const mkVendor = async (name) => {
  const v = await Vendor.create({ name, code: `V6${RUN}${crypto.randomInt(10, 99)}`, status: 'active', isActive: true });
  created.vendors.push(v.id); return v;
};
const mkStore = async (name, vendorId) => {
  const s = await Location.create({ name, code: `S6${crypto.randomInt(100000, 999999)}`, invoicePrefix: `S6${crypto.randomInt(100000, 999999)}`, isActive: true, vendorId });
  created.locations.push(s.id); return s;
};

beforeAll(async () => {
  vendorA = await mkVendor(`V6 A ${RUN}`);
  vendorB = await mkVendor(`V6 B ${RUN}`);
  storeA = await mkStore(`V6 Store A ${RUN}`, vendorA.id);
  storeB = await mkStore(`V6 Store B ${RUN}`, vendorB.id);

  const oA = await User.create({ phone: phone(), role: 'vendor', vendorId: vendorA.id, name: 'Owner A', isActive: true, isVerified: true, isProfileComplete: true });
  const mA = await User.create({ phone: phone(), role: 'manager', vendorId: vendorA.id, locationId: storeA.id, name: 'Mgr A', isActive: true, isVerified: true, isProfileComplete: true });
  const oB = await User.create({ phone: phone(), role: 'vendor', vendorId: vendorB.id, name: 'Owner B', isActive: true, isVerified: true, isProfileComplete: true });
  created.users.push(oA.id, mA.id, oB.id);
  ownerA = generateToken({ id: oA.id, role: 'vendor' });
  managerA = generateToken({ id: mA.id, role: 'manager' });
  ownerB = generateToken({ id: oB.id, role: 'vendor' });

  // Vendor B already has a plan — vendor A must never see or touch it.
  planB = await SubscriptionPlan.create({ vendorId: vendorB.id, name: `B Plan ${RUN}`, price: 199, isActive: true });
  created.plans.push(planB.id);
});

afterAll(async () => {
  if (created.plans.length) await UserSubscription.destroy({ where: { planId: created.plans } });
  if (created.plans.length) await SubscriptionPlan.destroy({ where: { id: created.plans } });
  // Any plans created through the API belong to vendor A.
  await SubscriptionPlan.destroy({ where: { vendorId: { [require('sequelize').Op.in]: created.vendors } } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('Per-merchant subscription plans', () => {
  it('creates a plan stamped to the vendor', async () => {
    const res = await as(ownerA).post('/vendor/plans', { name: `A Plan ${RUN}`, price: 99, trialDays: 7 });
    expect(res.status).toBe(201);
    expect(res.body.data.vendorId).toBe(vendorA.id);
    created.plans.push(res.body.data.id);
  });

  it('lists only the vendor\'s own plans', async () => {
    const res = await as(ownerA).get('/subscriptions/plans');
    expect(res.status).toBe(200);
    const names = res.body.data.plans.map((p) => p.name);
    expect(names).toContain(`A Plan ${RUN}`);
    expect(names).not.toContain(`B Plan ${RUN}`); // vendor B's plan is invisible to A
  });

  it('cannot edit or delete another vendor\'s plan', async () => {
    expect((await as(ownerA).put(`/vendor/plans/${planB.id}`, { price: 1 })).status).toBe(404);
    expect((await as(ownerA).del(`/vendor/plans/${planB.id}`)).status).toBe(404);
    const stillThere = await SubscriptionPlan.findByPk(planB.id);
    expect(stillThere).not.toBeNull();
    expect(Number(stillThere.price)).toBe(199);
  });

  it('a branch manager cannot manage plans (owner-only)', async () => {
    const res = await as(managerA).post('/vendor/plans', { name: `No ${RUN}`, price: 5 });
    expect(res.status).toBe(403);
  });

  it('scopes the plan list to vendor B for vendor B', async () => {
    const res = await as(ownerB).get('/subscriptions/plans');
    const names = res.body.data.plans.map((p) => p.name);
    expect(names).toContain(`B Plan ${RUN}`);
    expect(names).not.toContain(`A Plan ${RUN}`);
  });
});
