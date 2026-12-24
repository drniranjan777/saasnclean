/**
 * Store staff levels under a branch: Counter Staff and Workshop Staff next to the Branch Manager and the Owner
 * (admin). Covers sign-in, store isolation, the per-level route matrix and status moves, the owner's staff
 * accounts API (/admin/staff), the order card's date editing (PATCH /admin/bookings/:id/schedule), garment stages
 * per level, the Schedule Pickup reads (own store only) and the extra order-card fields on the staff order list.
 *
 * Runs against the development database through the real Express app (supertest). Every row it creates belongs
 * to throw-away stores, time slots and users tagged with a RUN suffix, and is deleted in afterAll.
 * Needs migrations 037 (staff roles) and 038 (bookings.due_time) applied and an active admin.
 *
 *   npx jest tests/integration/store-staff.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken, generateRefreshToken } = require('../../src/config/jwt');
const {
  User, Address, Item, Location, ServiceablePincode, Booking, BookingItem, TimeSlot, LocationTimeSlot, BookingEvent,
  DeliveryChargeRule, SlotDateOverride, PickupDateException,
} = require('../../src/models');
const { Service, BookingGarment, Payment } = require('../../src/models/billing.model');
const { generateOrderNumber } = require('../../src/utils/helpers');
const { canMoveStatus, canSetGarmentStatus } = require('../../src/utils/roles');

jest.setTimeout(120000);

const API = '/api/v1';
const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const PASSWORD = `Staff-${RUN}-pass1`;
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const indiaDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const ctx = { users: [], locations: [], pincodes: [], slots: [] };
let admin; let adminToken; let managerToken; let counter; let counterToken; let workshopToken; let customer; let customerToken;
let loc1; let loc2; let locOff; let address; let item; let dryClean; let defaultService;
let slotA; let slotB; let slotElsewhere; let slotOff;

const as = (token, headers = {}) => {
  const go = (method, p, b) => {
    let r = request(app)[method](API + p).set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return b === undefined ? r : r.send(b);
  };
  return {
    get: (p) => go('get', p),
    post: (p, b) => go('post', p, b || {}),
    put: (p, b) => go('put', p, b || {}),
    patch: (p, b) => go('patch', p, b || {}),
    del: (p) => go('delete', p),
  };
};

const makeUser = async (fields) => {
  const user = await User.create({ phone: phone(), isVerified: true, isProfileComplete: true, ...fields });
  ctx.users.push(user.id);
  return user;
};

const makeSlot = async (fields, storeIds = []) => {
  const slot = await TimeSlot.create({
    startTime: '10:00', endTime: '12:00', label: `Test slot ${RUN}`, isActive: true, allLocations: false, days: [0, 1, 2, 3, 4, 5, 6], maxBookings: 5, sortOrder: 99, ...fields,
  });
  ctx.slots.push(slot.id);
  for (const locationId of storeIds) await LocationTimeSlot.create({ locationId, timeSlotId: slot.id, maxBookings: 5 });
  return slot;
};

/** An order row in a given state (staff tests need specific starting points) */
const rawBooking = async (fields = {}, items = [{ quantity: 2, price: 50 }]) => {
  const total = items.reduce((s, it) => s + it.quantity * it.price, 0);
  const booking = await Booking.create({
    orderNumber: await generateOrderNumber(), userId: customer.id, locationId: loc1.id, addressId: address.id,
    customerName: `Staff Test ${RUN}`, customerPhone: customer.phone, paymentMethod: 'cod', paymentStatus: 'pending',
    status: 'confirmed', orderType: 'online', subtotal: total, total, amountPaid: 0, ...fields,
  });
  for (const it of items) {
    await BookingItem.create({
      bookingId: booking.id, itemId: item.id, name: it.name || item.name, quantity: it.quantity, price: it.price, lineTotal: it.quantity * it.price, serviceId: it.serviceId ?? null,
    });
  }
  return booking;
};

beforeAll(async () => {
  admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: 'admin' });

  const pin1 = `8${crypto.randomInt(10000, 99999)}`;
  loc1 = await Location.create({ name: `Staff Store ${RUN}`, code: `S${RUN}`, invoicePrefix: `S${RUN}`, pincode: pin1, city: 'Hyderabad', state: 'Telangana', isActive: true, pickupEnabled: true });
  loc2 = await Location.create({ name: `Staff Other ${RUN}`, code: `O${RUN}`, invoicePrefix: `O${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive: true, pickupEnabled: true });
  locOff = await Location.create({ name: `Staff Closed ${RUN}`, code: `C${RUN}`, invoicePrefix: `C${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive: false, pickupEnabled: true });
  ctx.locations.push(loc1.id, loc2.id, locOff.id);
  const sp = await ServiceablePincode.create({ pincode: pin1, city: 'Hyderabad', state: 'Telangana', area: `Staff Area ${RUN}`, isActive: true, minimumOrder: 0, locationId: loc1.id });
  ctx.pincodes.push(sp.id);

  const hash = await bcrypt.hash(PASSWORD, 4);
  const manager = await makeUser({ role: 'manager', name: `Staff Manager ${RUN}`, email: `mgr-${RUN.toLowerCase()}@test.local`, password: hash, locationId: loc1.id });
  managerToken = generateToken({ id: manager.id, role: 'manager' });
  counter = await makeUser({ role: 'counter_staff', name: `Staff Counter ${RUN}`, email: `counter-${RUN.toLowerCase()}@test.local`, password: hash, locationId: loc1.id });
  counterToken = generateToken({ id: counter.id, role: 'counter_staff' });
  const workshop = await makeUser({ role: 'workshop_staff', name: `Staff Workshop ${RUN}`, email: `workshop-${RUN.toLowerCase()}@test.local`, password: hash, locationId: loc1.id });
  workshopToken = generateToken({ id: workshop.id, role: 'workshop_staff' });
  await makeUser({ role: 'counter_staff', name: `Staff Closed Counter ${RUN}`, email: `closed-c-${RUN.toLowerCase()}@test.local`, password: hash, locationId: locOff.id });
  await makeUser({ role: 'workshop_staff', name: `Staff Closed Workshop ${RUN}`, email: `closed-w-${RUN.toLowerCase()}@test.local`, password: hash, locationId: locOff.id });
  customer = await makeUser({ role: 'customer', name: `Staff Customer ${RUN}` });
  customerToken = generateToken({ id: customer.id, role: 'customer' });
  address = await Address.create({ userId: customer.id, fullName: 'Staff Customer', phone: customer.phone, addressLine: '1 Test Road', city: 'Hyderabad', state: 'Telangana', pincode: pin1, isDefault: true });

  item = await Item.findOne({ where: { isActive: true } });
  if (!item) throw new Error('The dev database needs an active catalogue item');
  dryClean = await Service.findOne({ where: { code: 'DRY_CLEAN' } });
  defaultService = await Service.findOne({ where: { isDefault: true } });

  slotA = await makeSlot({ label: `Test A ${RUN}`, startTime: '10:00', endTime: '12:00' }, [loc1.id]);
  slotB = await makeSlot({ label: `Test B ${RUN}`, startTime: '14:00', endTime: '16:00' }, [loc1.id]);
  slotElsewhere = await makeSlot({ label: `Test X ${RUN}` }, [loc2.id]); // offered at the other store only
  slotOff = await makeSlot({ label: `Test Off ${RUN}`, isActive: false, allLocations: true });
});

