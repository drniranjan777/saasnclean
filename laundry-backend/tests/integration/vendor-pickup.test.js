/**
 * MV-1b — merchant Schedule Pickup tenant scoping.
 *
 * Proves the reused pickup-admin controller, mounted under /vendor/pickup, is bounded to the caller's
 * own stores: a merchant reads only their stores' per-store config, may write per-store rules only for
 * their own stores, can never touch a global (all-stores) default, and the platform-owned master settings
 * and global time-slot windows are read-only (their write routes are not mounted for merchants).
 *
 *   npx jest tests/integration/vendor-pickup.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { generateToken } = require('../../src/config/jwt');
const { Vendor, User, Location } = require('../../src/models');
const { TimeSlot } = require('../../src/models/booking.model');
const { PickupDateException, SlotDateOverride, DeliveryChargeRule } = require('../../src/models/pickup.model');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

const as = (token) => ({
  get: (p) => request(app).get(API + p).set({ Authorization: `Bearer ${token}` }),
  post: (p, b) => request(app).post(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
  put: (p, b) => request(app).put(API + p).set({ Authorization: `Bearer ${token}` }).send(b || {}),
  del: (p) => request(app).delete(API + p).set({ Authorization: `Bearer ${token}` }),
});
const bodyHas = (res, id) => JSON.stringify(res.body).includes(id);

let vendorA; let vendorB; let storeA; let storeB; let tokenA; let tokenB; let slotId; let ruleAId;
const created = { users: [], locations: [], vendors: [] };
const DATE = '2030-12-25';

beforeAll(async () => {
  const a = await Vendor.create({ name: `Pk A ${RUN}`, code: `PA${RUN}`, status: 'active' });
  const b = await Vendor.create({ name: `Pk B ${RUN}`, code: `PB${RUN}`, status: 'active' });
  vendorA = a.id; vendorB = b.id; created.vendors.push(vendorA, vendorB);

  const sa = await Location.create({ name: `Pk Store A ${RUN}`, code: `PSA${RUN}`, invoicePrefix: `PSA${RUN}`, vendorId: vendorA });
  const sb = await Location.create({ name: `Pk Store B ${RUN}`, code: `PSB${RUN}`, invoicePrefix: `PSB${RUN}`, vendorId: vendorB });
  storeA = sa.id; storeB = sb.id; created.locations.push(storeA, storeB);

  const ownerA = await User.create({ name: `Pk OA ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorA, isActive: true, isVerified: true });
  const ownerB = await User.create({ name: `Pk OB ${RUN}`, phone: mobile(), role: 'vendor', vendorId: vendorB, isActive: true, isVerified: true });
  created.users.push(ownerA.id, ownerB.id);
  tokenA = generateToken({ id: ownerA.id, role: 'vendor' });
  tokenB = generateToken({ id: ownerB.id, role: 'vendor' });

  const slot = await TimeSlot.create({ label: `Pk Slot ${RUN}`, startTime: '09:00', endTime: '11:00', maxBookings: 20, days: [0, 1, 2, 3, 4, 5, 6], allLocations: true, isActive: true });
  slotId = slot.id;
});

afterAll(async () => {
  await SlotDateOverride.destroy({ where: { locationId: [storeA, storeB] } });
  await PickupDateException.destroy({ where: { locationId: [storeA, storeB] } });
  await DeliveryChargeRule.destroy({ where: { locationId: [storeA, storeB] } });
  if (slotId) await TimeSlot.destroy({ where: { id: slotId } });
  if (created.users.length) await User.destroy({ where: { id: created.users } });
  if (created.locations.length) await Location.destroy({ where: { id: created.locations } });
  if (created.vendors.length) await Vendor.destroy({ where: { id: created.vendors } });
});

describe('reads are scoped and the master settings are viewable', () => {
  it('GET /vendor/pickup/settings returns the master settings (read-only view)', async () => {
    const res = await as(tokenA).get('/vendor/pickup/settings');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('enabled');
  });

  it('GET /vendor/pickup/summary responds for the merchant', async () => {
    const res = await as(tokenA).get('/vendor/pickup/summary');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('byStatus');
  });

  it('GET /vendor/pickup/locations lists only the merchant\'s own stores', async () => {
    const res = await as(tokenA).get('/vendor/pickup/locations');
    expect(res.status).toBe(200);
    expect(bodyHas(res, storeA)).toBe(true);
    expect(bodyHas(res, storeB)).toBe(false);
  });
});

describe('per-store pickup settings are guarded', () => {
  it('updates the merchant\'s own store', async () => {
    const res = await as(tokenA).put(`/vendor/pickup/locations/${storeA}`, { pickupEnabled: true, maxAdvanceDays: 10 });
    expect(res.status).toBe(200);
    expect(res.body.data.maxAdvanceDays).toBe(10);
  });

  it('refuses another vendor\'s store (403)', async () => {
    const res = await as(tokenA).put(`/vendor/pickup/locations/${storeB}`, { pickupEnabled: false });
    expect(res.status).toBe(403);
  });
});

describe('delivery charge rules are per-store only', () => {
  it('creates a rule for the merchant\'s own store', async () => {
    const res = await as(tokenA).post('/vendor/pickup/delivery-charges', { name: `Rule A ${RUN}`, locationId: storeA, freeAbove: 300, deliveryCharge: 40, pickupCharge: 0 });
    expect(res.status).toBe(201);
    ruleAId = res.body.data.id;
  });

  it('refuses a global (all-stores) default rule (403)', async () => {
    const res = await as(tokenA).post('/vendor/pickup/delivery-charges', { name: `Global ${RUN}`, deliveryCharge: 40 });
    expect(res.status).toBe(403);
  });

  it('refuses a rule for another vendor\'s store (403)', async () => {
    const res = await as(tokenA).post('/vendor/pickup/delivery-charges', { name: `Rule X ${RUN}`, locationId: storeB, deliveryCharge: 40 });
    expect(res.status).toBe(403);
  });

  it('lists the merchant\'s own rule only, hiding global defaults and other vendors', async () => {
    const a = await as(tokenA).get('/vendor/pickup/delivery-charges');
    expect(a.status).toBe(200);
    expect(bodyHas(a, ruleAId)).toBe(true);
    const b = await as(tokenB).get('/vendor/pickup/delivery-charges');
    expect(bodyHas(b, ruleAId)).toBe(false);
  });

  it('refuses another vendor deleting the rule (403/404)', async () => {
    const res = await as(tokenB).del(`/vendor/pickup/delivery-charges/${ruleAId}`);
    expect([403, 404]).toContain(res.status);
  });
});

describe('holidays and date capacity are per-store only', () => {
  it('sets a holiday for the merchant\'s own store', async () => {
    const res = await as(tokenA).put('/vendor/pickup/date-exceptions', { date: DATE, locationId: storeA, isOpen: false, reason: 'Test holiday' });
    expect([200, 201]).toContain(res.status);
  });

  it('refuses a global holiday (403)', async () => {
    const res = await as(tokenA).put('/vendor/pickup/date-exceptions', { date: DATE, isOpen: false });
    expect(res.status).toBe(403);
  });

  it('sets a date capacity override for the merchant\'s own store', async () => {
    const res = await as(tokenA).put('/vendor/pickup/slot-overrides', { timeSlotId: slotId, date: DATE, locationId: storeA, maxBookings: 5 });
    expect([200, 201]).toContain(res.status);
  });

  it('refuses a global date capacity override (403)', async () => {
    const res = await as(tokenA).put('/vendor/pickup/slot-overrides', { timeSlotId: slotId, date: DATE, maxBookings: 5 });
    expect(res.status).toBe(403);
  });
});

describe('master settings and global time slots are read-only for a merchant', () => {
  it('does not expose a master-settings write route (404)', async () => {
    const res = await as(tokenA).put('/vendor/pickup/settings', { enabled: false });
    expect(res.status).toBe(404);
  });

  it('does not expose a global slot create route (404)', async () => {
    const res = await as(tokenA).post('/vendor/pickup/slots', { startTime: '12:00', endTime: '14:00' });
    expect(res.status).toBe(404);
  });
});
