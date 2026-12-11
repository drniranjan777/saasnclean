/**
 * SA-0 acceptance tests: the super_admin role, the role hierarchy in authorize(),
 * the Platform console guard, and migration-runner idempotency.
 *
 * Runs in-process against the development database (supertest). Every row it creates
 * is a throw-away user/vendor/location cleaned up in afterAll; existing data is only read.
 *
 *   npx jest tests/integration/platform.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { User, Vendor, Location } = require('../../src/models');
const { migrate } = require('../../src/migrations/run');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `1${crypto.randomInt(100000000, 999999999)}`;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
});

const created = { users: [], locations: [], vendors: [] };
let tokens = {};

beforeAll(async () => {
  // A throw-away vendor + store so the vendor/manager test users satisfy authenticate().
  const vendor = await Vendor.create({ name: `Plat Vendor ${RUN}`, code: `PV${RUN}`, status: 'active' });
  created.vendors.push(vendor.id);
  const store = await Location.create({ name: `Plat Store ${RUN}`, code: `PS${RUN}`, invoicePrefix: `PS${RUN}`, vendorId: vendor.id, isActive: true });
  created.locations.push(store.id);

  const mk = async (role, extra = {}) => {
    const u = await User.create({ phone: phone(), role, name: `${role} ${RUN}`, isActive: true, isVerified: true, ...extra });
    created.users.push(u.id);
    return u;
  };

  const superAdmin = await mk('super_admin');
  const admin = await mk('admin');
  const manager = await mk('manager', { locationId: store.id, vendorId: vendor.id });
  const vendorUser = await mk('vendor', { vendorId: vendor.id });

  tokens = {
    super_admin: generateToken({ id: superAdmin.id, role: 'super_admin' }),
    admin: generateToken({ id: admin.id, role: 'admin' }),
    manager: generateToken({ id: manager.id, role: 'manager' }),
    vendor: generateToken({ id: vendorUser.id, role: 'vendor' }),
  };
});

afterAll(async () => {
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('Platform console guard (authorize super_admin)', () => {
  it('lets a super_admin read the platform overview', async () => {
    const res = await as(tokens.super_admin).get('/admin/platform/overview');
    expect(res.status).toBe(200);
    expect(res.body.data.ok).toBe(true);
    expect(res.body.data.vendors).toHaveProperty('total');
    expect(typeof res.body.data.vendors.total).toBe('number');
  });

  it('blocks a plain admin from the platform overview (403)', async () => {
    const res = await as(tokens.admin).get('/admin/platform/overview');
    expect(res.status).toBe(403);
  });

  it('blocks a manager from the platform overview (403)', async () => {
    const res = await as(tokens.manager).get('/admin/platform/overview');
    expect(res.status).toBe(403);
  });

  it('blocks a vendor from the platform overview (403)', async () => {
    const res = await as(tokens.vendor).get('/admin/platform/overview');
    expect(res.status).toBe(403);
  });

  it('refuses an unauthenticated request (401)', async () => {
    const res = await request(app).get(`${API}/admin/platform/overview`);
    expect(res.status).toBe(401);
  });
});

describe('Role hierarchy (super_admin outranks admin)', () => {
  it('lets a super_admin pass an existing admin-only route', async () => {
    const res = await as(tokens.super_admin).get('/admin/vendors');
    expect(res.status).toBe(200);
  });

  it('still lets a plain admin use that admin-only route', async () => {
    const res = await as(tokens.admin).get('/admin/vendors');
    expect(res.status).toBe(200);
  });

  it('still blocks a vendor from the admin-only route', async () => {
    const res = await as(tokens.vendor).get('/admin/vendors');
    expect(res.status).toBe(403);
  });
});

describe('Migration runner', () => {
  it('is idempotent: SA-0 migrations are already present, so a re-run applies none', async () => {
    const result = await migrate({ logger: { log: () => {} } });
    expect(result.applied).toEqual([]);
    expect(result.total).toBeGreaterThanOrEqual(2);
  });
});
