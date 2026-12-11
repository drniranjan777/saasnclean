/**
 * MV-3 — per-merchant customers + wallet (global balance, tagged credits).
 *
 * Proves: the wallet BALANCE stays global (one per user, both merchants credit the same balance); wallet
 * PACKAGES are per-merchant; admin CREDITS are tagged with the funding merchant and the credit history is
 * scoped to it; a merchant's bulk-credit only reaches its own customers; and the Customers list / detail is
 * scoped to the merchant's own buyers.
 *
 *   npx jest tests/integration/vendor-wallet.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, Booking, Wallet, WalletPackage, WalletTransaction } = require('../../src/models');
const { generateOrderNumber } = require('../../src/utils/helpers');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const API = '/api/v1';
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
  put: (p, b) => request(app).put(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
});
const bodyHas = (res, id) => JSON.stringify(res.body).includes(id);

let vendorA; let vendorB; let storeA; let storeB; let tokenA; let tokenB; let custToken;
let custA; let custB; let pkgA; let pkgB;
const created = { users: [], locations: [], vendors: [], bookings: [] };

beforeAll(async () => {
  const a = await Vendor.create({ name: `Wal A ${RUN}`, code: `WA${RUN}`.slice(0, 16), status: 'active' });
  const b = await Vendor.create({ name: `Wal B ${RUN}`, code: `WB${RUN}`.slice(0, 16), status: 'active' });
  vendorA = a.id; vendorB = b.id; created.vendors.push(vendorA, vendorB);

  const sa = await Location.create({ name: `Wal Store A ${RUN}`, code: `WSA${RUN}`, invoicePrefix: `WSA${RUN}`, vendorId: vendorA });
  const sb = await Location.create({ name: `Wal Store B ${RUN}`, code: `WSB${RUN}`, invoicePrefix: `WSB${RUN}`, vendorId: vendorB });
  storeA = sa.id; storeB = sb.id; created.locations.push(storeA, storeB);

  const ownerA = await User.create({ name: `Wal OA ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorA, isActive: true, isVerified: true });
  const ownerB = await User.create({ name: `Wal OB ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorB, isActive: true, isVerified: true });
  const cA = await User.create({ name: `Wal CustA ${RUN}`, phone: mobile(), role: 'customer', isActive: true, isVerified: true });
  const cB = await User.create({ name: `Wal CustB ${RUN}`, phone: mobile(), role: 'customer', isActive: true, isVerified: true });
  custA = cA.id; custB = cB.id;
  created.users.push(ownerA.id, ownerB.id, custA, custB);
  tokenA = generateToken({ id: ownerA.id, role: 'vendor' });
  tokenB = generateToken({ id: ownerB.id, role: 'vendor' });
  custToken = generateToken({ id: custA, role: 'customer' });

  // Each customer becomes "a merchant's customer" by ordering at that merchant's store (vendorId derives
  // from the store via a Booking hook).
  const ba = await Booking.create({ orderNumber: await generateOrderNumber(), locationId: storeA, userId: custA, customerName: 'WalCustA', customerPhone: '9000000001', paymentMethod: 'cod', paymentStatus: 'pending' });
  const bb = await Booking.create({ orderNumber: await generateOrderNumber(), locationId: storeB, userId: custB, customerName: 'WalCustB', customerPhone: '9000000002', paymentMethod: 'cod', paymentStatus: 'pending' });
  created.bookings.push(ba.id, bb.id);

  pkgA = (await WalletPackage.create({ name: `Pack A ${RUN}`, payAmount: 500, creditAmount: 600, bonusAmount: 100, vendorId: vendorA })).id;
  pkgB = (await WalletPackage.create({ name: `Pack B ${RUN}`, payAmount: 500, creditAmount: 600, bonusAmount: 100, vendorId: vendorB })).id;
});

afterAll(async () => {
  await WalletTransaction.destroy({ where: { userId: [custA, custB] } });
  await Wallet.destroy({ where: { userId: [custA, custB] } });
  await WalletPackage.destroy({ where: { vendorId: [vendorA, vendorB] } });
  if (created.bookings.length) await Booking.destroy({ where: { id: created.bookings } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('wallet packages are per-merchant', () => {
  it('a merchant lists only its own packages', async () => {
    const res = await as(tokenA).get('/vendor/wallet/packages');
    expect(res.status).toBe(200);
    expect(bodyHas(res, pkgA)).toBe(true);
    expect(bodyHas(res, pkgB)).toBe(false);
  });

  it('a merchant creates a package stamped with its vendor', async () => {
    const res = await as(tokenA).post('/vendor/packages', { name: `New A ${RUN}`, payAmount: 1000, creditAmount: 1200 });
    expect(res.status).toBe(201);
    expect(res.body.data.vendorId).toBe(vendorA);
  });

  it('a merchant cannot edit another merchant\'s package (404)', async () => {
    const res = await as(tokenA).put(`/vendor/packages/${pkgB}`, { name: 'Hijack' });
    expect(res.status).toBe(404);
  });

  it('the customer sees the resolved store\'s merchant packages', async () => {
    const res = await as(custToken).get(`/wallet/packages?locationId=${storeA}`);
    expect(res.status).toBe(200);
    expect(bodyHas(res, pkgA)).toBe(true);
    expect(bodyHas(res, pkgB)).toBe(false);
  });
});

describe('credits are tagged and the balance stays global', () => {
  it('both merchants credit the SAME wallet, each tagged to itself', async () => {
    const r1 = await as(tokenA).post('/vendor/wallet/credit-user', { userId: custA, amount: 50, reason: 'A promo' });
    expect(r1.status).toBe(200);
    const r2 = await as(tokenB).post('/vendor/wallet/credit-user', { userId: custA, amount: 30, reason: 'B promo' });
    expect(r2.status).toBe(200);

    // One global wallet holds both credits.
    const wallet = await Wallet.findOne({ where: { userId: custA } });
    expect(parseFloat(wallet.balance)).toBe(80);

    // Each credit is tagged to the merchant that funded it.
    const aTxn = await WalletTransaction.findOne({ where: { userId: custA, vendorId: vendorA, referenceType: 'admin_credit' } });
    const bTxn = await WalletTransaction.findOne({ where: { userId: custA, vendorId: vendorB, referenceType: 'admin_credit' } });
    expect(parseFloat(aTxn.amount)).toBe(50);
    expect(parseFloat(bTxn.amount)).toBe(30);
  });

  it('credit history shows only the merchant\'s own credits', async () => {
    const resA = await as(tokenA).get('/vendor/wallet/credit-history');
    expect(resA.status).toBe(200);
    const descsA = resA.body.data.transactions.map((t) => t.description).join('|');
    expect(descsA).toContain('A promo');
    expect(descsA).not.toContain('B promo');

    const resB = await as(tokenB).get('/vendor/wallet/credit-history');
    const descsB = resB.body.data.transactions.map((t) => t.description).join('|');
    expect(descsB).toContain('B promo');
    expect(descsB).not.toContain('A promo');
  });

  it('bulk credit reaches only the merchant\'s own customers', async () => {
    const res = await as(tokenA).post('/vendor/wallet/credit-bulk', { target: 'all', amount: 10, reason: `bulk ${RUN}` });
    expect(res.status).toBe(200);
    // custB is not vendor A's customer, so A's bulk credit must not touch custB.
    const bWallet = await Wallet.findOne({ where: { userId: custB } });
    expect(bWallet == null || parseFloat(bWallet.balance) === 0).toBe(true);
    const leaked = await WalletTransaction.findOne({ where: { userId: custB, description: `Admin Credit: bulk ${RUN}` } });
    expect(leaked).toBeNull();
  });
});

describe('the customers list is scoped to the merchant\'s buyers', () => {
  it('a merchant lists only its own customers', async () => {
    const resA = await as(tokenA).get('/vendor/users');
    expect(resA.status).toBe(200);
    expect(bodyHas(resA, custA)).toBe(true);
    expect(bodyHas(resA, custB)).toBe(false);
  });

  it('a merchant cannot open a non-customer\'s detail (404)', async () => {
    const res = await as(tokenA).get(`/vendor/users/${custB}`);
    expect(res.status).toBe(404);
  });
});
