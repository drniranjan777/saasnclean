/**
 * Super Admin: its own login, customer subscription plans and every customer's subscription across all stores.
 * (OTP & SMS and integrations under /superadmin are covered in otp-settings.test.js and enhancement.test.js.)
 *
 * Runs against the development database through the real Express app (supertest). Everything it creates
 * (users, plans, subscriptions, audit rows) is deleted afterwards.
 *
 *   npx jest tests/integration/superadmin.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, SubscriptionPlan, UserSubscription } = require('../../src/models');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const superadminCtl = require('../../src/controllers/superadmin.controller');

jest.setTimeout(60000);

const API = '/api/v1';
const RUN = crypto.randomBytes(3).toString('hex');
const PASSWORD = `Sup3r-${RUN}-pass!`;
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const DAY = 24 * 60 * 60 * 1000;
const users = [];
const plans = [];
let superAdmin; let superToken; let storeAdmin; let storeToken; let managerToken; let customer; let customerToken;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set('Authorization', `Bearer ${token}`),
  post: (p, b) => request(app).post(API + p).set('Authorization', `Bearer ${token}`).send(b || {}),
  put: (p, b) => request(app).put(API + p).set('Authorization', `Bearer ${token}`).send(b || {}),
  delete: (p) => request(app).delete(API + p).set('Authorization', `Bearer ${token}`),
});
const mkUser = async (fields) => {
  const user = await User.create({ phone: phone(), isVerified: true, ...fields });
  users.push(user.id);
  return user;
};
const subscribe = (planId, fields = {}) => UserSubscription.create({
  userId: customer.id, planId, status: 'active', startDate: new Date(), endDate: new Date(Date.now() + 30 * DAY), amountPaid: 499, ...fields,
});

beforeAll(async () => {
  const hash = await bcrypt.hash(PASSWORD, 4);
  superAdmin = await mkUser({ role: 'superadmin', name: 'Test Super Admin', email: `super-${RUN}@test.local`, password: hash });
  superToken = generateToken({ id: superAdmin.id, role: 'superadmin' });
  storeAdmin = await mkUser({ role: 'admin', name: 'Test Store Admin', email: `store-${RUN}@test.local`, password: hash });
  storeToken = generateToken({ id: storeAdmin.id, role: 'admin' });
  const location = await Location.findOne();
  if (!location) throw new Error('The dev database needs a location');
  const manager = await mkUser({ role: 'manager', name: 'Test Manager', locationId: location.id });
  managerToken = generateToken({ id: manager.id, role: 'manager' });
  customer = await mkUser({ role: 'customer', name: `Sub Customer ${RUN}` });
  customerToken = generateToken({ id: customer.id, role: 'customer' });
});

afterAll(async () => {
  await UserSubscription.destroy({ where: { userId: users } });
  await SubscriptionPlan.destroy({ where: { id: plans } });
  await AdminAuditLog.destroy({ where: { actorId: users } });
  await User.destroy({ where: { id: users } });
  await sequelize.close();
});

describe('Super Admin login is separate from the store login', () => {
  test('the Super Admin signs in at /superadmin/login', async () => {
    const res = await request(app).post(`${API}/superadmin/login`).send({ email: ` SUPER-${RUN}@test.local `, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('superadmin');
    expect((await as(res.body.data.token).get('/superadmin/me')).status).toBe(200);
  });

  test('a wrong password, an unknown email and a store admin all get the same 401', async () => {
    const wrong = await request(app).post(`${API}/superadmin/login`).send({ email: `super-${RUN}@test.local`, password: 'nope-nope' });
    const unknown = await request(app).post(`${API}/superadmin/login`).send({ email: `nobody-${RUN}@test.local`, password: PASSWORD });
    const store = await request(app).post(`${API}/superadmin/login`).send({ email: `store-${RUN}@test.local`, password: PASSWORD });
    for (const res of [wrong, unknown, store]) {
      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Invalid email or password');
    }
  });

  test('the store login refuses the Super Admin; the store admin still signs in there', async () => {
    expect((await request(app).post(`${API}/admin/login`).send({ email: `super-${RUN}@test.local`, password: PASSWORD })).status).toBe(401);
    expect((await request(app).post(`${API}/admin/login`).send({ email: `store-${RUN}@test.local`, password: PASSWORD })).status).toBe(200);
  });

  test('a deactivated Super Admin cannot sign in or use a token', async () => {
    await superAdmin.update({ isActive: false });
    try {
      expect((await request(app).post(`${API}/superadmin/login`).send({ email: `super-${RUN}@test.local`, password: PASSWORD })).status).toBe(403);
      expect((await as(superToken).get('/superadmin/plans')).status).toBe(403);
    } finally {
      await superAdmin.update({ isActive: true });
    }
  });

  test('a Super Admin token cannot use the store admin panel API', async () => {
    expect((await as(superToken).get('/admin/dashboard')).status).toBe(403);
    expect((await as(superToken).post('/admin/plans', { name: 'X', price: 1 })).status).toBe(403);
  });
});

describe('Only the Super Admin can use /superadmin', () => {
  test.each([
    ['store admin', () => storeToken],
    ['branch manager', () => managerToken],
    ['customer', () => customerToken],
  ])('%s gets 403 everywhere', async (_, token) => {
    const t = as(token());
    for (const res of await Promise.all([
      t.get('/superadmin/plans'), t.post('/superadmin/plans', { name: 'X', price: 1 }), t.get('/superadmin/subscriptions'),
      t.get('/superadmin/otp-settings'), t.get('/superadmin/integrations'),
    ])) expect(res.status).toBe(403);
  });

  test('no token: 401', async () => {
    expect((await request(app).get(`${API}/superadmin/plans`)).status).toBe(401);
  });

  test('the store admin cannot see or block the Super Admin account', async () => {
    const s = as(storeToken);
    expect((await s.get(`/admin/users/${superAdmin.id}`)).status).toBe(404);
    const block = await request(app).patch(`${API}/admin/users/${superAdmin.id}/block`).set('Authorization', `Bearer ${storeToken}`);
    expect(block.status).toBe(404);
    expect((await User.findByPk(superAdmin.id)).isActive).toBe(true);
    const list = await s.get(`/admin/users?search=${encodeURIComponent('Test Super Admin')}&limit=100`);
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body.data.users)).toBe(true);
    expect(list.body.data.users.some(u => u.id === superAdmin.id)).toBe(false);
    // ...while customers are still listed, and the role filter still works (an unknown role finds nobody, no 500)
    const customers = await s.get(`/admin/users?search=${encodeURIComponent(`Sub Customer ${RUN}`)}`);
    expect(customers.body.data.users.map(u => u.id)).toEqual([customer.id]);
    expect((await s.get(`/admin/users?role=customer&search=${encodeURIComponent(`Sub Customer ${RUN}`)}`)).body.data.users.length).toBe(1);
    expect((await s.get(`/admin/users?role=superadmin`)).body.data.users).toEqual([]);
    const unknown = await s.get('/admin/users?role=no-such-role');
    expect(unknown.status).toBe(200);
    expect(unknown.body.data.users).toEqual([]);
  });

  test('the store activity log hides Super Admin plan and subscription changes', async () => {
    const created = await as(superToken).post('/superadmin/plans', { name: `Hidden ${RUN}`, price: 10 });
    plans.push(created.body.data.id);
    const log = await as(storeToken).get('/admin/pickup/audit-logs?limit=100');
    expect(log.status).toBe(200);
    expect(JSON.stringify(log.body)).not.toContain(created.body.data.id);
  });
});

describe('Super Admin sign-in limits', () => {
  const tryLogin = (email, password) => request(app).post(`${API}/superadmin/login`).send({ email, password });
  beforeEach(() => superadminCtl.resetLoginLimits());
  afterAll(() => superadminCtl.resetLoginLimits());

  test('10 failed sign-ins for one email block that email (even the right password) but not another', async () => {
    const email = `super-${RUN}@test.local`;
    for (let i = 0; i < 10; i += 1) expect((await tryLogin(email, 'wrong-password')).status).toBe(401);
    const blocked = await tryLogin(email, PASSWORD);
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeTruthy();
    expect((await tryLogin(`other-${RUN}@test.local`, 'x')).status).toBe(401);
  });

  test('successful sign-ins never count, and one clears the failures for that email', async () => {
    const email = `super-${RUN}@test.local`;
    for (let round = 0; round < 2; round += 1) {
      for (let i = 0; i < 9; i += 1) expect((await tryLogin(email, 'wrong-password')).status).toBe(401);
      expect((await tryLogin(email, PASSWORD)).status).toBe(200);
    }
  });

  test('guesses sent in parallel are counted too', async () => {
    const results = await Promise.all(Array.from({ length: 16 }, () => tryLogin(`super-${RUN}@test.local`, 'wrong-password')));
    const statuses = results.map(r => r.status);
    expect(statuses.filter(s => s === 401).length).toBe(10);
    expect(statuses.filter(s => s === 429).length).toBe(6);
  });

  test('an over-long email is refused like any wrong sign-in', async () => {
    const res = await tryLogin(`${'a'.repeat(5000)}@test.local`, 'x');
    expect(res.status).toBe(401);
  });

  test('30 failures from one address block it for every email', async () => {
    for (let i = 0; i < 30; i += 1) expect((await tryLogin(`spray-${i}-${RUN}@test.local`, 'x')).status).toBe(401);
    expect((await tryLogin(`super-${RUN}@test.local`, PASSWORD)).status).toBe(429);
  });
});

describe('Subscription plans', () => {
  let planId;

  test('validation', async () => {
    const s = as(superToken);
    expect((await s.post('/superadmin/plans', { price: 100 })).status).toBe(422);
    expect((await s.post('/superadmin/plans', { name: 'X', price: -1 })).status).toBe(422);
    expect((await s.post('/superadmin/plans', { name: 'X', price: 100, discountPercent: 150 })).status).toBe(422);
    expect((await s.post('/superadmin/plans', { name: 'X', price: 100, durationType: 'week' })).status).toBe(422);
    expect((await s.post('/superadmin/plans', { name: 'X', price: 100, trialDays: 1.5 })).status).toBe(422);
    expect((await s.put('/superadmin/plans/not-a-uuid', { name: 'Y' })).status).toBe(404);
  });

  test('create, list (with switched-off plans and counts), update, switch off', async () => {
    const s = as(superToken);
    const created = await s.post('/superadmin/plans', { name: `Gold ${RUN}`, price: '499.50', durationType: 'month', discountPercent: 10, trialDays: 7, freeDelivery: true, features: [' Free pickup ', '', 'Priority'] });
    expect(created.status).toBe(201);
    planId = created.body.data.id;
    plans.push(planId);
    expect(created.body.data).toMatchObject({ name: `Gold ${RUN}`, isActive: true, freeDelivery: true, trialDays: 7, features: ['Free pickup', 'Priority'] });
    expect(Number(created.body.data.price)).toBe(499.5);

    await subscribe(planId);
    const updated = await s.put(`/superadmin/plans/${planId}`, { price: 599, isActive: false });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ name: `Gold ${RUN}`, isActive: false });
    expect(updated.body.data.subscribers).toEqual({ running: 1, total: 1 });

    const list = await s.get('/superadmin/plans');
    const mine = list.body.data.find(p => p.id === planId);
    expect(mine).toBeTruthy(); // switched-off plans are listed for the Super Admin
    expect(mine.subscribers.running).toBe(1);
    // ...but customers no longer see it
    const forCustomer = await as(customerToken).get('/subscriptions/plans');
    expect(forCustomer.body.data.plans.some(p => p.id === planId)).toBe(false);

    const log = await AdminAuditLog.findOne({ where: { actorId: superAdmin.id, action: 'plan.update', entityId: planId } });
    expect(log).toBeTruthy();
  });

  test('a plan with subscriptions cannot be deleted; an unused one can', async () => {
    const s = as(superToken);
    const used = await s.delete(`/superadmin/plans/${planId}`);
    expect(used.status).toBe(409);
    expect(await SubscriptionPlan.findByPk(planId)).toBeTruthy();
    const spare = await s.post('/superadmin/plans', { name: `Spare ${RUN}`, price: 99 });
    plans.push(spare.body.data.id);
    expect((await s.delete(`/superadmin/plans/${spare.body.data.id}`)).status).toBe(200);
    expect(await SubscriptionPlan.findByPk(spare.body.data.id)).toBeNull();
  });
});

describe("Customers' subscriptions", () => {
  let plan; let running; let ended; let soon;

  beforeAll(async () => {
    // End the plan the plan tests left running for this customer, so only this block's subscriptions run
    await UserSubscription.update({ endDate: new Date(Date.now() - 1000) }, { where: { userId: customer.id } });
    plan = await SubscriptionPlan.create({ name: `Silver ${RUN}`, price: 199, isActive: true });
    plans.push(plan.id);
    running = await subscribe(plan.id);
    ended = await subscribe(plan.id, { status: 'active', endDate: new Date(Date.now() - DAY) });
    soon = await subscribe(plan.id, { status: 'trial', endDate: new Date(Date.now() + 3 * DAY) });
  });

  const listFor = (query) => as(superToken).get(`/superadmin/subscriptions?planId=${plan.id}&${query}`);
  const ids = (res) => res.body.data.subscriptions.map(s => s.id).sort();

  test('lists every state with the customer and plan, filters by state, plan and search', async () => {
    const all = await listFor('');
    expect(all.status).toBe(200);
    expect(ids(all)).toEqual([running.id, ended.id, soon.id].sort());
    const row = all.body.data.subscriptions.find(s => s.id === ended.id);
    expect(row).toMatchObject({ state: 'ended', customer: { id: customer.id, name: `Sub Customer ${RUN}` }, plan: { name: `Silver ${RUN}` } });
    expect(ids(await listFor('state=active'))).toEqual([running.id]);
    expect(ids(await listFor('state=ended'))).toEqual([ended.id]);
    expect(ids(await listFor('state=trial'))).toEqual([soon.id]);
    expect(ids(await listFor('state=expiring'))).toEqual([soon.id]);
    expect(ids(await listFor(`search=${encodeURIComponent(customer.phone.slice(-6))}`)).length).toBe(3);
    expect(ids(await listFor('search=zz-no-such-customer'))).toEqual([]);
    expect(ids(await listFor(`search=${encodeURIComponent(`+91 ${customer.phone}`)}`)).length).toBe(3); // a pasted +91 number
    expect(ids(await listFor('search=zzq1'))).toEqual([]); // a digit in a name or email isn't a phone search
    expect(ids(await listFor('search=%25'))).toEqual([]); // % is matched literally
    expect(all.body.data.totals.active).toBeGreaterThanOrEqual(1);
    expect((await as(superToken).get('/superadmin/subscriptions?planId=bad')).status).toBe(422);
  });

  test('cancel keeps the benefits until the end date; ending now stops them', async () => {
    const s = as(superToken);
    const cancel = await s.post(`/superadmin/subscriptions/${running.id}/cancel`);
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.state).toBe('cancelled');
    expect(new Date(cancel.body.data.endDate).getTime()).toBe(running.endDate.getTime());
    expect((await s.post(`/superadmin/subscriptions/${running.id}/cancel`)).status).toBe(409);
    expect((await s.post(`/superadmin/subscriptions/${ended.id}/cancel`)).status).toBe(409);

    const end = await s.post(`/superadmin/subscriptions/${running.id}/cancel`, { endNow: true });
    expect(end.status).toBe(200);
    expect(end.body.data.state).toBe('ended');
    const mine = await as(customerToken).get('/subscriptions/my-subscription');
    expect(mine.status).toBe(200);
    expect(mine.body.data.subscription?.id).not.toBe(running.id); // no benefits from it any more
  });

  test('extend adds days (from today when it already ended)', async () => {
    const s = as(superToken);
    expect((await s.post(`/superadmin/subscriptions/${soon.id}/extend`, { days: 0 })).status).toBe(422);
    expect((await s.post(`/superadmin/subscriptions/${soon.id}/extend`, { days: 400 })).status).toBe(422);
    const before = (await UserSubscription.findByPk(soon.id)).endDate.getTime();
    const more = await s.post(`/superadmin/subscriptions/${soon.id}/extend`, { days: 10 });
    expect(more.status).toBe(200);
    expect(new Date(more.body.data.endDate).getTime()).toBe(before + 10 * DAY);

    // An ended one can't run again while the customer has another plan running (soon is still running)
    expect((await s.post(`/superadmin/subscriptions/${ended.id}/extend`, { days: 5 })).status).toBe(409);
    await s.post(`/superadmin/subscriptions/${soon.id}/cancel`, { endNow: true });
    const revived = await s.post(`/superadmin/subscriptions/${ended.id}/extend`, { days: 5 });
    expect(revived.status).toBe(200);
    expect(revived.body.data.state).toBe('active');
    expect(Math.abs(new Date(revived.body.data.endDate).getTime() - (Date.now() + 5 * DAY))).toBeLessThan(60000);
    expect(await AdminAuditLog.count({ where: { actorId: superAdmin.id, action: 'subscription.extend' } })).toBe(2);
  });

  test('unknown subscription: 404', async () => {
    expect((await as(superToken).post('/superadmin/subscriptions/00000000-0000-4000-8000-000000000000/extend', { days: 1 })).status).toBe(404);
    expect((await as(superToken).post('/superadmin/subscriptions/nope/cancel')).status).toBe(404);
  });
});
