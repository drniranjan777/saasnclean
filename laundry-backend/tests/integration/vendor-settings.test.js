/**
 * MV-4 — per-merchant settings cluster: GST, Services (wash types), FAQ, Serviceable Areas, Invoice settings.
 *
 * Proves each is scoped to the caller's vendor: a merchant reads/writes only its own rows, cannot touch
 * another vendor's, two merchants may share a service code and a pincode, each vendor has its own default
 * service, and a merchant's invoice settings are per-store (never the platform global row).
 *
 *   npx jest tests/integration/vendor-settings.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, Service, FAQ, ServiceablePincode } = require('../../src/models');
const GstSettings = require('../../src/models/gst-settings.model');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const API = '/api/v1';
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
  put: (p, b) => request(app).put(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
  del: (p) => request(app).delete(API + p).set({ Authorization: `Bearer ${token}` }),
});
const bodyHas = (res, id) => JSON.stringify(res.body).includes(id);

let vendorA; let vendorB; let storeA; let storeB; let tokenA; let tokenB;
let svcA; let svcB; let faqA; let faqB; let pinB;
const created = { users: [], locations: [], vendors: [] };

beforeAll(async () => {
  const a = await Vendor.create({ name: `Set A ${RUN}`, code: `SA${RUN}`.slice(0, 16), status: 'active' });
  const b = await Vendor.create({ name: `Set B ${RUN}`, code: `SB${RUN}`.slice(0, 16), status: 'active' });
  vendorA = a.id; vendorB = b.id; created.vendors.push(vendorA, vendorB);

  const sa = await Location.create({ name: `Set Store A ${RUN}`, code: `STA${RUN}`, invoicePrefix: `STA${RUN}`, vendorId: vendorA });
  const sb = await Location.create({ name: `Set Store B ${RUN}`, code: `STB${RUN}`, invoicePrefix: `STB${RUN}`, vendorId: vendorB });
  storeA = sa.id; storeB = sb.id; created.locations.push(storeA, storeB);

  const ownerA = await User.create({ name: `Set OA ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorA, isActive: true, isVerified: true });
  const ownerB = await User.create({ name: `Set OB ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorB, isActive: true, isVerified: true });
  created.users.push(ownerA.id, ownerB.id);
  tokenA = generateToken({ id: ownerA.id, role: 'vendor' });
  tokenB = generateToken({ id: ownerB.id, role: 'vendor' });

  svcA = (await Service.create({ name: 'Dry Clean', code: `DC${RUN}`, vendorId: vendorA, isDefault: true })).id;
  svcB = (await Service.create({ name: 'Dry Clean', code: `DC${RUN}`, vendorId: vendorB, isDefault: true })).id; // same code, different vendor
  faqA = (await FAQ.create({ question: `Q A ${RUN}?`, answer: 'A', vendorId: vendorA, sortOrder: 1 })).id;
  faqB = (await FAQ.create({ question: `Q B ${RUN}?`, answer: 'B', vendorId: vendorB, sortOrder: 1 })).id;
  await ServiceablePincode.create({ pincode: `5600${RUN.slice(0, 2)}`, city: 'CityA', vendorId: vendorA, locationId: storeA });
  pinB = (await ServiceablePincode.create({ pincode: `5600${RUN.slice(0, 2)}`, city: 'CityB', vendorId: vendorB, locationId: storeB })).id; // same pincode, different vendor
});

afterAll(async () => {
  await Service.destroy({ where: { vendorId: [vendorA, vendorB] } });
  await FAQ.destroy({ where: { vendorId: [vendorA, vendorB] } });
  await ServiceablePincode.destroy({ where: { vendorId: [vendorA, vendorB] } });
  await GstSettings.destroy({ where: { vendorId: [vendorA, vendorB] } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('GST settings are per-merchant', () => {
  it('creates and returns the caller-vendor\'s own GST row', async () => {
    const r1 = await as(tokenA).get('/vendor/gst');
    expect(r1.status).toBe(200);
    expect(r1.body.data.vendorId).toBe(vendorA);

    await as(tokenA).put('/vendor/gst', { gstRate: 5, gstType: 'exclusive', hsnCode: '9971', isEnabled: true, gstin: 'A-GSTIN' });
    const a = await as(tokenA).get('/vendor/gst');
    const b = await as(tokenB).get('/vendor/gst');
    expect(Number(a.body.data.gstRate)).toBe(5);        // A's change
    expect(b.body.data.vendorId).toBe(vendorB);
    expect(Number(b.body.data.gstRate)).not.toBe(5);    // B unaffected (its own default row)
  });
});

describe('services (wash types) are per-merchant', () => {
  it('lists only the caller\'s services', async () => {
    const res = await as(tokenA).get('/vendor/services');
    expect(res.status).toBe(200);
    expect(bodyHas(res, svcA)).toBe(true);
    expect(bodyHas(res, svcB)).toBe(false);
  });

  it('allows the same code for two different merchants, but not twice within one', async () => {
    const r1 = await as(tokenA).post('/vendor/services', { name: 'Steam', code: `ST${RUN}` });
    expect(r1.status).toBe(201);
    expect(r1.body.data.vendorId).toBe(vendorA);
    const r2 = await as(tokenB).post('/vendor/services', { name: 'Steam', code: `ST${RUN}` });
    expect(r2.status).toBe(201);
    const r3 = await as(tokenA).post('/vendor/services', { name: 'Steam 2', code: `ST${RUN}` });
    expect(r3.status).toBe(409);
  });

  it('refuses editing another merchant\'s service (404)', async () => {
    const res = await as(tokenA).put(`/vendor/services/${svcB}`, { name: 'Hijack' });
    expect(res.status).toBe(404);
  });

  it('keeps each merchant\'s default service independent', async () => {
    // Make A's new "Steam" the default; B's default (svcB) must stay default.
    const list = await as(tokenA).get('/vendor/services');
    const steamA = list.body.data.find((s) => s.code === `ST${RUN}`.toUpperCase()); // serviceInput upper-cases codes
    await as(tokenA).put(`/vendor/services/${steamA.id}`, { isDefault: true });
    const bDefault = await Service.findByPk(svcB);
    expect(bDefault.isDefault).toBe(true); // unchanged
    const aOldDefault = await Service.findByPk(svcA);
    expect(aOldDefault.isDefault).toBe(false); // moved within vendor A only
  });
});

describe('FAQ is per-merchant', () => {
  it('lists only the caller\'s FAQ', async () => {
    const res = await as(tokenA).get('/vendor/faqs');
    expect(res.status).toBe(200);
    expect(bodyHas(res, faqA)).toBe(true);
    expect(bodyHas(res, faqB)).toBe(false);
  });

  it('refuses editing another merchant\'s FAQ (404)', async () => {
    const res = await as(tokenA).put(`/vendor/faqs/${faqB}`, { question: 'Hijack?' });
    expect(res.status).toBe(404);
  });
});

describe('serviceable areas are per-merchant', () => {
  it('lists only the caller\'s pincodes', async () => {
    const res = await as(tokenA).get('/vendor/pincodes');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain('CityA');
    expect(JSON.stringify(res.body)).not.toContain('CityB');
  });

  it('refuses deleting another merchant\'s pincode (404)', async () => {
    const res = await as(tokenA).del(`/vendor/pincodes/${pinB}`);
    expect(res.status).toBe(404);
  });
});

describe('invoice settings are per-store and never the global row', () => {
  it('loads a merchant\'s own store settings', async () => {
    const res = await as(tokenA).get(`/vendor/invoice-settings?locationId=${storeA}`);
    expect(res.status).toBe(200);
    expect(res.body.data.canEditGlobal).toBe(false);
  });

  it('refuses the global row (no store chosen) for a merchant (403)', async () => {
    const res = await as(tokenA).get('/vendor/invoice-settings');
    expect(res.status).toBe(403);
  });

  it('refuses another merchant\'s store (403)', async () => {
    const res = await as(tokenA).get(`/vendor/invoice-settings?locationId=${storeB}`);
    expect(res.status).toBe(403);
  });
});
