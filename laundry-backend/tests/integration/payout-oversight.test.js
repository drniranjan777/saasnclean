/**
 * SA-4 acceptance tests: payout oversight — cadence period keys, the scheduled payout cycle
 * (auto-opens withdrawal requests per cadence, idempotent, respects balance/cadence/internal),
 * the transactions (ledger) explorer with filters + CSV, and plan cadence validation.
 *
 *   npx jest tests/integration/payout-oversight.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { User, Vendor } = require('../../src/models');
const { VendorBalance, Withdrawal, LedgerEntry, PlatformFinanceSetting } = require('../../src/models/finance.model');
const SaasPlan = require('../../src/models/saas-plan.model');
const VendorSubscription = require('../../src/models/vendor-subscription.model');
const payout = require('../../src/services/payout.service');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `1${crypto.randomInt(100000000, 999999999)}`;
const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
});

const created = { users: [], vendors: [], plans: [] };
let superToken; let suId;

const makeVendorOnPlan = async ({ cadence = 'weekly', availablePaise = 0, internal = false }) => {
  const v = await Vendor.create({ name: `Pay ${RUN}${crypto.randomBytes(2).toString('hex')}`, code: `PY${crypto.randomBytes(3).toString('hex').toUpperCase()}`, status: 'active', isActive: true });
  created.vendors.push(v.id);
  const plan = await SaasPlan.create({ name: `PP ${RUN}`, code: `PP${crypto.randomBytes(3).toString('hex').toUpperCase()}`, commissionPercent: 10, payoutCadence: cadence, minPayoutPaise: 10000, isInternal: internal });
  created.plans.push(plan.id);
  await VendorSubscription.create({ vendorId: v.id, planId: plan.id, status: 'active', billingCycle: 'monthly', payoutCadenceSnapshot: cadence });
  await VendorBalance.create({ vendorId: v.id, pendingPaise: 0, availablePaise, reservedPaise: 0, paidPaise: 0 });
  return v;
};

beforeAll(async () => {
  const su = await User.create({ phone: phone(), role: 'super_admin', name: `SU ${RUN}`, isActive: true, isVerified: true });
  suId = su.id; created.users.push(su.id);
  superToken = generateToken({ id: su.id, role: 'super_admin' });
  // Ensure payouts settings exist with a low minimum so the cycle can open requests.
  const s = await PlatformFinanceSetting.findOne({ order: [['created_at', 'ASC']] });
  if (s) { await s.update({ minWithdrawalPaise: 10000 }); }
});

afterAll(async () => {
  if (created.vendors.length) {
    await LedgerEntry.destroy({ where: { vendorId: created.vendors } });
    await Withdrawal.destroy({ where: { vendorId: created.vendors } });
    await VendorBalance.destroy({ where: { vendorId: created.vendors } });
    await VendorSubscription.destroy({ where: { vendorId: created.vendors } });
  }
  if (created.plans.length) await SaasPlan.destroy({ where: { id: created.plans } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
});

describe('cadence period keys', () => {
  it('formats daily / weekly / monthly keys', () => {
    const d = new Date('2026-03-05T10:00:00Z');
    expect(payout.periodKey('daily', d)).toBe('2026-03-05');
    expect(payout.periodKey('monthly', d)).toBe('2026-03');
    expect(payout.periodKey('weekly', d)).toMatch(/^2026-W\d{2}$/);
  });
});

describe('scheduled payout cycle', () => {
  it('opens a withdrawal for a weekly vendor with enough balance, and is idempotent in the same period', async () => {
    const v = await makeVendorOnPlan({ cadence: 'weekly', availablePaise: 500000 });
    const r1 = await payout.runPayoutCycle({ actorId: suId, cadence: 'weekly' });
    const mine = r1.opened.find((o) => o.vendorId === v.id);
    expect(mine).toBeTruthy();
    expect(mine.amountPaise).toBe(500000);

    const w = await Withdrawal.findOne({ where: { vendorId: v.id } });
    expect(w.status).toBe('reserved');
    const bal = await VendorBalance.findOne({ where: { vendorId: v.id } });
    expect(Number(bal.availablePaise)).toBe(0);      // reserved out
    expect(Number(bal.reservedPaise)).toBe(500000);

    // Second run in the same period opens nothing new for this vendor.
    const r2 = await payout.runPayoutCycle({ actorId: suId, cadence: 'weekly' });
    expect(r2.opened.find((o) => o.vendorId === v.id)).toBeFalsy();
    expect(await Withdrawal.count({ where: { vendorId: v.id } })).toBe(1);
  });

  it('skips a vendor below the minimum and respects the cadence filter', async () => {
    const low = await makeVendorOnPlan({ cadence: 'weekly', availablePaise: 500 }); // below 10000 min
    const daily = await makeVendorOnPlan({ cadence: 'daily', availablePaise: 500000 });
    const r = await payout.runPayoutCycle({ actorId: suId, cadence: 'weekly' });
    expect(r.opened.find((o) => o.vendorId === low.id)).toBeFalsy();
    expect(r.opened.find((o) => o.vendorId === daily.id)).toBeFalsy(); // filtered out (daily)
    expect(await Withdrawal.count({ where: { vendorId: low.id } })).toBe(0);
  });

  it('skips an internal-plan vendor', async () => {
    const v = await makeVendorOnPlan({ cadence: 'daily', availablePaise: 500000, internal: true });
    const r = await payout.runPayoutCycle({ actorId: suId });
    expect(r.opened.find((o) => o.vendorId === v.id)).toBeFalsy();
    expect(r.skipped.find((s) => s.vendorId === v.id && /internal/.test(s.reason))).toBeTruthy();
  });

  it('is callable via the super_admin endpoint', async () => {
    const res = await as(superToken).post('/admin/platform/finance/run-payout-cycle', { cadence: 'monthly' });
    expect(res.status).toBe(200);
    expect(res.body.data.counts).toHaveProperty('opened');
  });
});

describe('transactions explorer', () => {
  it('lists ledger entries with a total, filtered by vendor', async () => {
    const v = await makeVendorOnPlan({ cadence: 'weekly', availablePaise: 500000 });
    await payout.runPayoutCycle({ actorId: suId, cadence: 'weekly' }); // creates reserved w (no ledger yet)
    // Post a ledger entry directly to assert the explorer reads it.
    await LedgerEntry.create({ groupId: crypto.randomUUID(), vendorId: v.id, account: 'vendor_payable', amountPaise: 12345, entryType: 'accrual', note: `t ${RUN}` });

    const res = await as(superToken).get(`/admin/platform/finance/transactions?vendorId=${v.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBeGreaterThanOrEqual(1);
    const row = res.body.data.rows.find((r) => r.note === `t ${RUN}`);
    expect(row).toBeTruthy();
    expect(row.amount).toBe(123.45); // paise → rupees
  });

  it('exports CSV', async () => {
    const res = await as(superToken).get('/admin/platform/finance/transactions?format=csv&limit=5');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/csv/);
    expect(res.text.split('\n')[0]).toContain('account');
  });
});

describe('plan cadence validation', () => {
  it('rejects an invalid cadence on create (422)', async () => {
    const res = await as(superToken).post('/admin/platform/plans', { name: 'BadCad', code: `BC${RUN}`, payoutCadence: 'hourly' });
    expect(res.status).toBe(422);
  });

  it('stores a valid cadence + min payout', async () => {
    const res = await as(superToken).post('/admin/platform/plans', { name: 'GoodCad', code: `GC${RUN}`, payoutCadence: 'daily', minPayoutPaise: 5000 });
    expect(res.status).toBe(201);
    created.plans.push(res.body.data.id);
    expect(res.body.data.payoutCadence).toBe('daily');
    expect(res.body.data.minPayoutPaise).toBe(5000);
  });
});
