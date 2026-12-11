/**
 * MV-2 — per-merchant catalogue.
 *
 * Proves categories / sub-categories / items are scoped to a vendor: a merchant lists and manages only
 * their own catalogue, cannot touch another vendor's, two merchants may share a category slug, and the
 * customer-facing catalogue shows the vendor of the resolved store.
 *
 *   npx jest tests/integration/vendor-catalogue.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location, Category, SubCategory, Item } = require('../../src/models');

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

let vendorA; let vendorB; let storeA; let storeB; let tokenA; let tokenB;
let catA; let catB; let itemA; let itemB;
const created = { users: [], locations: [], vendors: [] };

beforeAll(async () => {
  const a = await Vendor.create({ name: `Cat A ${RUN}`, code: `CA${RUN}`.slice(0, 16), status: 'active' });
  const b = await Vendor.create({ name: `Cat B ${RUN}`, code: `CB${RUN}`.slice(0, 16), status: 'active' });
  vendorA = a.id; vendorB = b.id; created.vendors.push(vendorA, vendorB);

  const sa = await Location.create({ name: `Cat Store A ${RUN}`, code: `CSA${RUN}`, invoicePrefix: `CSA${RUN}`, vendorId: vendorA });
  const sb = await Location.create({ name: `Cat Store B ${RUN}`, code: `CSB${RUN}`, invoicePrefix: `CSB${RUN}`, vendorId: vendorB });
  storeA = sa.id; storeB = sb.id; created.locations.push(storeA, storeB);

  const ownerA = await User.create({ name: `Cat OA ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorA, isActive: true, isVerified: true });
  const ownerB = await User.create({ name: `Cat OB ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorB, isActive: true, isVerified: true });
  created.users.push(ownerA.id, ownerB.id);
  tokenA = generateToken({ id: ownerA.id, role: 'vendor' });
  tokenB = generateToken({ id: ownerB.id, role: 'vendor' });

  const ca = await Category.create({ name: 'Garments', slug: `gar-a-${RUN}`, vendorId: vendorA });
  const cb = await Category.create({ name: 'Garments', slug: `gar-b-${RUN}`, vendorId: vendorB });
  catA = ca.id; catB = cb.id;
  const ia = await Item.create({ categoryId: catA, vendorId: vendorA, name: `Shirt A ${RUN}`, price: 50 });
  const ib = await Item.create({ categoryId: catB, vendorId: vendorB, name: `Shirt B ${RUN}`, price: 60 });
  itemA = ia.id; itemB = ib.id;
});

afterAll(async () => {
  await Item.destroy({ where: { vendorId: [vendorA, vendorB] } });
  await SubCategory.destroy({ where: { vendorId: [vendorA, vendorB] } });
  await Category.destroy({ where: { vendorId: [vendorA, vendorB] } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('a merchant lists only its own catalogue', () => {
  it('GET /vendor/categories returns own categories only', async () => {
    const res = await as(tokenA).get('/vendor/categories');
    expect(res.status).toBe(200);
    expect(bodyHas(res, catA)).toBe(true);
    expect(bodyHas(res, catB)).toBe(false);
  });

  it('GET /vendor/categories/:id/items returns own items only', async () => {
    const res = await as(tokenA).get(`/vendor/categories/${catA}/items`);
    expect(res.status).toBe(200);
    expect(bodyHas(res, itemA)).toBe(true);
    expect(bodyHas(res, itemB)).toBe(false);
  });
});

describe('a merchant manages only its own catalogue', () => {
  it('creates a category stamped with the merchant\'s vendor', async () => {
    const res = await as(tokenA).post('/vendor/categories', { name: 'Shoes', slug: `shoes-${RUN}` });
    expect(res.status).toBe(201);
    expect(res.body.data.vendorId).toBe(vendorA);
  });

  it('lets a different merchant reuse the same slug (unique per vendor)', async () => {
    const res = await as(tokenB).post('/vendor/categories', { name: 'Shoes', slug: `shoes-${RUN}` });
    expect(res.status).toBe(201);
    expect(res.body.data.vendorId).toBe(vendorB);
  });

  it('refuses a duplicate slug within the same merchant (409)', async () => {
    const res = await as(tokenA).post('/vendor/categories', { name: 'Shoes 2', slug: `shoes-${RUN}` });
    expect(res.status).toBe(409);
  });

  it('creates an item under the merchant\'s own category', async () => {
    const res = await as(tokenA).post('/vendor/items', { categoryId: catA, name: `Trouser A ${RUN}`, price: 70 });
    expect(res.status).toBe(201);
    expect(res.body.data.vendorId).toBe(vendorA);
  });

  it('refuses creating an item under another vendor\'s category (404)', async () => {
    const res = await as(tokenA).post('/vendor/items', { categoryId: catB, name: 'Hijack', price: 70 });
    expect(res.status).toBe(404);
  });

  it('refuses editing another vendor\'s category (404)', async () => {
    const res = await as(tokenA).put(`/vendor/categories/${catB}`, { name: 'Hijacked' });
    expect(res.status).toBe(404);
  });

  it('refuses editing another vendor\'s item (404)', async () => {
    const res = await as(tokenA).put(`/vendor/items/${itemB}`, { name: 'Hijacked' });
    expect(res.status).toBe(404);
  });
});

describe('the customer catalogue follows the resolved store\'s vendor', () => {
  it('shows vendor A\'s categories at a store A location', async () => {
    const res = await request(app).get(`${API}/categories?locationId=${storeA}`);
    expect(res.status).toBe(200);
    expect(bodyHas(res, catA)).toBe(true);
    expect(bodyHas(res, catB)).toBe(false);
  });

  it('shows vendor B\'s categories at a store B location', async () => {
    const res = await request(app).get(`${API}/categories?locationId=${storeB}`);
    expect(res.status).toBe(200);
    expect(bodyHas(res, catB)).toBe(true);
    expect(bodyHas(res, catA)).toBe(false);
  });
});
