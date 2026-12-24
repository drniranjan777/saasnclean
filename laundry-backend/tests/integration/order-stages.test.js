/**
 * Orders page stages and list order:
 * - GET /bookings ?stage=new|accepted, alone and with ?orderType=, ?status= and ?search=; an unknown stage is a 422
 * - the stages in GET /admin/bookings/status-counts (a ?stage= there is ignored)
 * - the Completed tab (status=delivered,collected) in handover order, ?sort=pickup by pickup slot, stable paging,
 *   and the page / limit fallbacks and cap
 * - POST /admin/bookings/:id/assign-driver refusing an order that can't get a partner (409)
 *
 * Creates two throw-away stores, a delivery partner and orders in them, deleted in afterAll.
 *
 *   npx jest tests/integration/order-stages.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, Booking, BookingItem, TimeSlot } = require('../../src/models');

jest.setTimeout(60000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let adminToken; let store; let bulkStore; let driver; let slots;
const o = {}; // this store's orders by key

const num = (key) => `N${RUN}-${key}`;
const get = (path, query = {}, locationId = store.id) => request(app).get(`${API}${path}`)
  .query(query).set('Authorization', `Bearer ${adminToken}`).set('X-Location-Id', locationId);
const assign = (booking) => request(app).post(`${API}/admin/bookings/${booking.id}/assign-driver`)
  .set('Authorization', `Bearer ${adminToken}`).send({ driverId: driver.id });

/** Order numbers on one list page, in list order */
const list = async (query, locationId) => {
  const res = await get('/bookings', { limit: 100, ...query }, locationId);
  expect(res.status).toBe(200);
  return res.body.data.bookings.map(b => b.orderNumber);
};
/** The same orders, in any order */
const sameOrders = async (query, keys) => {
  expect((await list(query)).sort()).toEqual(keys.map(num).sort());
};

const order = async (key, fields, createdAt) => {
  const b = await Booking.create({
    orderNumber: num(key), orderType: 'online', locationId: store.id, paymentMethod: 'cod', paymentStatus: 'pending',
    status: 'confirmed', customerName: `Stage ${RUN}`, subtotal: 100, total: 100, ...fields,
  });
  if (createdAt) await sequelize.query('UPDATE bookings SET created_at = :at WHERE id = :id', { replacements: { at: createdAt, id: b.id } });
  o[key] = b;
  return b;
};

beforeAll(async () => {
  const admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: 'admin' });

  const newStore = (prefix) => Location.create({
    name: `Stage Store ${prefix}${RUN}`, code: `${prefix}${RUN}`, invoicePrefix: `${prefix}${RUN}`,
    pincode: `9${crypto.randomInt(10000, 99999)}`, city: 'Hyderabad', state: 'Telangana', isActive: true,
  });
  store = await newStore('J');
  bulkStore = await newStore('K');
  driver = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, role: 'driver', name: `Stage Partner ${RUN}`, locationId: store.id, isVerified: true });

  const now = Date.now();
  // new: app orders without a scheduled pickup (and a store order still pending)
  await order('PO', { status: 'pending' });
  await order('CO', { status: 'confirmed' });
  await order('PF', { orderType: 'offline', status: 'pending' });
  // accepted: pickup scheduled or done, or a store order taken in
  await order('CF', { orderType: 'offline', status: 'confirmed' });
  await order('PS', { status: 'pickup_scheduled' });
  await order('PU', { status: 'picked_up' });
  // neither
  await order('IP', { status: 'in_process' });
  await order('RF', { orderType: 'offline', status: 'ready' });
  await BookingItem.create({ bookingId: o.PO.id, name: 'Shirt', quantity: 2, price: 50, lineTotal: 100 });

  // Completed: the oldest order was handed over last; one delivered order has no handover time
  await order('D1', { status: 'delivered', deliveredAt: new Date(now - HOUR) }, new Date(now - 3 * DAY));
  await order('C1', { orderType: 'offline', status: 'collected', collectedAt: new Date(now - 5 * HOUR) }, new Date(now - 2 * DAY));
  await order('D0', { status: 'delivered', deliveredAt: null }, new Date(now - DAY));

  // Schedule Pickup bookings on one day: the later slot booked last (newest)
  slots = await TimeSlot.findAll({ attributes: ['id', 'startTime'], order: [['startTime', 'ASC']], raw: true });
  slots = slots.filter((s, i) => i === 0 || s.startTime !== slots[0].startTime).slice(0, 2);
  if (slots.length === 2) {
    await order('EA', { status: 'in_process', bookingType: 'bulk_pickup', pickupDate: '2031-01-15', timeSlotId: slots[0].id }, new Date(now - 2 * HOUR));
    await order('LA', { status: 'in_process', bookingType: 'bulk_pickup', pickupDate: '2031-01-15', timeSlotId: slots[1].id }, new Date(now - HOUR));
  }

  // 101 orders placed at the same moment, for the limit cap and the id tiebreaker
  await Booking.bulkCreate(Array.from({ length: 101 }, (_, i) => ({
    orderNumber: `N${RUN}-B${i}`, orderType: 'offline', locationId: bulkStore.id, paymentMethod: 'cod', paymentStatus: 'pending',
    status: 'in_process', customerName: `Stage Bulk ${RUN}`, subtotal: 10, total: 10,
  })));
  await sequelize.query('UPDATE bookings SET created_at = :at WHERE location_id = :loc', { replacements: { at: new Date(now - DAY), loc: bulkStore.id } });
});