afterAll(async () => {
  const q = (sql, replacements) => sequelize.query(sql, { replacements });
  const { users, locations, slots } = ctx;
  const bookingIds = (await sequelize.query(
    'SELECT id FROM bookings WHERE location_id IN (:locations) OR user_id IN (:users) OR time_slot_id IN (:slots)',
    { replacements: { locations, users, slots }, type: sequelize.QueryTypes.SELECT },
  )).map(r => r.id);
  if (bookingIds.length) {
    await q('DELETE FROM payments WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('UPDATE invoices SET supersedes_id = NULL WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('DELETE FROM invoices WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('DELETE FROM bookings WHERE id IN (:bookingIds)', { bookingIds }); // items, garments and history cascade
  }
  // Schedule Pickup rows made for the test stores
  await q('DELETE FROM delivery_charge_rules WHERE location_id IN (:locations)', { locations });
  await q('DELETE FROM slot_date_overrides WHERE location_id IN (:locations) OR time_slot_id IN (:slots)', { locations, slots });
  await q('DELETE FROM pickup_date_exceptions WHERE location_id IN (:locations)', { locations });
  // Staff accounts the owner made through the API (tagged with RUN in the name)
  const made = (await sequelize.query("SELECT id FROM users WHERE name LIKE :tag OR location_id IN (:locations)", {
    replacements: { tag: `%${RUN}%`, locations }, type: sequelize.QueryTypes.SELECT,
  })).map(r => r.id);
  const allUsers = [...new Set([...users, ...made])];
  await q('DELETE FROM booking_events WHERE actor_id IN (:allUsers)', { allUsers });
  await q('DELETE FROM wallet_transactions WHERE user_id IN (:allUsers)', { allUsers });
  await q('DELETE FROM notifications WHERE user_id IN (:allUsers)', { allUsers });
  await q('DELETE FROM addresses WHERE user_id IN (:allUsers)', { allUsers });
  await q('DELETE FROM users WHERE id IN (:allUsers)', { allUsers });
  await q('DELETE FROM location_time_slots WHERE location_id IN (:locations) OR time_slot_id IN (:slots)', { locations, slots });
  await q('DELETE FROM time_slots WHERE id IN (:slots)', { slots });
  await q('DELETE FROM serviceable_pincodes WHERE id IN (:ids)', { ids: ctx.pincodes });
  await q('DELETE FROM invoice_settings WHERE location_id IN (:locations)', { locations });
  await q('DELETE FROM locations WHERE id IN (:locations)', { locations });
  await sequelize.close();
});

// Shared between the cases (they run in order)
const S = {};

describe('Sign-in for the new levels', () => {
  test.each([
    ['counter staff', 'counter', 'counter_staff'],
    ['workshop staff', 'workshop', 'workshop_staff'],
  ])('%s signs in to the store panel with their store', async (_, prefix, role) => {
    const res = await request(app).post(`${API}/admin/login`).send({ email: `${prefix}-${RUN.toLowerCase()}@test.local`, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe(role);
    expect(res.body.data.user.location).toEqual({ id: loc1.id, name: loc1.name, code: loc1.code });
    expect(res.body.data.token).toBeTruthy();
  });

  test('an email typed with capitals still finds the (lowercase) staff login', async () => {
    const res = await request(app).post(`${API}/admin/login`).send({ email: `Counter-${RUN.toLowerCase()}@test.local`, password: PASSWORD });
    expect(res.status).toBe(200);
  });

  test.each(['closed-c', 'closed-w'])('staff of an inactive store (%s) are refused', async (prefix) => {
    const res = await request(app).post(`${API}/admin/login`).send({ email: `${prefix}-${RUN.toLowerCase()}@test.local`, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/location is not active/i);
  });

  test('a wrong password is still 401', async () => {
    const res = await request(app).post(`${API}/admin/login`).send({ email: `counter-${RUN.toLowerCase()}@test.local`, password: 'wrong-password' });
    expect(res.status).toBe(401);
  });

  test('a branch user without a store is refused on every request (never "all stores")', async () => {
    const lost = await makeUser({ role: 'workshop_staff', name: `Staff Lost ${RUN}`, locationId: null });
    const res = await as(generateToken({ id: lost.id, role: 'workshop_staff' })).get('/bookings');
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not linked to a location/i);
  });

  test('switching a store off ends its staff\'s sessions at once (requests and token refresh), not only new sign-ins', async () => {
    const closing = await Location.create({ name: `Staff Closing ${RUN}`, code: `K${RUN}`, invoicePrefix: `K${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive: true, pickupEnabled: true });
    ctx.locations.push(closing.id);
    const signedIn = [];
    for (const role of ['manager', 'counter_staff', 'workshop_staff']) {
      const u = await makeUser({ role, name: `Staff Closing ${role} ${RUN}`, locationId: closing.id });
      signedIn.push({ id: u.id, token: generateToken({ id: u.id, role }) });
    }
    for (const u of signedIn) expect((await as(u.token).get('/admin/bookings/status-counts')).status).toBe(200);
    const refreshed = await request(app).post(`${API}/auth/refresh-token`).send({ refreshToken: generateRefreshToken({ id: signedIn[1].id }) });
    expect(refreshed.status).toBe(200);

    expect((await as(adminToken).put(`/admin/locations/${closing.id}`, { isActive: false })).status).toBe(200);
    for (const u of signedIn) {
      const res = await as(u.token).get('/admin/bookings/status-counts');
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/location is not active/i);
    }
    const refused = await request(app).post(`${API}/auth/refresh-token`).send({ refreshToken: generateRefreshToken({ id: signedIn[1].id }) });
    expect(refused.status).toBe(401);
    // The owner is not tied to a store and keeps working
    expect((await as(adminToken).get('/admin/bookings/status-counts')).status).toBe(200);
  });

  test('GET /admin/me: the signed-in user as they are now (level and store follow Team page changes)', async () => {
    const moving = await makeUser({ role: 'counter_staff', name: `Staff Me ${RUN}`, email: `me-${RUN.toLowerCase()}@test.local`, locationId: loc1.id });
    const token = generateToken({ id: moving.id, role: 'counter_staff' });
    let res = await as(token).get('/admin/me');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: moving.id, role: 'counter_staff', location: { id: loc1.id, name: loc1.name, code: loc1.code } });
    expect(res.body.data.password).toBeUndefined();

    expect((await as(adminToken).put(`/admin/staff/${moving.id}`, { role: 'workshop_staff', locationId: loc2.id })).status).toBe(200);
    res = await as(token).get('/admin/me'); // the same (old) token
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ role: 'workshop_staff', location: { id: loc2.id, name: loc2.name } });

    const owner = await as(adminToken).get('/admin/me');
    expect(owner.status).toBe(200);
    expect(owner.body.data).toMatchObject({ id: admin.id, role: 'admin' });
    expect((await as(customerToken).get('/admin/me')).status).toBe(403);
  });
});

describe('Orders: own store only', () => {
  beforeAll(async () => {
    S.online = await rawBooking({ status: 'confirmed', orderType: 'online', pickupDate: indiaDay(1), timeSlotId: slotA.id, estimatedDeliveryDate: indiaDay(3) },
      [{ quantity: 2, price: 50, name: 'Shirt' }, { quantity: 1, price: 200, name: 'Blazer', serviceId: dryClean?.id || null }]);
    S.other = await rawBooking({ locationId: loc2.id, status: 'confirmed', orderType: 'offline', addressId: null });
  });

  test.each([
    ['counter', () => counterToken],
    ['workshop', () => workshopToken],
  ])('%s sees their store\'s orders, whatever store header or ?locationId they send', async (_, token) => {
    for (const headers of [{}, { 'X-Location-Id': loc2.id }]) {
      for (const query of [`?search=${RUN}&limit=100`, `?search=${RUN}&limit=100&locationId=${loc2.id}`]) {
        const res = await as(token(), headers).get(`/bookings${query}`);
        expect(res.status).toBe(200);
        const ids = res.body.data.bookings.map(b => b.id);
        expect(ids).toContain(S.online.id);
        expect(ids).not.toContain(S.other.id);
        expect(res.body.data.bookings.every(b => b.locationId === loc1.id)).toBe(true);
      }
    }
  });

  test.each([
    ['counter', () => counterToken],
    ['workshop', () => workshopToken],
  ])("%s gets 404 for another store's order (detail, history, garments)", async (_, token) => {
    const t = as(token());
    expect((await t.get(`/bookings/${S.other.id}`)).status).toBe(404);
    expect((await t.get(`/admin/bookings/${S.other.id}/events`)).status).toBe(404);
    expect((await t.get(`/admin/bookings/${S.other.id}/garments`)).status).toBe(404);
    expect((await t.patch(`/bookings/${S.other.id}/status`, { status: 'in_process' })).status).toBe(404);
  });

  test("counter staff get 404 for another store's invoice, payments and schedule", async () => {
    const t = as(counterToken);
    expect((await t.get(`/admin/bookings/${S.other.id}/invoice`)).status).toBe(404);
    expect((await t.get(`/admin/bookings/${S.other.id}/payments`)).status).toBe(404);
    expect((await t.patch(`/admin/bookings/${S.other.id}/schedule`, { dueDate: indiaDay(2) })).status).toBe(404);
  });

  test('own-store order detail works for both levels', async () => {
    expect((await as(counterToken).get(`/bookings/${S.online.id}`)).status).toBe(200);
    expect((await as(workshopToken).get(`/bookings/${S.online.id}`)).status).toBe(200);
  });

  test('status counts follow the own store, not the header', async () => {
    const res = await as(workshopToken, { 'X-Location-Id': loc2.id }).get(`/admin/bookings/status-counts?search=${RUN}`);
    expect(res.status).toBe(200);
    expect(res.body.data.counts.confirmed).toBeGreaterThanOrEqual(1);
    const mine = await Booking.count({ where: { locationId: loc1.id, status: 'confirmed' } });
    expect(res.body.data.counts.confirmed).toBe(mine);
  });
});

describe('What each level may reach', () => {
  test('workshop staff are refused the front desk and management endpoints', async () => {
    const t = as(workshopToken);
    const id = S.online.id;
    const refused = await Promise.all([
      t.post('/admin/pos/create-order', { customerName: 'X', items: [] }),
      t.get('/admin/pos/orders'),
      t.get(`/admin/bookings/${id}/payments`),
      t.post(`/admin/bookings/${id}/payments`, { amount: 10, method: 'cash' }),
      t.get(`/admin/bookings/${id}/invoice`),
      t.post(`/admin/bookings/${id}/invoice`),
      t.get(`/bookings/${id}/invoice`),
      t.post(`/admin/bookings/${id}/deliver`, { receiverName: 'X' }),
      t.post(`/admin/bookings/${id}/collect`, { collectedBy: 'X' }),
      t.post(`/admin/bookings/${id}/assign-driver`, { driverId: admin.id }),
      t.patch(`/admin/bookings/${id}/schedule`, { dueDate: indiaDay(2) }),
      t.post(`/admin/bookings/${id}/garments`, { name: 'Shirt' }),
      t.post(`/admin/bookings/${id}/finalize-pricing`),
      t.put(`/admin/bookings/${id}/bill`, { items: [] }),
      t.get('/admin/users'),
      t.get('/admin/gst'),
      t.get('/admin/delivery-boys'),
      t.get('/admin/pickup/slots'),
      t.get('/admin/invoice-settings'),
      t.get('/admin/invoices/missing'),
      t.get('/admin/dashboard'),
      t.post(`/admin/receiving/${id}/approve`),
    ]);
    refused.forEach((res) => expect(res.status).toBe(403));
  });

  test('workshop staff can use the board, processing and receiving endpoints', async () => {
    const t = as(workshopToken);
    for (const p of ['/admin/bookings/status-counts', '/admin/bookings/summary', '/admin/locations', '/admin/services',
      '/admin/receiving/search', `/admin/bookings/${S.online.id}/garments`, `/admin/bookings/${S.online.id}/events`, `/admin/receiving/${S.online.id}`]) {
      const res = await t.get(p);
      expect([p, res.status]).toEqual([p, 200]);
    }
  });

  test('counter staff are refused the management endpoints', async () => {
    const t = as(counterToken);
    const refused = await Promise.all([
      t.get('/admin/dashboard'),
      t.post('/admin/delivery-boys', { name: 'X', phone: phone() }),
      t.put(`/admin/delivery-boys/${admin.id}`, { name: 'X' }),
      t.del(`/admin/delivery-boys/${admin.id}`),
      t.post(`/admin/receiving/${S.online.id}/approve`),
      t.put('/admin/invoice-settings', { settings: { footer: `Hijack ${RUN}` } }),
      t.post('/admin/invoice-settings/preview', {}),
    ]);
    refused.forEach((res) => expect(res.status).toBe(403));
  });

  test('counter staff can use the front desk endpoints', async () => {
    const t = as(counterToken);
    for (const p of ['/admin/users', '/admin/gst', '/admin/delivery-boys', '/admin/pickup/slots', '/admin/pickup/summary', '/admin/pos/orders',
      '/admin/pos/stats', '/admin/invoice-settings', '/admin/invoices/missing', `/admin/bookings/${S.online.id}/payments`]) {
      const res = await t.get(p);
      expect([p, res.status]).toEqual([p, 200]);
    }
  });

  test.each([
    ['counter', () => counterToken],
    ['workshop', () => workshopToken],
    ['manager', () => managerToken],
  ])('%s is refused the owner-only endpoints', async (_, token) => {
    const t = as(token());
    const refused = await Promise.all([
      t.get('/admin/staff'),
      t.post('/admin/staff', { name: 'X' }),
      t.put(`/admin/staff/${admin.id}`, { name: 'X' }),
      t.post(`/admin/bookings/${S.online.id}/correct-status`, { status: 'confirmed', reason: 'testing' }),
      t.post('/admin/categories', { name: 'X' }),
      t.get('/admin/drivers'),
      t.get(`/admin/users/${customer.id}`),
      t.post(`/admin/locations/${loc1.id}/managers`, {}),
    ]);
    refused.forEach((res) => expect(res.status).toBe(403));
  });

  test('counter staff read their own store\'s invoice settings, never the global ones', async () => {
    const res = await as(counterToken).get('/admin/invoice-settings?locationId=global');
    expect(res.status).toBe(200);
    expect(res.body.data.locationId).toBe(loc1.id);
    expect(res.body.data.canEditGlobal).toBe(false);
    expect(res.body.data.managerKeys).toBe(true);
  });

  test('GET /admin/locations: own store only; contacts for the manager, not for counter / workshop staff', async () => {
    for (const token of [counterToken, workshopToken]) {
      const res = await as(token, { 'X-Location-Id': loc2.id }).get('/admin/locations');
      expect(res.status).toBe(200);
      expect(res.body.data.map(l => l.id)).toEqual([loc1.id]);
      expect(res.body.data[0].managers).toBeUndefined();
      expect(JSON.stringify(res.body.data)).not.toContain(`mgr-${RUN.toLowerCase()}@test.local`);
    }
    const mgr = await as(managerToken).get('/admin/locations');
    expect(mgr.body.data.map(l => l.id)).toEqual([loc1.id]);
    expect(mgr.body.data[0].managers.map(m => m.email)).toContain(`mgr-${RUN.toLowerCase()}@test.local`);
    expect(mgr.body.data[0].counts.staff).toBeGreaterThanOrEqual(3); // manager, counter and workshop staff
  });

  test('a store with only counter / workshop staff cannot be deleted', async () => {
    const res = await as(adminToken).del(`/admin/locations/${locOff.id}`);
    expect(res.status).toBe(409);
  });

  test('staff accounts are not listed as customers in GET /admin/users', async () => {
    const res = await as(adminToken).get(`/admin/users?search=${RUN}&limit=100`);
    expect(res.status).toBe(200);
    const roles = res.body.data.users.map(u => u.role);
    expect(roles).not.toContain('counter_staff');
    expect(roles).not.toContain('workshop_staff');
    expect(roles).not.toContain('manager');
    expect(res.body.data.users.map(u => u.id)).toContain(customer.id);
  });

  test('branch staff get customers only from GET /admin/users (no owner accounts); the owner still sees them', async () => {
    for (const token of [counterToken, managerToken]) {
      const owners = await as(token).get('/admin/users?role=admin&limit=100');
      expect(owners.status).toBe(200);
      expect(owners.body.data.users).toEqual([]);
      expect(owners.body.data.total).toBe(0);
      const everyone = await as(token).get('/admin/users?limit=100');
      expect(everyone.body.data.users.map(u => u.role)).not.toContain('admin');
      expect(JSON.stringify(everyone.body.data.users)).not.toContain(admin.id);
    }
    const mine = await as(adminToken).get('/admin/users?role=admin&limit=100');
    expect(mine.status).toBe(200);
    expect(mine.body.data.users.map(u => u.id)).toContain(admin.id);
  });
});

describe('Order status moves per level', () => {
  test('the shared rule matches the matrix', () => {
    expect(canMoveStatus('workshop_staff', 'confirmed', 'in_process')).toBe(true);
    expect(canMoveStatus('workshop_staff', 'picked_up', 'in_process')).toBe(true);
    expect(canMoveStatus('workshop_staff', 'in_process', 'ready')).toBe(true);
    expect(canMoveStatus('workshop_staff', 'ready', 'ready_for_pickup')).toBe(false);
    expect(canMoveStatus('counter_staff', 'ready', 'out_for_delivery')).toBe(true);
    expect(canMoveStatus('counter_staff', 'confirmed', 'cancelled')).toBe(false);
    expect(canMoveStatus('manager', 'confirmed', 'cancelled')).toBe(true);
    expect(canMoveStatus('customer', 'confirmed', 'in_process')).toBe(false);
  });

  test('workshop staff start cleaning and mark ready, and nothing else', async () => {
    const t = as(workshopToken);
    const store = await rawBooking({ status: 'confirmed', orderType: 'offline', addressId: null });
    expect((await t.patch(`/bookings/${store.id}/status`, { status: 'in_process' })).status).toBe(200);
    expect((await t.patch(`/bookings/${store.id}/status`, { status: 'ready' })).status).toBe(200);
    const handover = await t.patch(`/bookings/${store.id}/status`, { status: 'ready_for_pickup' });
    expect(handover.status).toBe(403);
    expect(handover.body.message).toBe("Your role can't move an order from ready to ready_for_pickup");

    const picked = await rawBooking({ status: 'picked_up' });
    expect((await t.patch(`/bookings/${picked.id}/status`, { status: 'in_process' })).status).toBe(200);
    const app1 = await rawBooking({ status: 'confirmed' });
    expect((await t.patch(`/bookings/${app1.id}/status`, { status: 'pickup_scheduled' })).status).toBe(403);
    expect((await t.patch(`/bookings/${app1.id}/status`, { status: 'cancelled', reason: 'testing' })).status).toBe(403);
    expect((await Booking.findByPk(app1.id)).status).toBe('confirmed');
  });

  test('counter staff make every move except cancelling', async () => {
    const t = as(counterToken);
    const b = await rawBooking({ status: 'pending' });
    expect((await t.patch(`/bookings/${b.id}/status`, { status: 'confirmed' })).status).toBe(200);
    expect((await t.patch(`/bookings/${b.id}/status`, { status: 'pickup_scheduled' })).status).toBe(200);
    expect((await t.patch(`/bookings/${b.id}/status`, { status: 'picked_up' })).status).toBe(200);
    expect((await t.patch(`/bookings/${b.id}/status`, { status: 'in_process' })).status).toBe(200);
    expect((await t.patch(`/bookings/${b.id}/status`, { status: 'ready' })).status).toBe(200);
    expect((await t.patch(`/bookings/${b.id}/status`, { status: 'ready_for_pickup' })).status).toBe(200);
    const cancel = await t.patch(`/bookings/${b.id}/status`, { status: 'cancelled', reason: 'customer asked' });
    expect(cancel.status).toBe(403);
    expect((await Booking.findByPk(b.id)).status).toBe('ready_for_pickup');
    // ...and the handover is theirs (collect at the counter)
    const collect = await t.post(`/admin/bookings/${b.id}/collect`, { collectedBy: 'Staff Customer' });
    expect(collect.status).toBe(200);
  });

  test('the manager may cancel', async () => {
    const b = await rawBooking({ status: 'confirmed' });
    expect((await as(managerToken).patch(`/bookings/${b.id}/status`, { status: 'cancelled', reason: 'customer asked' })).status).toBe(200);
  });
});

describe('Garment stages per level', () => {
  const DELIVERED_REFUSED = 'Only the counter can mark garments delivered';
  beforeAll(async () => {
    S.garmentOrder = await rawBooking({ status: 'in_process', orderType: 'offline', addressId: null });
    S.garments = [];
    for (let i = 1; i <= 3; i += 1) {
      S.garments.push(await BookingGarment.create({ bookingId: S.garmentOrder.id, sequence: i, tagNumber: `TST-${RUN}-G${i}`, name: 'Shirt', status: 'received' }));
    }
  });

  test('the shared rule: every store level sets the processing stages; only the front desk marks delivered', () => {
    for (const role of ['admin', 'manager', 'counter_staff', 'workshop_staff']) {
      for (const status of ['received', 'washing', 'dry_cleaning', 'ironing', 'quality_check', 'packed', 'ready']) {
        expect([role, status, canSetGarmentStatus(role, status)]).toEqual([role, status, true]);
      }
    }
    expect(canSetGarmentStatus('workshop_staff', 'delivered')).toBe(false);
    expect(canSetGarmentStatus('counter_staff', 'delivered')).toBe(true);
    expect(canSetGarmentStatus('manager', 'delivered')).toBe(true);
    expect(canSetGarmentStatus('admin', 'delivered')).toBe(true);
    expect(canSetGarmentStatus('customer', 'washing')).toBe(false);
  });

  test('workshop staff move garments through processing but are refused "delivered" (one garment and in bulk)', async () => {
    const t = as(workshopToken);
    const [g1, g2] = S.garments;
    expect((await t.patch(`/admin/garments/${g1.id}/status`, { status: 'washing' })).status).toBe(200);
    expect((await t.patch(`/admin/garments/${g1.id}/status`, { status: 'ready' })).status).toBe(200);
    const one = await t.patch(`/admin/garments/${g1.id}/status`, { status: 'delivered' });
    expect(one.status).toBe(403);
    expect(one.body.message).toBe(DELIVERED_REFUSED);
    const bulk = await t.patch(`/admin/bookings/${S.garmentOrder.id}/garments/status`, { status: 'delivered' });
    expect(bulk.status).toBe(403);
    expect(bulk.body.message).toBe(DELIVERED_REFUSED);
    const picked = await t.patch(`/admin/bookings/${S.garmentOrder.id}/garments/status`, { status: 'delivered', garmentIds: [g2.id] });
    expect(picked.status).toBe(403);
    expect((await BookingGarment.count({ where: { bookingId: S.garmentOrder.id, status: 'delivered' } }))).toBe(0);
    // The processing stages in bulk are still theirs
    expect((await t.patch(`/admin/bookings/${S.garmentOrder.id}/garments/status`, { status: 'packed' })).status).toBe(200);
    const rows = await BookingGarment.findAll({ where: { bookingId: S.garmentOrder.id } });
    expect(rows.map(g => g.status)).toEqual(['packed', 'packed', 'packed']);
  });

  test('counter staff mark garments delivered (one, and in bulk); the manager may too', async () => {
    const [g1, g2, g3] = S.garments;
    expect((await as(counterToken).patch(`/admin/garments/${g1.id}/status`, { status: 'delivered' })).status).toBe(200);
    expect((await as(counterToken).patch(`/admin/bookings/${S.garmentOrder.id}/garments/status`, { status: 'delivered', garmentIds: [g2.id] })).status).toBe(200);
    expect((await as(managerToken).patch(`/admin/garments/${g3.id}/status`, { status: 'delivered' })).status).toBe(200);
    const rows = await BookingGarment.findAll({ where: { bookingId: S.garmentOrder.id } });
    expect(rows.every(g => g.status === 'delivered')).toBe(true);
  });
});

describe('Staff accounts API (owner only)', () => {
  test('the owner creates a counter staff login: email lowercased, phone normalised', async () => {
    const digits = phone();
    const res = await as(adminToken).post('/admin/staff', {
      name: `  New Counter ${RUN} `, email: ` New-Counter-${RUN}@Test.Local `, phone: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`, password: PASSWORD, role: 'counter_staff', locationId: loc1.id,
    });
    expect(res.status).toBe(201);
    const row = res.body.data;
    expect(row).toMatchObject({ name: `New Counter ${RUN}`, email: `new-counter-${RUN.toLowerCase()}@test.local`, phone: digits, role: 'counter_staff', isActive: true, location: { id: loc1.id, name: loc1.name } });
    expect(row.password).toBeUndefined();
    S.newStaff = row;
    const user = await User.findByPk(row.id);
    expect(user.isVerified).toBe(true);
    expect(user.isProfileComplete).toBe(true);
    expect(await bcrypt.compare(PASSWORD, user.password)).toBe(true);

    const login = await request(app).post(`${API}/admin/login`).send({ email: row.email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('counter_staff');
  });

  test.each([
    ['an owner role', { role: 'admin' }],
    ['a customer role', { role: 'customer' }],
    ['a short name', { name: 'A' }],
    ['a bad email', { email: 'not-an-email' }],
    ['a bad phone', { phone: '12345' }],
    ['a short password', { password: 'short' }],
    ['an unknown store', { locationId: '11111111-1111-4111-8111-111111111111' }],
    ['an inactive store', { locationId: 'OFF' }],
    ['no store', { locationId: undefined }],
  ])('create with %s is 422', async (_, change) => {
    const body = { name: `Bad ${RUN}`, email: `bad-${crypto.randomBytes(3).toString('hex')}-${RUN}@test.local`, phone: phone(), password: PASSWORD, role: 'workshop_staff', locationId: loc1.id, ...change };
    if (body.locationId === 'OFF') body.locationId = locOff.id;
    const res = await as(adminToken).post('/admin/staff', body);
    expect(res.status).toBe(422);
  });

  test('an email (any case) or phone used by any other account is 409', async () => {
    const base = { name: `Dup ${RUN}`, password: PASSWORD, role: 'workshop_staff', locationId: loc1.id };
    const byEmail = await as(adminToken).post('/admin/staff', { ...base, email: S.newStaff.email.toUpperCase(), phone: phone() });
    expect(byEmail.status).toBe(409);
    expect(byEmail.body.message).toBe('A user with this email or phone already exists');
    const byPhone = await as(adminToken).post('/admin/staff', { ...base, email: `dup-${RUN.toLowerCase()}@test.local`, phone: customer.phone });
    expect(byPhone.status).toBe(409);
  });

  test('the list is filtered by store and level and ordered manager, counter, workshop', async () => {
    const res = await as(adminToken).get(`/admin/staff?locationId=${loc1.id}`);
    expect(res.status).toBe(200);
    const rows = res.body.data;
    expect(rows.every(r => r.location?.id === loc1.id)).toBe(true);
    expect(rows.map(r => r.id)).toEqual(expect.arrayContaining([counter.id, S.newStaff.id]));
    const order = rows.map(r => ['manager', 'counter_staff', 'workshop_staff'].indexOf(r.role));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(Object.keys(rows[0]).sort()).toEqual(['email', 'id', 'isActive', 'lastLoginAt', 'location', 'name', 'phone', 'role']);

    const workshops = await as(adminToken, { 'X-Location-Id': loc2.id }).get(`/admin/staff?locationId=${loc1.id}&role=workshop_staff`);
    expect(workshops.body.data.length).toBeGreaterThanOrEqual(1);
    expect(workshops.body.data.every(r => r.role === 'workshop_staff' && r.location.id === loc1.id)).toBe(true);
    const byHeader = await as(adminToken, { 'X-Location-Id': loc2.id }).get('/admin/staff');
    expect(byHeader.body.data.every(r => r.location?.id === loc2.id)).toBe(true);
    const everyStore = await as(adminToken, { 'X-Location-Id': loc2.id }).get('/admin/staff?locationId=all');
    expect(everyStore.body.data.map(r => r.id)).toEqual(expect.arrayContaining([counter.id]));
    expect((await as(adminToken).get('/admin/staff?locationId=nope')).status).toBe(422);
    expect((await as(adminToken).get('/admin/staff?role=admin')).status).toBe(422);
    const all = await as(adminToken).get('/admin/staff');
    expect(all.body.data.some(r => ['admin', 'superadmin', 'driver', 'customer'].includes(r.role))).toBe(false);
  });

  test('the owner changes level, store, password and active state', async () => {
    const res = await as(adminToken).put(`/admin/staff/${S.newStaff.id}`, {
      role: 'workshop_staff', locationId: loc2.id, password: `${PASSWORD}-2`, isActive: false, name: `Moved Staff ${RUN}`,
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ role: 'workshop_staff', isActive: false, name: `Moved Staff ${RUN}`, location: { id: loc2.id, name: loc2.name } });
    const user = await User.findByPk(S.newStaff.id);
    expect(await bcrypt.compare(`${PASSWORD}-2`, user.password)).toBe(true);
    // Inactive: no sign-in
    expect((await request(app).post(`${API}/admin/login`).send({ email: S.newStaff.email, password: `${PASSWORD}-2` })).status).toBe(403);
    // An empty password on edit leaves it unchanged
    expect((await as(adminToken).put(`/admin/staff/${S.newStaff.id}`, { password: '', isActive: true })).status).toBe(200);
    expect(await bcrypt.compare(`${PASSWORD}-2`, (await User.findByPk(S.newStaff.id)).password)).toBe(true);
  });

  test('edits are validated the same way', async () => {
    const t = as(adminToken);
    expect((await t.put(`/admin/staff/${S.newStaff.id}`, { role: 'admin' })).status).toBe(422);
    expect((await t.put(`/admin/staff/${S.newStaff.id}`, { email: 'nope' })).status).toBe(422);
    expect((await t.put(`/admin/staff/${S.newStaff.id}`, { locationId: locOff.id })).status).toBe(422);
    expect((await t.put(`/admin/staff/${S.newStaff.id}`, { phone: customer.phone })).status).toBe(409);
    expect((await t.put(`/admin/staff/${S.newStaff.id}`, { isActive: 'yes' })).status).toBe(422);
  });

  test('only staff accounts can be edited here (404 for owner, customer and unknown ids)', async () => {
    const t = as(adminToken);
    expect((await t.put(`/admin/staff/${admin.id}`, { name: 'Hijack' })).status).toBe(404);
    expect((await t.put(`/admin/staff/${customer.id}`, { name: 'Hijack' })).status).toBe(404);
    expect((await t.put('/admin/staff/not-a-uuid', { name: 'Hijack' })).status).toBe(404);
    expect((await User.findByPk(admin.id)).name).not.toBe('Hijack');
  });

  test('the Locations page manager endpoints still work (on the same checks)', async () => {
    const t = as(adminToken);
    const email = `loc-mgr-${RUN.toLowerCase()}@test.local`;
    const created = await t.post(`/admin/locations/${loc2.id}/managers`, { name: `Loc Manager ${RUN}`, email, phone: phone(), password: PASSWORD });
    expect(created.status).toBe(201);
    expect(created.body.data.email).toBe(email);
    expect((await User.findByPk(created.body.data.id)).role).toBe('manager');
    const updated = await t.put(`/admin/managers/${created.body.data.id}`, { name: `Loc Manager Two ${RUN}`, isActive: false });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ name: `Loc Manager Two ${RUN}`, isActive: false });
    expect((await t.put(`/admin/managers/${counter.id}`, { name: 'X' })).status).toBe(404); // not a manager
    expect((await t.post(`/admin/locations/${loc2.id}/managers`, { name: `Dup Manager ${RUN}`, email, phone: phone(), password: PASSWORD })).status).toBe(409);
    expect((await t.post(`/admin/locations/${loc2.id}/managers`, { name: `Bad Manager ${RUN}`, email: `bad-mgr-${RUN.toLowerCase()}@test.local`, phone: '123', password: PASSWORD })).status).toBe(422);
  });
});

describe('Edit dates: PATCH /admin/bookings/:id/schedule', () => {
  test('counter staff move the pickup and set a due date and time', async () => {
    const res = await as(counterToken).patch(`/admin/bookings/${S.online.id}/schedule`, {
      pickupDate: indiaDay(0), timeSlotId: slotB.id, dueDate: indiaDay(2), dueTime: '16:30', note: 'Customer asked',
    });
    expect(res.status).toBe(200);
    const row = res.body.data;
    expect(row).toMatchObject({ id: S.online.id, pickupDate: indiaDay(0), timeSlotId: slotB.id, estimatedDeliveryDate: indiaDay(2), dueTime: '16:30' });
    expect(row.timeSlot).toMatchObject({ startTime: '14:00', endTime: '16:00' });
    expect(Array.isArray(row.services)).toBe(true);

    const event = await BookingEvent.findOne({ where: { bookingId: S.online.id, type: 'rescheduled' } });
    expect(event.actorId).toBe(counter.id);
    expect(event.note).toBe('Customer asked');
    expect(event.details.from).toMatchObject({ pickupDate: indiaDay(1), timeSlotId: slotA.id, dueDate: indiaDay(3), dueTime: null });
    expect(event.details.to).toMatchObject({ pickupDate: indiaDay(0), timeSlotId: slotB.id, dueDate: indiaDay(2), dueTime: '16:30' });

    const history = await as(workshopToken).get(`/admin/bookings/${S.online.id}/events`);
    const shown = history.body.data.events.find(e => e.type === 'rescheduled');
    expect(shown.details.to.dueTime).toBe('16:30');

    const detail = await as(counterToken).get(`/bookings/${S.online.id}`);
    expect(detail.body.data.dueTime).toBe('16:30');
  });

  test('the current values sent back are not a change; dueTime null clears the time', async () => {
    const t = as(counterToken);
    const same = await t.patch(`/admin/bookings/${S.online.id}/schedule`, { pickupDate: indiaDay(0), timeSlotId: slotB.id });
    expect(same.status).toBe(200);
    expect(same.body.message).toBe('Nothing changed');
    const cleared = await t.patch(`/admin/bookings/${S.online.id}/schedule`, { dueTime: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.dueTime).toBeNull();
    expect(cleared.body.data.estimatedDeliveryDate).toBe(indiaDay(2));
  });

  test.each([
    ['nothing to change', {}],
    ['a past pickup date', { pickupDate: indiaDay(-1) }],
    ['a bad pickup date', { pickupDate: '2026-02-30' }],
    ['an inactive slot', { timeSlotId: 'OFF' }],
    ["a slot the store doesn't offer", { timeSlotId: 'ELSEWHERE' }],
    ['a due date before the order was placed', { dueDate: indiaDay(-1) }],
    ['a due date before the (new) pickup date', { pickupDate: indiaDay(3), dueDate: indiaDay(2) }],
    ['a pickup moved past the due date', { pickupDate: indiaDay(9) }],
    ['a bad due time', { dueTime: '25:00' }],
    ['a due time like 4pm', { dueTime: '4pm' }],
    ['a long note', { dueDate: indiaDay(4), note: 'x'.repeat(501) }],
  ])('%s is 422', async (_, change) => {
    const body = { ...change };
    if (body.timeSlotId === 'OFF') body.timeSlotId = slotOff.id;
    if (body.timeSlotId === 'ELSEWHERE') body.timeSlotId = slotElsewhere.id;
    const res = await as(counterToken).patch(`/admin/bookings/${S.online.id}/schedule`, body);
    expect(res.status).toBe(422);
  });

  test('a due date before the order was placed is 422; a due time needs a due date', async () => {
    const store = await rawBooking({ status: 'confirmed', orderType: 'offline', addressId: null, estimatedDeliveryDate: null });
    const t = as(counterToken);
    expect((await t.patch(`/admin/bookings/${store.id}/schedule`, { dueDate: indiaDay(-2) })).status).toBe(422);
    expect((await t.patch(`/admin/bookings/${store.id}/schedule`, { dueTime: '12:00' })).status).toBe(422);
    const ok = await t.patch(`/admin/bookings/${store.id}/schedule`, { dueDate: indiaDay(0), dueTime: '12:00' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ estimatedDeliveryDate: indiaDay(0), dueTime: '12:00', area: null });
    // A store order has no pickup to move
    expect((await t.patch(`/admin/bookings/${store.id}/schedule`, { pickupDate: indiaDay(1) })).status).toBe(409);
    S.storeOrder = store;
  });

  test('the history records the due date and time together, and the pickup date and slot together', async () => {
    const t = as(counterToken);
    const details = async (bookingId) => (await BookingEvent.findOne({ where: { bookingId, type: 'rescheduled' } })).details;

    // A time-only change still records the (unchanged) due date, and nothing about the pickup
    const store = await rawBooking({ status: 'confirmed', orderType: 'offline', addressId: null, estimatedDeliveryDate: indiaDay(1) });
    expect((await t.patch(`/admin/bookings/${store.id}/schedule`, { dueTime: '16:00' })).status).toBe(200);
    expect(await details(store.id)).toEqual({ from: { dueDate: indiaDay(1), dueTime: null }, to: { dueDate: indiaDay(1), dueTime: '16:00' } });

    // A slot-only change records the (unchanged) pickup date and both slot labels, and nothing about the due
    const bySlot = await rawBooking({ status: 'confirmed', pickupDate: indiaDay(1), timeSlotId: slotA.id, estimatedDeliveryDate: indiaDay(3) });
    expect((await t.patch(`/admin/bookings/${bySlot.id}/schedule`, { timeSlotId: slotB.id })).status).toBe(200);
    expect(await details(bySlot.id)).toEqual({
      from: { pickupDate: indiaDay(1), timeSlotId: slotA.id, timeSlot: slotA.label },
      to: { pickupDate: indiaDay(1), timeSlotId: slotB.id, timeSlot: slotB.label },
    });

    // A date-only change records the (unchanged) slot
    const byDate = await rawBooking({ status: 'confirmed', pickupDate: indiaDay(1), timeSlotId: slotA.id, estimatedDeliveryDate: indiaDay(3) });
    expect((await t.patch(`/admin/bookings/${byDate.id}/schedule`, { pickupDate: indiaDay(2), dueDate: indiaDay(3) })).status).toBe(200);
    expect(await details(byDate.id)).toEqual({
      from: { pickupDate: indiaDay(1), timeSlotId: slotA.id, timeSlot: slotA.label },
      to: { pickupDate: indiaDay(2), timeSlotId: slotA.id, timeSlot: slotA.label },
    });
  });

  test('a picked-up order keeps its pickup; a finished order is locked', async () => {
    const t = as(counterToken);
    const picked = await rawBooking({ status: 'picked_up', pickupDate: indiaDay(0), timeSlotId: slotA.id });
    expect((await t.patch(`/admin/bookings/${picked.id}/schedule`, { pickupDate: indiaDay(1) })).status).toBe(409);
    expect((await t.patch(`/admin/bookings/${picked.id}/schedule`, { dueDate: indiaDay(1) })).status).toBe(200);
    const done = await rawBooking({ status: 'delivered' });
    expect((await t.patch(`/admin/bookings/${done.id}/schedule`, { dueDate: indiaDay(1) })).status).toBe(409);
  });

  test('the manager and the owner may edit dates; workshop staff and customers may not', async () => {
    expect((await as(managerToken).patch(`/admin/bookings/${S.online.id}/schedule`, { dueDate: indiaDay(4) })).status).toBe(200);
    expect((await as(adminToken).patch(`/admin/bookings/${S.online.id}/schedule`, { dueDate: indiaDay(5) })).status).toBe(200);
    expect((await as(workshopToken).patch(`/admin/bookings/${S.online.id}/schedule`, { dueDate: indiaDay(6) })).status).toBe(403);
    expect((await as(customerToken).patch(`/admin/bookings/${S.online.id}/schedule`, { dueDate: indiaDay(6) })).status).toBe(403);
    expect((await Booking.findByPk(S.online.id)).estimatedDeliveryDate).toBe(indiaDay(5));
  });
});

describe('Schedule Pickup reads: a branch user sees their own store only', () => {
  beforeAll(async () => {
    // Inactive rules, so nothing is charged differently while the tests run
    S.ownRule = await DeliveryChargeRule.create({ name: `Staff Own Rule ${RUN}`, locationId: loc1.id, freeAbove: 300, deliveryCharge: 40, isActive: false });
    S.otherRule = await DeliveryChargeRule.create({ name: `Staff Other Rule ${RUN}`, locationId: loc2.id, freeAbove: 300, deliveryCharge: 40, isActive: false });
    S.ownOverride = await SlotDateOverride.create({ timeSlotId: slotA.id, locationId: loc1.id, date: indiaDay(5), maxBookings: 1 });
    S.otherOverride = await SlotDateOverride.create({ timeSlotId: slotA.id, locationId: loc2.id, date: indiaDay(5), maxBookings: 2 });
    S.ownException = await PickupDateException.create({ date: indiaDay(6), locationId: loc1.id, isOpen: false, reason: `Staff ${RUN}` });
    S.otherException = await PickupDateException.create({ date: indiaDay(6), locationId: loc2.id, isOpen: false, reason: `Staff ${RUN}` });
  });

  test.each([
    ['manager', () => managerToken],
    ['counter', () => counterToken],
  ])('%s: delivery charges, slot capacities, slot overrides and date exceptions of their store only (whatever header)', async (_, token) => {
    const t = as(token(), { 'X-Location-Id': loc2.id });
    const onlyOwn = (ids) => ids.every(id => id === null || id === loc1.id);

    const charges = await t.get('/admin/pickup/delivery-charges');
    expect(charges.status).toBe(200);
    expect(charges.body.data.applying.map(a => a.locationId)).toEqual([loc1.id]);
    const rules = charges.body.data.rules.map(r => r.id);
    expect(rules).toContain(S.ownRule.id);
    expect(rules).not.toContain(S.otherRule.id);
    expect(onlyOwn(charges.body.data.rules.map(r => r.locationId))).toBe(true);

    const slots = await t.get('/admin/pickup/slots');
    expect(slots.status).toBe(200);
    expect(slots.body.data.find(s => s.id === slotA.id).locations).toEqual([{ locationId: loc1.id, maxBookings: 5 }]);
    expect(slots.body.data.find(s => s.id === slotElsewhere.id).locations).toEqual([]);
    expect(onlyOwn(slots.body.data.flatMap(s => s.locations.map(l => l.locationId)))).toBe(true);

    const overrides = await t.get('/admin/pickup/slot-overrides');
    expect(overrides.status).toBe(200);
    expect(overrides.body.data.map(o => o.id)).toContain(S.ownOverride.id);
    expect(overrides.body.data.map(o => o.id)).not.toContain(S.otherOverride.id);
    expect(onlyOwn(overrides.body.data.map(o => o.locationId))).toBe(true);

    const exceptions = await t.get('/admin/pickup/date-exceptions');
    expect(exceptions.status).toBe(200);
    expect(exceptions.body.data.map(x => x.id)).toContain(S.ownException.id);
    expect(exceptions.body.data.map(x => x.id)).not.toContain(S.otherException.id);
    expect(onlyOwn(exceptions.body.data.map(x => x.locationId))).toBe(true);

    const stores = await t.get('/admin/pickup/locations');
    expect(stores.body.data.map(l => l.id)).toEqual([loc1.id]);
  });

  test('the owner still sees every store', async () => {
    const t = as(adminToken);
    const charges = await t.get('/admin/pickup/delivery-charges');
    expect(charges.body.data.applying.map(a => a.locationId)).toEqual(expect.arrayContaining([loc1.id, loc2.id]));
    expect(charges.body.data.rules.map(r => r.id)).toEqual(expect.arrayContaining([S.ownRule.id, S.otherRule.id]));
    const slots = await t.get('/admin/pickup/slots');
    expect(slots.body.data.find(s => s.id === slotElsewhere.id).locations).toEqual([{ locationId: loc2.id, maxBookings: 5 }]);
    expect((await t.get('/admin/pickup/slot-overrides')).body.data.map(o => o.id)).toEqual(expect.arrayContaining([S.ownOverride.id, S.otherOverride.id]));
    expect((await t.get('/admin/pickup/date-exceptions')).body.data.map(x => x.id)).toEqual(expect.arrayContaining([S.ownException.id, S.otherException.id]));
  });
});

describe('Order card fields on the staff order list', () => {
  beforeAll(async () => {
    S.inProcess = await rawBooking({ status: 'in_process', pickupDate: indiaDay(-1), timeSlotId: slotA.id, total: 350, subtotal: 350, amountPaid: 100 },
      [{ quantity: 3, price: 50, name: 'Shirt' }, { quantity: 1, price: 200, name: 'Kurta' }]);
    let seq = 0;
    for (const status of ['washing', 'ironing', 'received']) {
      seq += 1;
      await BookingGarment.create({ bookingId: S.inProcess.id, sequence: seq, tagNumber: `TST-${RUN}-${seq}`, name: 'Shirt', status });
    }
    S.ironing = await rawBooking({ status: 'in_process', addressId: null, orderType: 'offline' });
    await BookingGarment.create({ bookingId: S.ironing.id, sequence: 1, tagNumber: `TST-${RUN}-I1`, name: 'Shirt', status: 'ironing' });
    await BookingGarment.create({ bookingId: S.ironing.id, sequence: 2, tagNumber: `TST-${RUN}-I2`, name: 'Shirt', status: 'ready' });
    S.done = await rawBooking({ status: 'in_process', addressId: null, orderType: 'offline' });
    await BookingGarment.create({ bookingId: S.done.id, sequence: 1, tagNumber: `TST-${RUN}-D1`, name: 'Shirt', status: 'ready' });
    S.bare = await rawBooking({ status: 'in_process', addressId: null, orderType: 'offline' }, []);
  });

  test('services, area, process stage, balance and slot times are in every staff row', async () => {
    const res = await as(counterToken).get(`/bookings?search=${RUN}&limit=100&status=in_process,confirmed`);
    expect(res.status).toBe(200);
    const byId = new Map(res.body.data.bookings.map(b => [b.id, b]));

    const online = byId.get(S.online.id);
    const expected = [defaultService, dryClean].filter(Boolean).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    expect(online.services.map(s => s.code)).toEqual(expected.map(s => s.code));
    expect(Object.keys(online.services[0]).sort()).toEqual(['code', 'icon', 'id', 'name']);
    expect(online.area).toBe(`Staff Area ${RUN}`);
    expect(online.processStage).toBeNull(); // only in_process orders have one
    expect(online.timeSlot).toEqual({ label: slotB.label, startTime: '14:00', endTime: '16:00' }); // moved to slot B above
    expect(online).toHaveProperty('dueTime');

    const inProcess = byId.get(S.inProcess.id);
    expect(inProcess.processStage).toBe('cleaning');
    expect(inProcess.balanceDue).toBe(250);
    expect(inProcess.paymentState).toBe('partially_paid');
    expect(inProcess.timeSlot.startTime).toBe('10:00');
    expect(byId.get(S.ironing.id).processStage).toBe('ironing');
    expect(byId.get(S.done.id).processStage).toBe('done');
    expect(byId.get(S.bare.id).processStage).toBeNull();
    expect(byId.get(S.bare.id).services).toEqual([]);
    expect(byId.get(S.bare.id).area).toBeNull();
    // Existing staff fields are kept
    expect(inProcess).toHaveProperty('failedAttempts', 0);
    expect(inProcess.location).toMatchObject({ id: loc1.id });
  });

  test('a garment stage of packing, and received when nothing has started', async () => {
    const g = await BookingGarment.findOne({ where: { bookingId: S.inProcess.id, status: 'washing' } });
    await g.update({ status: 'packed' });
    const ironing = await BookingGarment.findOne({ where: { bookingId: S.inProcess.id, status: 'ironing' } });
    await ironing.update({ status: 'received' });
    let res = await as(workshopToken).get(`/bookings?search=${RUN}&limit=100&status=in_process`);
    expect(res.body.data.bookings.find(b => b.id === S.inProcess.id).processStage).toBe('packing');
    await g.update({ status: 'received' });
    res = await as(workshopToken).get(`/bookings?search=${RUN}&limit=100&status=in_process`);
    expect(res.body.data.bookings.find(b => b.id === S.inProcess.id).processStage).toBe('received');
  });

  test('a cancelled prepaid order refunded to the wallet is "refunded" with nothing due (not "paid")', async () => {
    const paid = await rawBooking({ status: 'confirmed', paymentMethod: 'wallet', paymentStatus: 'paid', amountPaid: 100 });
    await Payment.create({ bookingId: paid.id, kind: 'payment', amount: 100, method: 'wallet', source: 'wallet', status: 'captured' });
    let res = await as(counterToken).get(`/bookings?search=${RUN}&limit=100&status=confirmed`);
    expect(res.body.data.bookings.find(b => b.id === paid.id)).toMatchObject({ paymentState: 'paid', balanceDue: 0 });

    const cancel = await as(managerToken).patch(`/bookings/${paid.id}/status`, { status: 'cancelled', reason: 'customer asked' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.paymentStatus).toBe('refunded');
    res = await as(counterToken).get(`/bookings?search=${RUN}&limit=100&status=cancelled`);
    const row = res.body.data.bookings.find(b => b.id === paid.id);
    expect(row).toMatchObject({ paymentStatus: 'refunded', paymentState: 'refunded', balanceDue: 0 });
    // The detail and the payments summary agree
    const detail = await as(counterToken).get(`/bookings/${paid.id}`);
    expect(detail.body.data.payment).toMatchObject({ paymentState: 'refunded', balanceDue: 0, creditDue: 0 });
  });

  test("customers' own order list is unchanged (no card fields, slot label only)", async () => {
    const res = await as(customerToken).get('/bookings?limit=100');
    expect(res.status).toBe(200);
    const mine = res.body.data.bookings.find(b => b.id === S.inProcess.id);
    expect(mine).toBeTruthy();
    expect(mine.services).toBeUndefined();
    expect(mine.processStage).toBeUndefined();
    expect(mine.balanceDue).toBeUndefined();
    expect(Object.keys(mine.timeSlot)).toEqual(['label']);
  });
});
