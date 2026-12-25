/**
 * Fills a new demo store (laundry-trials, Company Code DEMO) with staff, customers and the orders of the last weeks, up
 * to this minute: every tab of the Orders page and every report has something to show. Only ever run on the demo store's
 * new database, after trial-store.js.
 *
 * The orders are made through the store's own API, one step after another, while this process's clock runs from four
 * weeks ago to now. So the bills, payments, history and reports are what a real store would have.
 */
const RealDate = Date;
let shift = 0;
global.Date = class extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + shift); }
  static now() { return RealDate.now() + shift; }
};

const app = require('../src/app');
const { sequelize } = require('../src/config/db');
const { generateToken } = require('../src/config/jwt');
const { User, Location, Booking, BookingItem, Address } = require('../src/models');
const { Item } = require('../src/models/category.model');
const { TimeSlot } = require('../src/models/booking.model');
const BookingEvent = require('../src/models/booking-event.model');
const GstSettings = require('../src/models/gst-settings.model');
const { CODE, TAX } = require('../src/config/store-country');
const { TIME_ZONE } = require('../src/config/store-time');
const { DIAL, normalisePhone } = require('../src/utils/phone');
const { generateOrderNumber } = require('../src/utils/helpers');
const { nextInvoiceNumber } = require('../src/services/location.service');
const { recordPayment } = require('../src/services/payment-ledger.service');

const HOUR = 60 * 60 * 1000; const DAY = 24 * HOUR;
const PLACES = {
  IN: {
    store: { addressLine: '12, 100 Feet Road, Indiranagar', city: 'Bengaluru', state: 'Karnataka', pincode: '560038' }, taxNo: '29ABCDE1234F1Z5', phone: (n) => `90000000${n}`, country: 'India',
    names: ['Ananya Rao', 'Rohit Sharma', 'Meera Nair', 'Arjun Patel', 'Kavya Reddy', 'Imran Khan', 'Sneha Iyer', 'Vikram Singh', 'Divya Menon', 'Rahul Verma', 'Pooja Shah', 'Karthik Raj'],
    boys: ['Suresh Kumar', 'Manoj Yadav'], counter: 'Lakshmi Devi',
    streets: [['24, 12th Main, Indiranagar', '560038'], ['7, CMH Road', '560038'], ['3, Palm Grove Road', '560047'], ['81, 6th Cross, Domlur', '560071']], price: (p) => p, online: 'upi',
  },
  AE: {
    store: { addressLine: 'Shop 4, Al Barsha 1', city: 'Dubai', state: 'Dubai', pincode: 'Al Barsha' }, taxNo: '100000000000003', phone: (n) => `+9715000000${n}`, country: 'United Arab Emirates',
    names: ['Omar Khalid', 'Sara Ahmed', 'James Reid', 'Fatima Noor', 'Khalid Saeed', 'Mariam Ali', 'Priya Nair', 'Hassan Yousef', 'Emma Wilson', 'Yousef Karim', 'Layla Hamdan', 'Daniel Cruz'],
    boys: ['Bilal Ahmed', 'Ramesh Thapa'], counter: 'Grace Santos',
    streets: [['Villa 12, Street 8', 'Al Barsha'], ['Apt 1204, Marina Walk', 'Dubai Marina'], ['Villa 3, Street 21', 'Jumeirah'], ['Apt 506, Lake View', 'JLT']],
    price: (p) => Math.max(3, Math.round(p / 7)), online: 'card', // the starting prices are India's
  },
};
const place = PLACES[CODE];

// The same store every time: "random" numbers that always come in the same order
let seed = 20261;
const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const pick = (list) => list[Math.floor(rand() * list.length)];
const between = (a, b) => a + rand() * (b - a);
// The store is open from 9 to 9 on its own clock: in the past weeks nothing happens at night
const ahead = Math.round((RealDate.parse(`${new Date().toLocaleString('sv-SE', { timeZone: TIME_ZONE }).replace(' ', 'T')}Z`) - RealDate.now()) / 60000) * 60000;
const midnight = (at) => Math.floor((at + ahead) / DAY) * DAY - ahead;
const daytime = (at) => { const hour = (at - midnight(at)) / HOUR; return hour < 9 ? midnight(at) + between(9, 10) * HOUR : hour > 20.8 ? midnight(at) + DAY + between(9, 10) * HOUR : at; };
const dayOf = (at) => new Date(at).toLocaleDateString('en-CA', { timeZone: TIME_ZONE });

