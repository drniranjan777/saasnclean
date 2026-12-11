/**
 * SA-1 acceptance tests: super-admin vendor management — onboarding with an owner login,
 * detail aggregation, status transitions, owner reset, the super_admin guard, and the
 * suspended-vendor booking block.
 *
 * In-process (supertest) against the dev database; all rows are throw-away and cleaned up.
 *
 *   npx jest tests/integration/platform-vendors.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const { Op } = require('sequelize');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { User, Vendor, Location, Booking } = require('../../src/models');
const ServiceablePincode = require('../../src/models/serviceable-pincode.model');
const Address = require('../../src/models/address.model');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `1${crypto.randomInt(100000000, 999999999)}`;
const pincode = () => String(crypto.randomInt(100000, 999999));

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
});

const created = { users: [], vendors: [], locations: [], pincodes: [], addresses: [], bookings: [] };
let superToken; let adminToken;

beforeAll(async () => {
  const su = await User.create({ phone: phone(), role: 'super_admin', name: `SU ${RUN}`, isActive: true, isVerified: true });
  const ad = await User.create({ phone: phone(), role: 'admin', name: `AD ${RUN}`, isActive: true, isVerified: true });
  created.users.push(su.id, ad.id);
  superToken = generateToken({ id: su.id, role: 'super_admin' });
  adminToken = generateToken({ id: ad.id, role: 'admin' });
});

afterAll(async () => {
  if (created.bookings.length) await Booking.destroy({ where: { id: created.bookings } });
  if (created.pincodes.length) await ServiceablePincode.destroy({ where: { id: created.pincodes } });
  if (created.addresses.length) await Address.destroy({ where: { id: created.addresses } });
  // Owner/staff users attached to the throw-away vendors, plus the fixtures.
  if (created.vendors.length) await User.destroy({ where: { vendorId: created.vendors } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('Onboard a vendor with an owner login', () => {
  let vendorId; const ownerEmail = `owner.${RUN}@test.local`.toLowerCase();

  it('creates the vendor + owner and returns a one-time temp password', async () => {
    const res = await as(superToken).post('/admin/platform/vendors', {
      name: `Acme ${RUN}`, code: `AC${RUN}`, commissionPercent: 12,
      ownerName: 'Owner One', ownerEmail, ownerPhone: phone(),
    });
    expect(res.status).toBe(201);
    vendorId = res.body.data.id; created.vendors.push(vendorId);
    expect(res.body.data.status).toBe('active');
    expect(res.body.data.owner.email).toBe(ownerEmail);
    expect(typeof res.body.data.tempPassword).toBe('string');
    expect(res.body.data.tempPassword.length).toBeGreaterThanOrEqual(8);

    const owner = await User.findOne({ where: { email: ownerEmail } });
    expect(owner.role).toBe('vendor');
    expect(owner.vendorId).toBe(vendorId);
    expect(owner.password.startsWith('$2')).toBe(true); // bcrypt hash, not plaintext
  });

  it('rejects the reserved NCLEAN code', async () => {
    const res = await as(superToken).post('/admin/platform/vendors', {
      name: `X ${RUN}`, code: 'NCLEAN', ownerName: 'o', ownerEmail: `a.${RUN}@t.local`, ownerPhone: phone(),
    });
    expect(res.status).toBe(409);
  });

  it('rejects a duplicate owner email', async () => {
    const res = await as(superToken).post('/admin/platform/vendors', {
      name: `Dup ${RUN}`, code: `DP${RUN}`, ownerName: 'o', ownerEmail, ownerPhone: phone(),
    });
    expect(res.status).toBe(409);
  });

  it('rejects missing owner fields (422)', async () => {
    const res = await as(superToken).post('/admin/platform/vendors', { name: `NoOwner ${RUN}`, code: `NO${RUN}` });
    expect(res.status).toBe(422);
  });

  it('returns full detail with counts, owner in staff, balance and withdrawals', async () => {
    const res = await as(superToken).get(`/admin/platform/vendors/${vendorId}`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.counts).toHaveProperty('stores');
    expect(Array.isArray(d.stores)).toBe(true);
    expect(d.staff.some((s) => s.email === ownerEmail && s.role === 'vendor')).toBe(true);
    expect(d.balance).toHaveProperty('availablePaise');
    expect(Array.isArray(d.recentWithdrawals)).toBe(true);
    expect(d.subscription).toBeNull();
  });
});

describe('Status transitions', () => {
  let vId;
  it('onboards a pending vendor', async () => {
    const res = await as(superToken).post('/admin/platform/vendors', {
      name: `Pend ${RUN}`, code: `PN${RUN}`, status: 'pending',
      ownerName: 'o', ownerEmail: `pend.${RUN}@t.local`, ownerPhone: phone(),
    });
    expect(res.status).toBe(201);
    vId = res.body.data.id; created.vendors.push(vId);
    expect(res.body.data.status).toBe('pending');
  });

  it('approves pending → active', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vId}/approve`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('active');
  });

  it('suspends active → suspended', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vId}/suspend`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('suspended');
  });

  it('reactivates suspended → active', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vId}/reactivate`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('active');
  });

  it('rejects an invalid transition (reactivate an active vendor) with 409', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vId}/reactivate`);
    expect(res.status).toBe(409);
  });

  it('refuses to change the platform vendor (NCLEAN) status', async () => {
    const nclean = await Vendor.findOne({ where: { code: 'NCLEAN' } });
    const res = await as(superToken).post(`/admin/platform/vendors/${nclean.id}/suspend`);
    expect(res.status).toBe(409);
  });
});

describe('Owner reset and access guard', () => {
  let vId;
  beforeAll(async () => {
    const res = await as(superToken).post('/admin/platform/vendors', {
      name: `Reset ${RUN}`, code: `RS${RUN}`,
      ownerName: 'o', ownerEmail: `reset.${RUN}@t.local`.toLowerCase(), ownerPhone: phone(),
    });
    vId = res.body.data.id; created.vendors.push(vId);
  });

  it('resets the owner password and returns a fresh temp password', async () => {
    const res = await as(superToken).post(`/admin/platform/vendors/${vId}/owner/reset`);
    expect(res.status).toBe(200);
    expect(typeof res.body.data.tempPassword).toBe('string');
    expect(res.body.data.owner.email).toBe(`reset.${RUN}@t.local`.toLowerCase());
  });

  it('blocks a plain admin from platform vendor routes (403)', async () => {
    const res = await as(adminToken).get('/admin/platform/vendors');
    expect(res.status).toBe(403);
  });
});

describe('Suspended vendor cannot take new bookings', () => {
  let customerToken; let addressId; const pin = pincode();

  beforeAll(async () => {
    const vendor = await Vendor.create({ name: `Book ${RUN}`, code: `BK${RUN}`, status: 'active' });
    created.vendors.push(vendor.id);
    const store = await Location.create({ name: `Book Store ${RUN}`, code: `BS${RUN}`, invoicePrefix: `BS${RUN}`, isActive: true, vendorId: vendor.id });
    created.locations.push(store.id);
    const sp = await ServiceablePincode.create({ pincode: pin, city: 'Testville', state: 'TS', isActive: true, minimumOrder: 0, locationId: store.id });
    created.pincodes.push(sp.id);

    const customer = await User.create({ phone: phone(), role: 'customer', name: `Cust ${RUN}`, isVerified: true, isProfileComplete: true });
    created.users.push(customer.id);
    customerToken = generateToken({ id: customer.id, role: 'customer' });
    const addr = await Address.create({ userId: customer.id, fullName: 'Cust', addressLine: '1 St', city: 'Testville', pincode: pin, isDefault: true });
    created.addresses.push(addr.id);
    addressId = addr.id;
  });

  const confirm = () => as(customerToken).post('/bookings/confirm', {
    addressId, pickupDate: '2099-01-01', timeSlotId: crypto.randomUUID(),
  });

  it('passes the vendor-status gate while the vendor is active (fails later, not 409-suspended)', async () => {
    const res = await confirm();
    // Gate passed: it does NOT return the suspension 409.
    expect(res.body.message).not.toMatch(/not accepting new orders/i);
  });

  it('blocks the booking once the vendor is suspended (409)', async () => {
    const vendor = await Vendor.findOne({ where: { code: `BK${RUN}` } });
    await vendor.update({ status: 'suspended' });
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/not accepting new orders/i);
  });
});