afterAll(async () => {
  const stores = [store?.id, bulkStore?.id].filter(Boolean);
  if (stores.length) await Booking.destroy({ where: { locationId: stores } }); // items and history go with them
  await User.destroy({ where: { id: driver?.id || null } });
  await Location.destroy({ where: { id: stores } });
});

describe('Orders page stages', () => {
  it('new: pending orders and confirmed app orders', async () => {
    await sameOrders({ stage: 'new' }, ['PO', 'CO', 'PF']);
  });

  it('accepted: pickup scheduled or picked up, and confirmed store orders', async () => {
    await sameOrders({ stage: 'accepted' }, ['CF', 'PS', 'PU']);
  });

  it('keeps the order type filter', async () => {
    await sameOrders({ stage: 'new', orderType: 'online' }, ['PO', 'CO']);
    await sameOrders({ stage: 'new', orderType: 'offline' }, ['PF']);
    await sameOrders({ stage: 'accepted', orderType: 'online' }, ['PS', 'PU']);
    await sameOrders({ stage: 'accepted', orderType: 'offline' }, ['CF']);
  });

  it('is ANDed with ?status=', async () => {
    await sameOrders({ stage: 'new', status: 'confirmed' }, ['CO']);
    await sameOrders({ stage: 'accepted', status: 'confirmed' }, ['CF']);
    await sameOrders({ stage: 'accepted', status: 'pickup_scheduled,picked_up,in_process' }, ['PS', 'PU']);
    await sameOrders({ stage: 'new', status: 'pickup_scheduled' }, []);
    await sameOrders({ stage: 'new', status: 'in_process' }, []);
  });

  it('is ANDed with the search', async () => {
    await sameOrders({ stage: 'new', search: `Stage ${RUN}` }, ['PO', 'CO', 'PF']);
    await sameOrders({ stage: 'accepted', search: `N${RUN}` }, ['CF', 'PS', 'PU']);
    await sameOrders({ stage: 'accepted', search: num('PS') }, ['PS']);
    await sameOrders({ stage: 'new', search: num('PS') }, []);
    await sameOrders({ stage: 'new', search: `#${num('CO')}`, orderType: 'online', status: 'confirmed' }, ['CO']);
  });

  it('still includes the order items', async () => {
    const res = await get('/bookings', { stage: 'new', search: num('PO') });
    expect(res.body.data.bookings).toHaveLength(1);
    expect(res.body.data.bookings[0].items).toEqual([expect.objectContaining({ name: 'Shirt', quantity: 2 })]);
  });

  it('refuses an unknown stage (422); an empty one is no filter', async () => {
    for (const stage of ['done', 'NEW', ['new', 'accepted']]) {
      const res = await get('/bookings', { stage });
      expect(res.status).toBe(422);
      expect(res.body.message).toBe('Unknown stage');
    }
    const all = await get('/bookings', { stage: '' });
    expect(all.status).toBe(200);
    expect(all.body.data.total).toBe(Object.keys(o).length);
  });
});

