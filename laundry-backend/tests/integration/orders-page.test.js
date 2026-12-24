/**
 * Orders page figures: GET /admin/bookings/summary (today / yesterday-so-far / waiting / completed today),
 * the Online / Offline totals in GET /admin/bookings/status-counts, and the customer's area on list rows.
 *
 * Creates two throw-away stores, one customer with an address and a few orders, deleted in afterAll.
 *
 *   npx jest tests/integration/orders-page.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, Booking, Address } = require('../../src/models');
const { startOfIndiaDay } = require('../../src/utils/booking-filters');

jest.setTimeout(60000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const DAY = 24 * 60 * 60 * 1000;

let adminToken; let managerToken; let store; let otherStore; let customer; let address;
const made = [];

const get = (path, { token = adminToken, locationId = store.id, query = {} } = {}) => request(app).get(`${API}${path}`)
  .query(query).set('Authorization', `Bearer ${token}`).set('X-Location-Id', locationId);

let seq = 0;
const order = async (fields, createdAt) => {
  seq += 1;
  const b = await Booking.create({
    orderNumber: `P${RUN}${seq}`, orderType: 'offline', locationId: store.id, paymentMethod: 'cod', paymentStatus: 'pending',
    status: 'confirmed', customerName: `Page ${RUN}`, subtotal: 100, total: 100, ...fields,
  });
  if (createdAt) await sequelize.query('UPDATE bookings SET created_at = :at WHERE id = :id', { replacements: { at: createdAt, id: b.id } });
  made.push(b.id);
  return b;
};

beforeAll(async () => {
  const admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: 'admin' });

  const newStore = (prefix) => Location.create({
    name: `Page Store ${prefix}${RUN}`, code: `${prefix}${RUN}`, invoicePrefix: `${prefix}${RUN}`,
    pincode: `9${crypto.randomInt(10000, 99999)}`, city: 'Hyderabad', state: 'Telangana', isActive: true,
  });
  store = await newStore('G');
  otherStore = await newStore('H');

  const manager = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, role: 'manager', name: `Page Manager ${RUN}`, locationId: otherStore.id, isVerified: true });
  managerToken = generateToken({ id: manager.id, role: 'manager' });
  customer = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, role: 'customer', name: `Page Customer ${RUN}`, isVerified: true, isProfileComplete: true });
  address = await Address.create({ userId: customer.id, fullName: 'Page Customer', phone: customer.phone, addressLine: '4-1 Uppal Main Road', city: 'Hyderabad', state: 'Telangana', pincode: '500039', isDefault: true });

  const now = Date.now();
  await order({ orderType: 'online', status: 'pending', userId: customer.id, addressId: address.id });
  await order({ status: 'in_process' });
  await order({ status: 'ready' });
  await order({ status: 'ready_for_pickup' });
  await order({ status: 'delivered', deliveredAt: new Date() });
  await order({ status: 'collected', collectedAt: new Date(now - DAY - 60 * 1000) }, new Date(now - 2 * DAY));
  await order({ orderType: 'online', status: 'cancelled' }, new Date(now - DAY - 30 * 1000)); // yesterday, before this time
  await order({ status: 'confirmed' }, new Date(now - DAY + 60 * 60 * 1000)); // yesterday, after this time (or today)
});

afterAll(async () => {
  await Booking.destroy({ where: { id: made } });
  await Address.destroy({ where: { id: address?.id || null } });
  await User.destroy({ where: { name: [`Page Manager ${RUN}`, `Page Customer ${RUN}`] } });
  await Location.destroy({ where: { id: [store?.id, otherStore?.id].filter(Boolean) } });
});

describe('Orders page summary', () => {
  it('counts today, yesterday so far, waiting work and completed today for the picked store', async () => {
    const res = await get('/admin/bookings/summary');
    expect(res.status).toBe(200);
    const d = res.body.data;

    // Expected from the rows' own times and the server's clock (asOf), so the test holds at any hour, even
    // across India midnight
    const now = Date.parse(d.asOf);
    const todayStart = startOfIndiaDay(new Date(now)).getTime();
    const rows = await Booking.findAll({ where: { id: made }, attributes: ['orderType', 'status', 'deliveredAt', 'collectedAt', 'created_at'], raw: true });
    const placedIn = (from, to, type) => rows.filter(r => {
      const t = new Date(r.created_at).getTime();
      return t >= from && t < to && (!type || r.orderType === type);
    }).length;
    expect(d.today).toEqual({ total: placedIn(todayStart, now + 60000), online: placedIn(todayStart, now + 60000, 'online'), offline: placedIn(todayStart, now + 60000, 'offline') });
    expect(d.yesterday.total).toBe(placedIn(todayStart - DAY, now - DAY));
    expect(d.yesterday.total).toBeLessThan(2); // the order placed later than this time yesterday is left out

    expect(d.inProcess).toBe(1);
    expect(d.ready).toBe(2); // ready + ready for pickup at the shop
    // Delivered or collected since India midnight: the delivered order (unless setup ran before midnight);
    // the order collected yesterday never counts
    const handedOverToday = rows.filter(r => {
      const at = r.status === 'delivered' ? r.deliveredAt : r.status === 'collected' ? r.collectedAt : null;
      return at && new Date(at).getTime() >= todayStart;
    }).length;
    expect(handedOverToday).toBeLessThan(2);
    expect(d.completedToday).toBe(handedOverToday);
  });

  it('keeps a branch manager to their own store', async () => {
    const res = await get('/admin/bookings/summary', { token: managerToken });
    expect(res.status).toBe(200);
    expect(res.body.data.today.total).toBe(0);
    expect(res.body.data.inProcess).toBe(0);
  });
});

describe('Status counts per type', () => {
  it('gives Online / Offline totals across all statuses and keeps counts to the asked type', async () => {
    const all = await get('/admin/bookings/status-counts', { query: { search: `P${RUN}` } });
    expect(all.status).toBe(200);
    expect(all.body.data.byType).toEqual({ online: 2, offline: 6 });
    expect(all.body.data.total).toBe(8);
    expect(all.body.data.stages).toEqual({ new: 1, accepted: 1 }); // the pending app order; the confirmed store order

    const online = await get('/admin/bookings/status-counts', { query: { search: `P${RUN}`, orderType: 'online' } });
    expect(online.body.data.byType).toEqual({ online: 2, offline: 6 });
    expect(online.body.data.total).toBe(2);
    expect(online.body.data.counts.pending).toBe(1);
    expect(online.body.data.counts.in_process).toBe(0);
    expect(online.body.data.stages).toEqual({ new: 1, accepted: 0 });
  });
});

describe('Order list rows', () => {
  it('include the customer area for staff', async () => {
    const res = await get('/bookings', { query: { search: `P${RUN}`, orderType: 'online', status: 'pending' } });
    expect(res.status).toBe(200);
    expect(res.body.data.bookings).toHaveLength(1);
    expect(res.body.data.bookings[0].address).toMatchObject({ addressLine: '4-1 Uppal Main Road', city: 'Hyderabad', pincode: '500039' });
  });

  it('take a list of statuses (the Orders page tabs)', async () => {
    const res = await get('/bookings', { query: { search: `P${RUN}`, status: 'ready,ready_for_pickup' } });
    expect(res.body.data.total).toBe(2);
  });
});
