/**
 * SA-5 acceptance tests: platform offers — global (platform-funded) offer CRUD + validation,
 * moderation of vendor-funded offers, the super_admin guard, and — the crux — settlement
 * ATTRIBUTION: a platform-funded discount makes the vendor whole on the pre-discount amount
 * (platform absorbs it), while a vendor-funded discount and no-promo keep the prior math.
 *
 *   npx jest tests/integration/platform-offers.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Vendor } = require('../../src/models');
const { Booking } = require('../../src/models/booking.model');
const { PromoCode } = require('../../src/models/promocode.model');
const { OrderSettlement, LedgerEntry, VendorBalance, CommissionRule } = require('../../src/models/finance.model');
const settlement = require('../../src/services/settlement.service');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = () => `1${crypto.randomInt(100000000, 999999999)}`;
const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
  put: (p, b) => request(app).put(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
});

const created = { users: [], vendors: [], promos: [], bookings: [] };
let superToken; let adminToken; let vendorId;

beforeAll(async () => {
  const su = await User.create({ phone: phone(), role: 'super_admin', name: `SU ${RUN}`, isActive: true, isVerified: true });
  const ad = await User.create({ phone: phone(), role: 'admin', name: `AD ${RUN}`, isActive: true, isVerified: true });
  created.users.push(su.id, ad.id);
  superToken = generateToken({ id: su.id, role: 'super_admin' });
  adminToken = generateToken({ id: ad.id, role: 'admin' });
  const v = await Vendor.create({ name: `OfferV ${RUN}`, code: `OV${RUN}`, status: 'active', isActive: true });
  vendorId = v.id; created.vendors.push(v.id);
  // Deterministic 10% commission for this vendor.
  await CommissionRule.create({ vendorId, percent: 10, effectiveFrom: new Date(), isActive: true });
});

afterAll(async () => {
  if (created.bookings.length) {
    await LedgerEntry.destroy({ where: { bookingId: created.bookings } });
    await OrderSettlement.destroy({ where: { bookingId: created.bookings } });
    await Booking.destroy({ where: { id: created.bookings } });
  }
  if (created.vendors.length) {
    await LedgerEntry.destroy({ where: { vendorId: created.vendors } });
    await VendorBalance.destroy({ where: { vendorId: created.vendors } });
    await CommissionRule.destroy({ where: { vendorId: created.vendors } });
  }
  if (created.promos.length) await PromoCode.destroy({ where: { id: created.promos } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
});

describe('Global offer CRUD + validation', () => {
  let offerId;
  it('creates a global (platform-funded) offer', async () => {
    const res = await as(superToken).post('/admin/platform/offers', {
      code: `welcome${RUN}`, title: 'Welcome', discountType: 'percentage', discountValue: 20, maxDiscount: 100, minOrderAmount: 200,
    });
    expect(res.status).toBe(201);
    offerId = res.body.data.id; created.promos.push(offerId);
    expect(res.body.data.code).toBe(`WELCOME${RUN}`);
    expect(res.body.data.vendorId).toBeNull();
  });

  it('rejects a bad code (422) and a percentage over 100 (422)', async () => {
    expect((await as(superToken).post('/admin/platform/offers', { code: 'a b', title: 'x', discountValue: 5 })).status).toBe(422);
    expect((await as(superToken).post('/admin/platform/offers', { code: `PCT${RUN}`, title: 'x', discountType: 'percentage', discountValue: 150 })).status).toBe(422);
  });

  it('rejects a duplicate code (409)', async () => {
    const res = await as(superToken).post('/admin/platform/offers', { code: `WELCOME${RUN}`, title: 'dup', discountValue: 5 });
    expect(res.status).toBe(409);
  });

  it('lists by scope and edits a global offer', async () => {
    const globals = await as(superToken).get('/admin/platform/offers?scope=global');
    expect(globals.status).toBe(200);
    expect(globals.body.data.find((o) => o.id === offerId)?.fundedBy).toBe('platform');

    const upd = await as(superToken).put(`/admin/platform/offers/${offerId}`, { discountValue: 25 });
    expect(upd.status).toBe(200);
    expect(Number(upd.body.data.discountValue)).toBe(25);
  });
});

describe('Moderation of vendor-funded offers', () => {
  let vOfferId;
  beforeAll(async () => {
    const p = await PromoCode.create({ code: `VEND${RUN}`, title: 'Vendor promo', discountType: 'flat', discountValue: 50, validFrom: new Date(), validUntil: new Date(Date.now() + 86400000), vendorId, isActive: true });
    vOfferId = p.id; created.promos.push(p.id);
  });
  it('shows under scope=vendor with fundedBy vendor', async () => {
    const res = await as(superToken).get('/admin/platform/offers?scope=vendor');
    const mine = res.body.data.find((o) => o.id === vOfferId);
    expect(mine.fundedBy).toBe('vendor');
  });
  it('can pause it, but ignores economic edits', async () => {
    const res = await as(superToken).put(`/admin/platform/offers/${vOfferId}`, { isActive: false, discountValue: 999 });
    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(false);
    expect(Number(res.body.data.discountValue)).toBe(50); // unchanged — vendor's economics
  });
});

describe('super_admin guard', () => {
  it('blocks a plain admin (403)', async () => {
    expect((await as(adminToken).get('/admin/platform/offers')).status).toBe(403);
    expect((await as(adminToken).post('/admin/platform/offers', { code: `X${RUN}`, title: 'x', discountValue: 5 })).status).toBe(403);
  });
});

describe('Settlement attribution', () => {
  const makeBooking = async ({ total, discount, promoCodeId = null, n }) => {
    const b = await Booking.create({
      orderNumber: `TO${RUN}${n}`, subtotal: total + discount, discount, total, gstAmount: 0,
      paymentStatus: 'paid', vendorId, promoCodeId,
    });
    created.bookings.push(b.id);
    return b;
  };
  const settle = (booking) => sequelize.transaction((t) => settlement.settleOrder(booking, t));

  it('platform-funded: gross is pre-discount, vendor made whole, platform absorbs the discount', async () => {
    const globalPromo = await PromoCode.create({ code: `GP${RUN}`, title: 'G', discountType: 'flat', discountValue: 100, validFrom: new Date(), validUntil: new Date(Date.now() + 86400000), vendorId: null, isActive: true });
    created.promos.push(globalPromo.id);
    const b = await makeBooking({ total: 900, discount: 100, promoCodeId: globalPromo.id, n: 'P' });
    const { settlement: s } = await settle(b);

    expect(s.discountFundedBy).toBe('platform');
    expect(Number(s.grossPaise)).toBe(100000);        // (900 + 100) × 100
    expect(Number(s.commissionPaise)).toBe(10000);     // 10% of 1000
    expect(Number(s.vendorPayablePaise)).toBe(90000);  // vendor whole on pre-discount, minus commission

    const promoCost = await LedgerEntry.findOne({ where: { bookingId: b.id, account: 'platform_promo_cost' } });
    expect(promoCost).toBeTruthy();
    expect(Number(promoCost.amountPaise)).toBe(10000);  // ₹100 discount funded by platform
    const cash = await LedgerEntry.findOne({ where: { bookingId: b.id, account: 'cash_clearing' } });
    expect(Number(cash.amountPaise)).toBe(90000);       // only ₹900 was actually collected
  });

  it('vendor-funded: gross stays the collected total (prior math unchanged)', async () => {
    const vPromo = await PromoCode.create({ code: `VP${RUN}`, title: 'V', discountType: 'flat', discountValue: 100, validFrom: new Date(), validUntil: new Date(Date.now() + 86400000), vendorId, isActive: true });
    created.promos.push(vPromo.id);
    const b = await makeBooking({ total: 900, discount: 100, promoCodeId: vPromo.id, n: 'V' });
    const { settlement: s } = await settle(b);

    expect(s.discountFundedBy).toBe('vendor');
    expect(Number(s.grossPaise)).toBe(90000);          // collected total only
    expect(Number(s.vendorPayablePaise)).toBe(81000);  // 900 − 10%
    const promoCost = await LedgerEntry.findOne({ where: { bookingId: b.id, account: 'platform_promo_cost' } });
    expect(promoCost).toBeNull();
  });

  it('no promo: attribution is none', async () => {
    const b = await makeBooking({ total: 1000, discount: 0, promoCodeId: null, n: 'N' });
    const { settlement: s } = await settle(b);
    expect(s.discountFundedBy).toBe('none');
    expect(Number(s.grossPaise)).toBe(100000);
  });
});
