/**
 * SA-6 acceptance tests: reports & dashboard — the overview KPIs (GMV, commission, MRR/ARR,
 * payouts) move by the expected deltas when data is added, the per-vendor report aggregates
 * exactly and exports CSV, and the super_admin guard holds.
 *
 * Overview is a global rollup, so it is asserted by before/after DELTAS; the per-vendor
 * report is grouped, so that vendor's row is asserted exactly.
 *
 *   npx jest tests/integration/platform-reports.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Vendor } = require('../../src/models');
const { Booking } = require('../../src/models/booking.model');
const { OrderSettlement, LedgerEntry, VendorBalance, CommissionRule } = require('../../src/models/finance.model');
const SaasPlan = require('../../src/models/saas-plan.model');
const VendorSubscription = require('../../src/models/vendor-subscription.model');
const settlement = require('../../src/services/settlement.service');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `1${crypto.randomInt(100000000, 999999999)}`;
const as = (token) => ({ get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }) });

const created = { users: [], vendors: [], plans: [], bookings: [] };
let superToken; let adminToken; let vendorId;

const settle = (b) => sequelize.transaction((t) => settlement.settleOrder(b, t));
const makeBooking = async ({ total, discount = 0, n, promoCodeId = null }) => {
  const b = await Booking.create({ orderNumber: `RO${RUN}${n}`, subtotal: total + discount, discount, total, gstAmount: 0, paymentStatus: 'paid', vendorId, promoCodeId });
  created.bookings.push(b.id);
  return b;
};

beforeAll(async () => {
  const su = await User.create({ phone: phone(), role: 'super_admin', name: `SU ${RUN}`, isActive: true, isVerified: true });
  const ad = await User.create({ phone: phone(), role: 'admin', name: `AD ${RUN}`, isActive: true, isVerified: true });
  created.users.push(su.id, ad.id);
  superToken = generateToken({ id: su.id, role: 'super_admin' });
  adminToken = generateToken({ id: ad.id, role: 'admin' });
  const v = await Vendor.create({ name: `RepV ${RUN}`, code: `RV${RUN}`, status: 'active', isActive: true });
  vendorId = v.id; created.vendors.push(v.id);
  await CommissionRule.create({ vendorId, percent: 10, effectiveFrom: new Date(), isActive: true });
});

afterAll(async () => {
  if (created.bookings.length) {
    await LedgerEntry.destroy({ where: { bookingId: created.bookings } });
    await OrderSettlement.destroy({ where: { bookingId: created.bookings } });
    await Booking.destroy({ where: { id: created.bookings } });
  }
  if (created.vendors.length) {
    await VendorBalance.destroy({ where: { vendorId: created.vendors } });
    await CommissionRule.destroy({ where: { vendorId: created.vendors } });
    await VendorSubscription.destroy({ where: { vendorId: created.vendors } });
  }
  if (created.plans.length) await SaasPlan.destroy({ where: { id: created.plans } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
});

describe('overview KPIs move by the expected delta', () => {
  it('GMV, commission and order count rise after settling orders', async () => {
    const before = (await as(superToken).get('/admin/platform/reports/overview')).body.data;
    await settle(await makeBooking({ total: 1000, n: 'A' }));
    await settle(await makeBooking({ total: 2000, n: 'B' }));
    const after = (await as(superToken).get('/admin/platform/reports/overview')).body.data;

    expect(after.gmv.allTimePaise - before.gmv.allTimePaise).toBe(300000);       // ₹3000
    expect(after.commissionEarnedPaise - before.commissionEarnedPaise).toBe(30000); // 10%
    expect(after.gmv.orders - before.gmv.orders).toBe(2);
  });

  it('MRR rises by the monthly-normalised subscription value (internal excluded)', async () => {
    const before = (await as(superToken).get('/admin/platform/reports/overview')).body.data;
    const plan = await SaasPlan.create({ name: `RP ${RUN}`, code: `RP${RUN}`, priceMonthlyPaise: 49900, priceYearlyPaise: 120000, commissionPercent: 10 });
    created.plans.push(plan.id);
    await VendorSubscription.create({ vendorId, planId: plan.id, status: 'active', billingCycle: 'monthly', payoutCadenceSnapshot: 'weekly' });
    const after = (await as(superToken).get('/admin/platform/reports/overview')).body.data;
    expect(after.subscriptions.mrrPaise - before.subscriptions.mrrPaise).toBe(49900);
    expect(after.subscriptions.arrPaise - before.subscriptions.arrPaise).toBe(49900 * 12);
  });
});

describe('per-vendor report', () => {
  it('aggregates this vendor exactly', async () => {
    const res = await as(superToken).get('/admin/platform/reports/vendors');
    expect(res.status).toBe(200);
    const mine = res.body.data.rows.find((r) => r.vendorId === vendorId);
    expect(mine).toBeTruthy();
    expect(mine.orders).toBe(2);
    expect(mine.grossPaise).toBe(300000);
    expect(mine.commissionPaise).toBe(30000);
    expect(mine.vendorPayablePaise).toBe(270000);
  });

  it('exports CSV with a header', async () => {
    const res = await as(superToken).get('/admin/platform/reports/vendors?format=csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/csv/);
    expect(res.text.split('\n')[0]).toBe('vendor,code,orders,gross,discount,commission,vendor_payable');
  });

  it('honours a from/to window that excludes everything', async () => {
    const res = await as(superToken).get('/admin/platform/reports/vendors?from=2000-01-01&to=2000-01-02');
    expect(res.status).toBe(200);
    expect(res.body.data.rows.find((r) => r.vendorId === vendorId)).toBeFalsy();
  });
});

describe('super_admin guard', () => {
  it('blocks a plain admin from reports (403)', async () => {
    expect((await as(adminToken).get('/admin/platform/reports/overview')).status).toBe(403);
    expect((await as(adminToken).get('/admin/platform/reports/vendors')).status).toBe(403);
  });
});