describe('Status counts stages', () => {
  it('match the stage lists, for all orders and per order type', async () => {
    for (const orderType of [undefined, 'online', 'offline']) {
      const res = await get('/admin/bookings/status-counts', { orderType });
      expect(res.status).toBe(200);
      expect(res.body.data.stages).toEqual({
        new: (await list({ stage: 'new', orderType })).length,
        accepted: (await list({ stage: 'accepted', orderType })).length,
      });
    }
    const all = await get('/admin/bookings/status-counts');
    expect(all.body.data.stages).toEqual({ new: 3, accepted: 3 });
    expect(all.body.data.total).toBe(Object.keys(o).length);
    expect(all.body.data.counts.confirmed).toBe(2);
  });

  it('ignore a stage param (the tab counts never depend on the open tab)', async () => {
    const plain = await get('/admin/bookings/status-counts', { search: `N${RUN}` });
    for (const stage of ['new', 'accepted', 'bogus']) {
      const res = await get('/admin/bookings/status-counts', { search: `N${RUN}`, stage });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(plain.body.data);
    }
  });
});

describe('List order and paging', () => {
  it('lists Completed orders by handover time, latest first, those without one last', async () => {
    expect(await list({ status: 'delivered,collected' })).toEqual([num('D1'), num('C1'), num('D0')]);
    expect(await list({ status: 'collected,delivered', search: `N${RUN}` })).toEqual([num('D1'), num('C1'), num('D0')]);
    expect(await list({ status: 'delivered' })).toEqual([num('D1'), num('D0')]);
    // Paged: the cut is made after the handover order
    expect(await list({ status: 'delivered,collected', limit: 1, page: 2 })).toEqual([num('C1')]);
  });

  it('orders Schedule Pickup bookings by pickup slot before cutting the page', async () => {
    if (slots.length < 2) throw new Error('The dev database needs two time slots with different start times');
    const query = { bookingType: 'bulk_pickup', sort: 'pickup', limit: 1 };
    expect(await list({ ...query, page: 1 })).toEqual([num('EA')]);
    expect(await list({ ...query, page: 2 })).toEqual([num('LA')]);
  });

  it('falls back to page 1 / 10 per page for values that are not numbers', async () => {
    const total = Object.keys(o).length;
    for (const query of [{ limit: 'abc' }, { page: 0 }, { page: 'x', limit: '' }, { page: -3 }]) {
      const res = await get('/bookings', query);
      expect(res.status).toBe(200);
      expect(res.body.data.page).toBe(1);
      expect(res.body.data.total).toBe(total);
      expect(res.body.data.bookings).toHaveLength(Math.min(total, 10));
      expect(res.body.data.totalPages).toBe(Math.ceil(total / 10));
    }
  });

  it('caps the page size at 100', async () => {
    const res = await get('/bookings', { limit: 100000 }, bulkStore.id);
    expect(res.status).toBe(200);
    expect(res.body.data.bookings).toHaveLength(100);
    expect(res.body.data.total).toBe(101);
    expect(res.body.data.totalPages).toBe(2);
    expect(res.body.data.page).toBe(1);
  });

  it('pages orders placed at the same moment without repeats or gaps (id tiebreaker)', async () => {
    const ids = [];
    for (let page = 1; page <= 4; page += 1) {
      const res = await get('/bookings', { limit: 30, page }, bulkStore.id);
      ids.push(...res.body.data.bookings.map(b => b.id));
    }
    expect(ids).toHaveLength(101);
    expect(new Set(ids).size).toBe(101);
    expect(ids).toEqual([...ids].sort());
  });
});

describe('Assigning a partner', () => {
  const history = async (booking) => (await sequelize.query('SELECT count(*)::int AS n FROM booking_events WHERE booking_id = :id', {
    replacements: { id: booking.id }, type: sequelize.QueryTypes.SELECT,
  }))[0].n;

  it('is refused for a delivered order', async () => {
    const res = await assign(o.D1);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This order can\'t get a partner now (it is delivered)');
    await o.D1.reload();
    expect(o.D1.driverId).toBeNull();
    expect(o.D1.status).toBe('delivered');
    expect(await history(o.D1)).toBe(0);
  });

  it('is refused for a store order before it is ready for delivery', async () => {
    const res = await assign(o.CF);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This order can\'t get a partner now (it is confirmed)');
    await o.CF.reload();
    expect(o.CF.driverId).toBeNull();
    expect(o.CF.status).toBe('confirmed');
    expect(await history(o.CF)).toBe(0);
  });

  it('still works for a store order that is ready for delivery', async () => {
    const res = await assign(o.RF);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ driverId: driver.id, status: 'ready' });
  });
});
