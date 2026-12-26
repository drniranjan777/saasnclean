/**
 * Deleting a customer: by themselves in the app (SMS code), or by the owner in the panel.
 * Runs on the database in .env (or DB_NAME); everything it makes is deleted afterwards.
 *
 *   npx jest tests/integration/account-deletion.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken, generateRefreshToken } = require('../../src/config/jwt');
const { User, Location, Category, Item, Address, Booking, Wallet, Review } = require('../../src/models');
const BookingEvent = require('../../src/models/booking-event.model');
const Notification = require('../../src/models/notification.model');
const PosDraft = require('../../src/models/pos-draft.model');
const { CartItem, Favorite } = require('../../src/models/cart.model');
const { SubscriptionPlan, UserSubscription } = require('../../src/models/subscription.model');
const { WalletTransaction } = require('../../src/models/wallet.model');
const { Payment, Invoice, PaymentWebhookEvent } = require('../../src/models/billing.model');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const smsService = require('../../src/services/sms.service');
const accountDeletion = require('../../src/services/account-deletion.service');
const { findCustomers } = require('../../src/services/pos-counter.service');

jest.setTimeout(60000);
const API = '/api/v1';
const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const users = [];
let owner; let counter; let store; let category; let item; let code; let n = 0;

const call = (method, path, token, body) => {
  const r = request(app)[method](API + path).set('Authorization', `Bearer ${token}`);
  return body === undefined ? r : r.send(body);
};
const makeUser = async (fields = {}) => {
  const user = await User.create({ name: `Asha ${RUN}`, email: `del-${RUN}-${n += 1}@test.local`, phone: `9${crypto.randomInt(100000000, 999999999)}`, role: 'customer', isVerified: true, deviceToken: 'phone-1', avatar: 'me.jpg', ...fields });
  users.push(user.id);
  return Object.assign(user, { token: generateToken({ id: user.id, role: user.role }) });
};
const order = (user, fields = {}) => Booking.create({
  orderNumber: `D${RUN}${n += 1}`, userId: user.id, locationId: store.id, customerName: user.name, customerPhone: user.phone, customerNote: 'Ring the bell', notes: 'Asha is home after 5',
  paymentMethod: 'cod', paymentStatus: 'paid', status: 'delivered', orderType: 'online', subtotal: 100, total: 100, amountPaid: 100, ...fields,
});
const withCode = async (user) => {
  const sent = await call('post', '/profile/deletion/otp', user.token);
  expect(sent.status).toBe(200);
  return call('delete', '/profile', user.token, { otp: code });
};

beforeAll(async () => {
  jest.spyOn(smsService, 'dispatchOtp').mockImplementation(async () => { code = '4821'; return { storedValue: `test:${code}`, provider: 'test' }; });
  jest.spyOn(smsService, 'verifyStoredOtp').mockImplementation(async (phone, otp, stored) => stored === `test:${otp}`);
  store = await Location.create({ name: `Deletion ${RUN}`, code: `D${RUN}`, invoicePrefix: `D${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive: true });
  owner = await makeUser({ role: 'admin', name: 'Owner' });
  counter = await makeUser({ role: 'counter_staff', name: 'Counter', locationId: store.id });
  category = await Category.create({ name: `Deletion ${RUN}`, slug: `deletion-${RUN.toLowerCase()}`, isActive: false });
  item = await Item.create({ name: `Shirt ${RUN}`, categoryId: category.id, price: 50, isActive: true });
});

afterAll(async () => {
  const q = (sql) => sequelize.query(sql, { replacements: { users, store: store.id, item: item.id, category: category.id, run: `%${RUN}%` } });
  await q('DELETE FROM payment_webhook_events WHERE event_id LIKE :run');
  await q('DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE location_id = :store)');
  await q('DELETE FROM invoices WHERE booking_id IN (SELECT id FROM bookings WHERE location_id = :store)');
  await q('DELETE FROM pos_drafts WHERE location_id = :store');
  await q('DELETE FROM bookings WHERE location_id = :store');
  await q('DELETE FROM wallet_transactions WHERE user_id IN (:users)');
  await q('DELETE FROM admin_audit_logs WHERE actor_id IN (:users)');
  await q('DELETE FROM auth_audit_logs WHERE user_id IN (:users)');
  await q('DELETE FROM users WHERE id IN (:users)');
  await q('DELETE FROM subscription_plans WHERE name LIKE :run');
  await q('DELETE FROM items WHERE id = :item');
  await q('DELETE FROM categories WHERE id = :category');
  await q('DELETE FROM locations WHERE id = :store');
  await sequelize.close();
});

describe('The customer deletes their account', () => {
  test('nothing about them is left, except on issued invoices, and the money stays the same', async () => {
    const asha = await makeUser(); const other = await makeUser({ name: 'Someone else' });
    const { phone, email } = asha;
    const [used] = await Promise.all(['12 MG Road', '99 Unused Lane'].map((addressLine) => Address.create({ userId: asha.id, fullName: asha.name, phone, addressLine, city: 'Hyderabad', pincode: '500039', lat: 17.4, lng: 78.4, isDefault: addressLine[0] === '1' })));
    const app1 = await order(asha, { addressId: used.id, receivedBy: 'Her brother' });
    const walkIn = await order(asha, { userId: null, customerPhone: `+91 ${phone}`, orderType: 'offline', status: 'collected', collectedBy: asha.name });
    const cancelled = await order(asha, { status: 'cancelled', paymentStatus: 'pending', amountPaid: 0 });
    const others = await order(other);
    await BookingEvent.create({ bookingId: app1.id, type: 'status', toStatus: 'delivered', receiverName: 'Her brother' });
    await Payment.create({ bookingId: app1.id, kind: 'payment', amount: 100, method: 'razorpay', source: 'app', status: 'captured', gatewayPaymentId: `pay_${RUN}` });
    const event = (id, email1) => ({ provider: 'razorpay', eventId: `${RUN}-${id}`, eventType: 'payment.captured', status: 'processed', payload: { payload: { payment: { entity: { id, email: email1, contact: `+91${phone}`, vpa: 'asha@upi', amount: 10000 } } } } });
    await PaymentWebhookEvent.bulkCreate([event(`pay_${RUN}`, email), event(`pay_other_${RUN}`.replace(RUN, 'X'), 'other@test.local')]);
    await sequelize.query(
      `INSERT INTO invoices (id, booking_id, location_id, invoice_number, customer, created_at, updated_at) VALUES (:id, :b, :l, :num, CAST(:c AS jsonb), now(), now())`,
      { replacements: { id: crypto.randomUUID(), b: app1.id, l: store.id, num: `D${RUN}-1`, c: JSON.stringify({ name: asha.name, phone }) } },
    );
    await CartItem.create({ userId: asha.id, itemId: item.id, quantity: 1 });
    await Favorite.create({ userId: asha.id, itemId: item.id });
    await Notification.create({ userId: asha.id, title: 'Hello Asha', body: 'Your order is ready', message: 'Your order is ready', type: 'order' });
    await Review.create({ userId: asha.id, itemId: item.id, rating: 1, comment: 'Asha says no' });
    await Review.create({ userId: other.id, itemId: item.id, rating: 5 });
    await Item.update({ avgRating: 3, reviewCount: 2 }, { where: { id: item.id } });
    const plan = await SubscriptionPlan.create({ name: `Gold ${RUN}`, price: 100, duration: 1, durationType: 'month', durationUnit: 'month' });
    await UserSubscription.create({ userId: asha.id, planId: plan.id, status: 'active', startDate: new Date(), endDate: new Date(Date.now() + 864e5), amountPaid: 100 });
    const wallet = await Wallet.create({ userId: asha.id, balance: 0 });
    await WalletTransaction.create({ walletId: wallet.id, userId: asha.id, type: 'debit', amount: 100, balanceAfter: 0, description: 'Payment for order', referenceType: 'order_payment' });
    const draft = await PosDraft.create({ locationId: store.id, orderNumber: `H${RUN}`, status: 'held', bill: { customer: { name: asha.name, phone, userId: asha.id }, garments: [] }, customerName: asha.name, customerPhone: phone });

    const before = await call('get', '/profile/deletion', asha.token);
    expect(before.body.data).toMatchObject({ canDelete: true, openOrders: [], unpaidOrders: [], walletBalance: 0, membership: `Gold ${RUN}` });
    const done = await withCode(asha);
    expect(done.body).toMatchObject({ success: true });
    expect(done.status).toBe(200);

    const shell = await User.findByPk(asha.id);
    expect(shell).toMatchObject({ name: 'Deleted customer', email: null, avatar: null, deviceToken: null, otp: null, isActive: false });
    expect(shell.deletedAt).toBeTruthy();
    expect(shell.phone).toMatch(/^[a-z]{15}$/);

    for (const b of [app1, walkIn, cancelled]) {
      await b.reload();
      expect(b).toMatchObject({ userId: asha.id, customerName: 'Deleted customer', customerPhone: null, customerNote: null, notes: null });
      expect(Number(b.total)).toBe(100);
    }
    expect(app1.receivedBy).toBe('Deleted customer'); expect(walkIn.collectedBy).toBe('Deleted customer');
    expect(cancelled.receivedBy).toBeNull();
    expect((await BookingEvent.findOne({ where: { bookingId: app1.id } })).receiverName).toBe('Deleted customer');
    const addresses = await Address.findAll({ where: { userId: asha.id } });
    expect(addresses).toHaveLength(1);
    expect(addresses[0]).toMatchObject({ id: used.id, fullName: 'Deleted customer', phone: null, addressLine: 'Deleted', lat: null, lng: null, pincode: '500039' });
    for (const model of [CartItem, Favorite, Notification, Review]) expect(await model.count({ where: { userId: asha.id } })).toBe(0);
    await item.reload();
    expect([Number(item.avgRating), item.reviewCount]).toEqual([5, 1]);
    expect((await UserSubscription.findOne({ where: { userId: asha.id } })).endDate <= new Date()).toBe(true);
    await draft.reload();
    expect(draft).toMatchObject({ customerName: null, customerPhone: null, status: 'held' });
    expect(draft.bill).toEqual({ customer: { name: '', phone: '', userId: null }, garments: [] });

    // Kept: the payment, the wallet's history and the invoice as it was issued
    expect(await Payment.count({ where: { bookingId: app1.id } })).toBe(1);
    expect(await WalletTransaction.count({ where: { userId: asha.id } })).toBe(1);
    expect((await Invoice.findOne({ where: { bookingId: app1.id } })).customer).toMatchObject({ name: asha.name, phone });
    const [mine, theirs] = await Promise.all([`${RUN}-pay_${RUN}`, `${RUN}-pay_other_X`].map((eventId) => PaymentWebhookEvent.findOne({ where: { eventId } })));
    expect(mine.payload.payload.payment.entity).toEqual({ id: `pay_${RUN}`, amount: 10000 });
    expect(theirs.payload.payload.payment.entity.email).toBe('other@test.local');

    // Somebody else's data is untouched
    await others.reload(); await other.reload();
    expect(others.customerPhone).toBe(other.phone); expect(other.name).toBe('Someone else');

    // Signed out everywhere, and in nobody's list
    expect((await call('get', '/profile', asha.token)).status).toBe(401);
    expect((await request(app).post(`${API}/auth/refresh-token`).send({ refreshToken: generateRefreshToken({ id: asha.id }) })).status).toBe(401);
    expect((await call('get', '/admin/users?search=Deleted', owner.token)).body.data.users).toEqual([]);
    expect((await call('get', `/admin/users/${asha.id}`, owner.token)).status).toBe(404);
    expect((await call('patch', `/admin/users/${asha.id}/block`, owner.token)).status).toBe(404);
    expect((await call('post', '/admin/wallet/credit-user', owner.token, { userId: asha.id, amount: 5, reason: 'x' })).status).toBe(404);
    expect(await findCustomers('Deleted customer', store.id)).toEqual([]);
    expect(await findCustomers(phone, store.id)).toEqual([]);
    expect((await call('get', '/admin/reports/customers?range=all', owner.token)).status).not.toBe(500);

    // The same number starts afresh
    await request(app).post(`${API}/auth/send-otp`).send({ phone });
    const again = await request(app).post(`${API}/auth/verify-otp`).send({ phone, otp: code });
    expect(again.status).toBe(200);
    users.push(again.body.data.user.id);
    expect(again.body.data.user).toMatchObject({ name: null, email: null, isProfileComplete: false });
    expect(again.body.data.user.id).not.toBe(asha.id);
    expect((await call('get', '/profile', again.body.data.token)).body.data.summary).toMatchObject({ ordersCount: 0, addressCount: 0 });
  });

  test('refused while an order is open, unpaid, or the wallet has money, and nothing is touched', async () => {
    const ravi = await makeUser({ name: 'Ravi' });
    const open = await order(ravi, { status: 'in_process' });
    const refused = async (data) => {
      const status = (await call('get', '/profile/deletion', ravi.token)).body.data;
      expect(status).toMatchObject({ canDelete: false, ...data });
      const res = await call('post', '/profile/deletion/otp', ravi.token);
      expect(res.status).toBe(409); expect(res.body.data).toMatchObject(data);
      expect((await call('delete', '/profile', ravi.token, { otp: '4821' })).status).toBe(409);
      expect((await call('delete', `/admin/users/${ravi.id}`, owner.token)).status).toBe(409);
      await ravi.reload();
      expect(ravi).toMatchObject({ name: 'Ravi', deletedAt: null, otp: null });
    };
    await refused({ openOrders: [open.orderNumber] });
    await open.update({ status: 'delivered', paymentStatus: 'pending', amountPaid: 40 });
    await refused({ openOrders: [], unpaidOrders: [open.orderNumber], amountOwed: 60 });
    await open.update({ paymentStatus: 'paid', amountPaid: 100 });
    // A counter bill with the same number counts too
    const walkIn = await order(ravi, { userId: null, status: 'ready', orderType: 'offline' });
    await refused({ openOrders: [walkIn.orderNumber] });
    await walkIn.update({ status: 'collected' });
    await Wallet.create({ userId: ravi.id, balance: 250 });
    await refused({ openOrders: [], unpaidOrders: [], walletBalance: 250 });
    // The store gave the money back and took it out of the wallet
    expect((await call('post', '/admin/wallet/debit-user', owner.token, { userId: ravi.id, amount: 250, reason: 'Refunded in cash' })).status).toBe(200);
    expect((await call('get', '/profile/deletion', ravi.token)).body.data.canDelete).toBe(true);
  });

  test('needs the right code, and a wrong one does not look like an ended session', async () => {
    const mina = await makeUser();
    expect((await call('delete', '/profile', mina.token, {})).status).toBe(422);
    expect((await call('delete', '/profile', mina.token, { otp: '4821' })).status).toBe(400); // none asked for
    // Always to their own number, whatever is sent
    await call('post', '/profile/deletion/otp', mina.token, { phone: '9000000000' });
    expect(smsService.dispatchOtp).toHaveBeenLastCalledWith(mina.phone);
    const wrong = await call('delete', '/profile', mina.token, { otp: '1111' });
    expect(wrong.status).toBe(422); expect(wrong.body.message).toMatch(/Invalid OTP/);
    expect((await mina.reload()).deletedAt).toBeNull();
    expect((await call('delete', '/profile', mina.token, { otp: code })).status).toBe(200);
  });

  test('staff can not delete themselves here, and nobody without a session', async () => {
    for (const u of [owner, counter]) {
      expect((await call('get', '/profile/deletion', u.token)).status).toBe(403);
      expect((await call('delete', '/profile', u.token, { otp: '4821' })).status).toBe(403);
    }
    expect((await request(app).delete(`${API}/profile`).send({ otp: '4821' })).status).toBe(401);
  });

  test('two requests at once delete once', async () => {
    const twin = await makeUser();
    const results = await Promise.allSettled([accountDeletion.deleteCustomer(twin.id), accountDeletion.deleteCustomer(twin.id)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });
});

describe('The owner deletes a customer', () => {
  test('only the owner, only customers, and the log names nobody', async () => {
    const lata = await makeUser();
    expect((await call('delete', `/admin/users/${lata.id}`, counter.token)).status).toBe(403);
    expect((await call('delete', `/admin/users/${lata.id}`, lata.token)).status).toBe(403);
    expect((await call('delete', `/admin/users/${counter.id}`, owner.token)).status).toBe(403);
    expect((await call('delete', '/admin/users/nobody', owner.token)).status).toBe(404);
    expect((await call('delete', `/admin/users/${lata.id}`, owner.token)).status).toBe(200);
    expect((await call('delete', `/admin/users/${lata.id}`, owner.token)).status).toBe(404);
    const [log, ...more] = await AdminAuditLog.findAll({ where: { action: 'customer.delete', entityId: lata.id } });
    expect(more).toEqual([]);
    expect(log).toMatchObject({ actorId: owner.id, before: null, after: null });
  });
});
