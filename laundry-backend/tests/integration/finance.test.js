/**
 * Marketplace Phase 4 (financial platform) acceptance tests: commission snapshot,
 * immutable double-entry ledger, vendor balances, the withdrawal state machine with
 * maker-checker, and the payout gate.
 *
 * Self-cleaning; runs against the dev database through the real app (supertest). It
 * settles only its OWN orders (never the global run) so unrelated data is untouched.
 *   npx jest tests/integration/finance.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, Booking } = require('../../src/models');
const {
  CommissionRule, OrderSettlement, LedgerEntry, VendorBalance, Withdrawal, PlatformFinanceSetting,
} = require('../../src/models/finance.model');
const { generateOrderNumber } = require('../../src/utils/helpers');
const settlement = require('../../src/services/settlement.service');
const withdrawalService = require('../../src/services/withdrawal.service');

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
const { Op } = require('sequelize');

let makerToken; let checkerToken; let ownerToken; let maker;
let vendorA; let vendorB; let storeA; let storeB; let orderA; let orderB; let ownerA;
const created = { vendors: [], locations: [], bookings: [], users: [] };
let savedHoldDays; let savedPayouts;

const mkOrder = async (locationId) => {
  const b = await Booking.create({ orderNumber: await generateOrderNumber(), locationId, customerName: 'T', customerPhone: phone(), paymentMethod: 'upi', paymentStatus: 'paid', total: 500 });
  created.bookings.push(b.id); return b;
};
const settle = (bookingId) => sequelize.transaction(async (t) => {
  const b = await Booking.findByPk(bookingId, { lock: t.LOCK.UPDATE, transaction: t });
  return settlement.settleOrder(b, t);
});

beforeAll(async () => {
  maker = await User.create({ phone: phone(), role: 'admin', name: 'Maker', isActive: true, isVerified: true });
  const checker = await User.create({ phone: phone(), role: 'admin', name: 'Checker', isActive: true, isVerified: true });
  created.users.push(maker.id, checker.id);
  makerToken = generateToken({ id: maker.id, role: 'admin' });
  checkerToken = generateToken({ id: checker.id, role: 'admin' });

  vendorA = await Vendor.create({ name: `Fin A ${RUN}`, code: `FA${RUN}`, status: 'active', isActive: true });
  vendorB = await Vendor.create({ name: `Fin B ${RUN}`, code: `FB${RUN}`, status: 'active', isActive: true });
  created.vendors.push(vendorA.id, vendorB.id);

  ownerA = await User.create({ phone: phone(), role: 'vendor', vendorId: vendorA.id, name: 'Owner A', isActive: true, isVerified: true });
  created.users.push(ownerA.id);
  ownerToken = generateToken({ id: ownerA.id, role: 'vendor' });

  storeA = await Location.create({ name: `Fin Store A ${RUN}`, code: `FSA${crypto.randomInt(1000, 9999)}`, invoicePrefix: `FSA${crypto.randomInt(1000, 9999)}`, isActive: true, vendorId: vendorA.id });
  storeB = await Location.create({ name: `Fin Store B ${RUN}`, code: `FSB${crypto.randomInt(1000, 9999)}`, invoicePrefix: `FSB${crypto.randomInt(1000, 9999)}`, isActive: true, vendorId: vendorB.id });
  created.locations.push(storeA.id, storeB.id);

  // Vendor B gets a 20% rule; A uses the platform default (10%).
  await as(makerToken).post('/admin/finance/commission-rules', { vendorId: vendorB.id, percent: 20 });

  // Zero the hold period so settlements can be released immediately, and keep payouts off.
  const s = await PlatformFinanceSetting.findOne({ order: [['created_at', 'ASC']] });
  savedHoldDays = s.holdDays; savedPayouts = s.payoutsEnabled;
  await as(makerToken).put('/admin/finance/settings', { holdDays: 0, payoutsEnabled: false });

  orderA = await mkOrder(storeA.id);
  orderB = await mkOrder(storeB.id);
  await settle(orderA.id);
  await settle(orderB.id);
  await settlement.releaseMatured();
});

afterAll(async () => {
  await as(makerToken).put('/admin/finance/settings', { holdDays: savedHoldDays, payoutsEnabled: savedPayouts });
  const vids = created.vendors;
  await LedgerEntry.destroy({ where: { vendorId: { [Op.in]: vids } } });
  await Withdrawal.destroy({ where: { vendorId: { [Op.in]: vids } } });
  await OrderSettlement.destroy({ where: { vendorId: { [Op.in]: vids } } });
  await VendorBalance.destroy({ where: { vendorId: { [Op.in]: vids } } });
  await CommissionRule.destroy({ where: { vendorId: { [Op.in]: vids } } });
  if (created.bookings.length) await Booking.destroy({ where: { id: created.bookings } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  await Vendor.destroy({ where: { id: vids } });
});

describe('Commission & settlement', () => {
  it('snapshots the platform-default commission (10%) and vendor payable', async () => {
    const s = await OrderSettlement.findOne({ where: { bookingId: orderA.id } });
    expect(s.grossPaise).toBe(50000);
    expect(s.commissionPaise).toBe(5000);       // 10% of 500
    expect(s.vendorPayablePaise).toBe(45000);   // 450 to the vendor
    expect(Number(s.commissionPercent)).toBe(10);
  });

  it('uses the vendor-specific commission rule (20%)', async () => {
    const s = await OrderSettlement.findOne({ where: { bookingId: orderB.id } });
    expect(s.commissionPaise).toBe(10000);      // 20% of 500
    expect(s.vendorPayablePaise).toBe(40000);
  });

  it('posts a balanced double-entry ledger group for the order', async () => {
    const rows = await LedgerEntry.findAll({ where: { bookingId: orderA.id } });
    expect(rows.length).toBeGreaterThanOrEqual(3);
    const sum = rows.reduce((acc, r) => acc + r.amountPaise, 0);
    expect(sum).toBe(0);
    const byAccount = Object.fromEntries(rows.map((r) => [r.account, r.amountPaise]));
    expect(byAccount.cash_clearing).toBe(50000);
    expect(byAccount.platform_commission).toBe(-5000);
    expect(byAccount.vendor_payable).toBe(-45000);
  });
});

describe('Balance lifecycle', () => {
  it('moves the vendor payable from pending to available after release', async () => {
    const bal = await settlement.getVendorBalance(vendorA.id);
    expect(bal.pending).toBe(0);
    expect(bal.available).toBe(450);
  });

  it('exposes the balance on the vendor API', async () => {
    const res = await as(ownerToken).get('/vendor/balance');
    expect(res.status).toBe(200);
    expect(res.body.data.available).toBe(450);
  });
});

describe('Withdrawal state machine', () => {
  it('reserves funds on request (vendor)', async () => {
    const res = await as(ownerToken).post('/vendor/withdrawals', { amount: 200 });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('reserved');
    const bal = await settlement.getVendorBalance(vendorA.id);
    expect(bal.available).toBe(250);
    expect(bal.reserved).toBe(200);
  });

  it('enforces maker-checker on approval', async () => {
    // A withdrawal requested by the maker admin cannot be approved by the same admin.
    const { withdrawal } = await withdrawalService.requestWithdrawal({ vendorId: vendorB.id, amountRupees: 100, requestedBy: maker.id });
    const same = await as(makerToken).post(`/admin/finance/withdrawals/${withdrawal.id}/approve`);
    expect(same.status).toBe(403);
    const diff = await as(checkerToken).post(`/admin/finance/withdrawals/${withdrawal.id}/approve`);
    expect(diff.status).toBe(200);
    expect(diff.body.data.status).toBe('approved');
  });

  it('gates the payout until payouts are enabled, then records it (never calls a gateway)', async () => {
    const list = await as(makerToken).get(`/admin/finance/withdrawals?vendorId=${vendorA.id}`);
    const w = list.body.data.find((x) => x.status === 'reserved');
    await as(checkerToken).post(`/admin/finance/withdrawals/${w.id}/approve`);

    const gated = await as(makerToken).post(`/admin/finance/withdrawals/${w.id}/mark-paid`, { reference: 'manual-123' });
    expect(gated.status).toBe(409); // payouts disabled

    await as(makerToken).put('/admin/finance/settings', { payoutsEnabled: true });
    const noRef = await as(makerToken).post(`/admin/finance/withdrawals/${w.id}/mark-paid`, {});
    expect(noRef.status).toBe(422); // reference required

    const paid = await as(makerToken).post(`/admin/finance/withdrawals/${w.id}/mark-paid`, { reference: 'utr-xyz-789' });
    expect(paid.status).toBe(200);
    expect(paid.body.data.status).toBe('paid');

    const bal = await settlement.getVendorBalance(vendorA.id);
    expect(bal.reserved).toBe(0);
    expect(bal.paid).toBe(200);

    // The payout ledger group balances too.
    const rows = await LedgerEntry.findAll({ where: { withdrawalId: w.id } });
    expect(rows.reduce((a, r) => a + r.amountPaise, 0)).toBe(0);
  });

  it('releases reserved funds back to available on reject', async () => {
    const req = await as(ownerToken).post('/vendor/withdrawals', { amount: 150 });
    const rej = await as(makerToken).post(`/admin/finance/withdrawals/${req.body.data.id}/reject`, { reason: 'test' });
    expect(rej.status).toBe(200);
    expect(rej.body.data.status).toBe('rejected');
    const bal = await settlement.getVendorBalance(vendorA.id);
    expect(bal.reserved).toBe(0);
    expect(bal.available).toBe(250);
  });

  it('rejects an amount above the available balance and below the minimum', async () => {
    const tooBig = await as(ownerToken).post('/vendor/withdrawals', { amount: 99999 });
    expect(tooBig.status).toBe(400);
    const tooSmall = await as(ownerToken).post('/vendor/withdrawals', { amount: 1 });
    expect(tooSmall.status).toBe(400); // below ₹100 minimum
  });
});
