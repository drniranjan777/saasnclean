/**
 * Super Admin: its own login, and what is closed to everyone else.
 * (OTP & SMS and integrations under /superadmin are covered in otp-settings.test.js and enhancement.test.js.)
 *
 * Runs against the development database through the real Express app (supertest). Everything it creates
 * (users, audit rows) is deleted afterwards.
 *
 *   npx jest tests/integration/superadmin.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location } = require('../../src/models');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const superadminCtl = require('../../src/controllers/superadmin.controller');

jest.setTimeout(60000);

const API = '/api/v1';
const RUN = crypto.randomBytes(3).toString('hex');
const PASSWORD = `Sup3r-${RUN}-pass!`;
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const users = [];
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
      expect((await as(superToken).get('/superadmin/store-account')).status).toBe(403);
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
      t.get('/superadmin/store-account'), t.put('/superadmin/store-account/plans/monthly', { price: 1 }), t.get('/superadmin/reports'),
      t.get('/superadmin/otp-settings'), t.get('/superadmin/integrations'),
    ])) expect(res.status).toBe(403);
  });

  test('no token: 401', async () => {
    expect((await request(app).get(`${API}/superadmin/store-account`)).status).toBe(401);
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

  test('the store activity log hides what the Super Admin changes', async () => {
    const saved = await as(superToken).put('/superadmin/store-account/country', {});
    expect(saved.status).toBe(200);
    expect(await AdminAuditLog.count({ where: { actorId: superAdmin.id, action: 'store_account.country' } })).toBe(1);
    const log = await as(storeToken).get('/admin/pickup/audit-logs?limit=100');
    expect(log.status).toBe(200);
    expect(JSON.stringify(log.body)).not.toContain('store_account');
  });

  test("customers' plans are the store's own business: none of it is here", async () => {
    const s = as(superToken);
    for (const res of await Promise.all([s.get('/superadmin/plans'), s.post('/superadmin/plans', { name: 'X', price: 1 }), s.get('/superadmin/subscriptions'), s.get('/superadmin/reports/subscriptions')])) expect(res.status).toBe(404);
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