const main = async () => {
  if (process.env.TRIAL_STORE !== '1' || process.env.DEMO_STORE !== '1') throw new Error('Only for the demo store');
  if (!place) throw new Error('The demo store is for India or the UAE');
  if (await Booking.count()) throw new Error('This store already has orders');
  shift = -30 * DAY; // staff and customers were there before the first order
  const store = await Location.findOne({ where: { code: 'MAIN' } });
  await store.update({ ...place.store });
  const gst = await GstSettings.findOne();
  await gst.update({ isEnabled: true, gstin: place.taxNo, businessName: store.name, businessAddress: `${place.store.addressLine}, ${place.store.city}`, businessPhone: store.phone, gstRate: TAX.rate });
  const items = await Item.findAll({ order: [['sort_order', 'ASC']] });
  for (const i of items) await i.update({ price: place.price(Number(i.price)) });

  const person = (name, n, role, more) => User.create({ name, phone: normalisePhone(place.phone(n)), countryCode: DIAL, role, isVerified: true, isActive: true, isProfileComplete: true, ...more });
  const counter = await person(place.counter, 11, 'counter_staff', { locationId: store.id });
  const boys = []; for (const [i, name] of place.boys.entries()) boys.push(await person(name, 21 + i, 'driver', { locationId: store.id }));
  const slots = await TimeSlot.findAll({ order: [['sort_order', 'ASC']] });

  const server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, body, who = counter) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${generateToken({ id: who.id, role: who.role })}`, 'X-Location-Id': store.id }, body: JSON.stringify(body) });
    const answer = await res.json();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${answer.message}`);
    return answer.data;
  };
  const move = (o, status) => call('PATCH', `/bookings/${o.id}/status`, { status });
  const due = async (o) => { const b = await Booking.findByPk(o.id); return Math.max(0, Math.round((Number(b.total) - Number(b.amountPaid)) * 100) / 100); };
  // Unpaid orders are paid in cash at the handover
  const cash = async (o) => { const d = await due(o); return d > 0 ? { cashCollected: d } : {}; };

  // Everything that happens, each at its own time
  const now = RealDate.now(); const plan = [];
  const at = (time, work) => plan.push([Math.min(time, now), plan.length, work]);
  /** The steps of one order: `at` each so many hours after it, in this order; `past`: in opening hours */
  const steps = (time, past) => { let last = time; return (hours, work) => { last = Math.max(last + 60000, past ? daytime(time + hours * HOUR) : time + hours * HOUR); at(last, work); }; };
  const basket = () => { const out = new Map(); for (let i = 0; i < 1 + Math.floor(rand() * 3); i += 1) { const item = pick(items); out.set(item.id, { item, qty: 1 + Math.floor(rand() * 4) }); } return [...out.values()]; };

  /** A counter order; `plan`: hours after it at which each next thing happens */
  const offline = (time, plan = {}) => {
    const o = {}; const n = Math.floor(rand() * place.names.length); const lines = basket(); const pays = rand() < 0.6; const method = pays ? pick(['cod', place.online]) : 'cod';
    at(time, async () => {
      const { booking } = await call('POST', '/admin/pos/create-order', {
        customerName: place.names[n], customerPhone: place.phone(40 + n), items: lines.map(({ item, qty }) => ({ itemId: item.id, name: item.name, quantity: qty, price: Number(item.price) })),
        paymentMethod: method, paymentMethodDetail: { cod: 'Cash', upi: 'UPI', card: 'Card' }[method], paymentStatus: pays ? 'paid' : 'pending', expectedDeliveryDate: dayOf(time + (plan.due ?? 2) * DAY), locationId: store.id,
      });
      o.id = booking.id;
    });
    const step = steps(time, plan.past);
    if (plan.stage) step(plan.stage[1], () => call('PATCH', `/admin/bookings/${o.id}/process-step`, { step: plan.stage[0] }));
    if (plan.ready) step(plan.ready, () => move(o, 'ready'));
    if (plan.done) {
      step(plan.done, () => move(o, 'ready_for_pickup'));
      step(plan.done, async () => call('POST', `/admin/bookings/${o.id}/collect`, { collectedBy: place.names[n], ...(await cash(o)) }));
    }
  };

  const customers = {};
  const customer = async (n) => {
    if (customers[n]) return customers[n];
    const user = await person(place.names[n], 40 + n, 'customer'); const [addressLine, pincode] = place.streets[n % place.streets.length];
    const address = await Address.create({ userId: user.id, fullName: user.name, phone: user.phone, addressLine, city: place.store.city, state: place.store.state, pincode, country: place.country, isDefault: true });
    customers[n] = { user, address };
    return customers[n];
  };
  /** An order from the customer app */
  const online = (time, plan = {}) => {
    const o = {}; const n = Math.floor(rand() * place.names.length); const lines = basket(); const pays = rand() < 0.5; const boy = pick(boys); const slot = plan.past || plan.pickupIn ? pick(slots) : slots.at(-1); // today: the last pickup time, so it isn't late already
    at(time, async () => {
      const { user, address } = await customer(n);
      const subtotal = lines.reduce((s, { item, qty }) => s + Number(item.price) * qty, 0);
      const tax = Math.round(subtotal * TAX.rate) / 100; const half = TAX.split ? Math.round(tax * 50) / 100 : 0;
      await sequelize.transaction(async (transaction) => {
        const b = await Booking.create({
          userId: user.id, orderNumber: await generateOrderNumber(transaction), invoiceNumber: await nextInvoiceNumber(store.id, transaction), addressId: address.id, locationId: store.id, orderType: 'online', orderSource: 'app', customerName: user.name, customerPhone: user.phone,
          pickupDate: dayOf(time + (plan.pickupIn || 0) * DAY), timeSlotId: slot.id, estimatedDeliveryDate: dayOf(time + (plan.due ?? 2) * DAY), subtotal, gstRate: TAX.rate, gstAmount: tax, cgst: half, sgst: half ? tax - half : 0, total: subtotal + tax,
          paymentMethod: pays ? place.online : 'cod', status: 'pending', disclaimerAccepted: true,
        }, { transaction });
        for (const { item, qty } of lines) await BookingItem.create({ bookingId: b.id, itemId: item.id, name: item.name, quantity: qty, price: item.price, lineTotal: Number(item.price) * qty }, { transaction });
        await BookingEvent.create({ bookingId: b.id, actorId: user.id, type: 'status', toStatus: 'pending' }, { transaction });
        if (pays) await recordPayment(b, { amount: subtotal + tax, method: place.online, source: 'app' }, transaction);
        o.id = b.id;
      });
    });
    const next = steps(time, plan.past); const step = (key, work) => { if (plan[key] !== undefined) next(plan[key], work); };
    step('accept', () => move(o, 'pickup_scheduled'));
    step('assign', () => call('POST', `/admin/bookings/${o.id}/assign-driver`, { driverId: boy.id }));
    step('start', () => call('POST', `/admin/bookings/${o.id}/start-pickup`, {}));
    step('pick', () => move(o, 'picked_up'));
    step('receive', async () => call('POST', `/admin/receiving/${o.id}/verify`, { lines: (await BookingItem.findAll({ where: { bookingId: o.id } })).map((i) => ({ bookingItemId: i.id, receivedQuantity: i.quantity })) }));
    step('receive', () => call('POST', `/admin/bookings/${o.id}/invoice`, {}));
    if (plan.stage) next(plan.stage[1], () => call('PATCH', `/admin/bookings/${o.id}/process-step`, { step: plan.stage[0] }));
    step('ready', () => move(o, 'ready'));
    step('send', () => move(o, 'out_for_delivery'));
    step('done', async () => call('POST', `/admin/bookings/${o.id}/deliver`, { receiverName: place.names[n], ...(await cash(o)) }));
  };

  // The last four weeks, finished, a little busier each week
  for (let d = 28; d >= 3; d -= 1) {
    const count = 2 + (d < 15 ? 1 : 0) + (rand() < 0.4 ? 1 : 0);
    for (let i = 0; i < count; i += 1) {
      const time = midnight(now) - d * DAY + between(9, 20) * HOUR;
      if (rand() < 0.6) offline(time, { past: true, ready: between(18, 30), done: between(32, 50) });
      else online(time, { past: true, accept: 0.3, assign: 0.5, start: 2, pick: 2.6, receive: 3.5, ready: between(22, 30), send: between(31, 34), done: between(35, 46) });
    }
  }
  // Handed over in the last hours
  offline(now - 26 * HOUR, { ready: 20, done: 25.2 }); offline(now - 30 * HOUR, { ready: 22, done: 28 }); offline(now - 47 * HOUR, { ready: 20, done: 24 });
  online(now - 40 * HOUR, { accept: 0.2, assign: 0.4, start: 2, pick: 2.5, receive: 3, ready: 26, send: 38, done: 39.2 });
  // Out for delivery, and ready
  for (const h of [44, 38]) online(now - h * HOUR, { accept: 0.2, assign: 0.4, start: 2, pick: 2.5, receive: 3, ready: 27, send: h - 0.6 });
  offline(now - 28 * HOUR, { ready: 25, due: 1 }); offline(now - 50 * HOUR, { ready: 40 }); online(now - 42 * HOUR, { accept: 0.2, assign: 0.4, start: 2, pick: 2.5, receive: 3, ready: 40 });
  // Being cleaned
  offline(now - 26 * HOUR, { stage: ['ironing', 20], due: 1 }); offline(now - 5 * HOUR, { stage: ['cleaning', 1] }); offline(now - 1.2 * HOUR);
  online(now - 20 * HOUR, { accept: 0.2, assign: 0.4, start: 2, pick: 2.5, receive: 3, stage: ['packing', 18] });
  // Waiting for their pickup, one at each step, and new ones
  online(now - 4 * HOUR, { accept: 0.3, assign: 0.5, start: 2, pick: 3.4 }); online(now - 3 * HOUR, { accept: 0.3, assign: 0.6, start: 2.6 }); online(now - 2.4 * HOUR, { accept: 0.3, assign: 0.7 }); online(now - 2 * HOUR, { accept: 0.4, pickupIn: 1 });
  online(now - 1.1 * HOUR, { pickupIn: 1 }); online(now - 0.5 * HOUR, { pickupIn: 1 }); online(now - 0.1 * HOUR, { pickupIn: 1 });

  plan.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [time, , work] of plan) { shift = time - RealDate.now(); await work(); }
  shift = 0;
  server.close(); server.closeAllConnections();
};

main().then(() => sequelize.close()).then(() => process.exit(0)).catch((e) => { console.error(e.stack); process.exit(1); });
