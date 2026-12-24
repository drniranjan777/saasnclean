/**
 * Counter billing (docs/ENHANCEMENT-DELIVERABLES.md §26): the billing page's settings, customer lookup, bills in
 * progress (pos_drafts: reserved order number, hold / resume, tags before payment) and create-order with one entry
 * per garment.
 *
 * Runs against the development database through the real Express app (supertest). Every row it creates belongs to
 * throw-away stores, users, items and services tagged with a RUN suffix, and is deleted in afterAll. Order numbers it
 * reserves are used up (a gap, like any rolled-back order leaves). The GST setting is one row for the whole business,
 * so the cases for other GST modes replace what the app reads (in this process only), never the row.
 * The page's own arithmetic (laundry-admin/src/pages/pos/billMath.js) is run in Node and compared with the server's;
 * those cases are skipped when the admin panel's source isn't next to the backend.
 * Needs migration 039 (pos_drafts) applied and an active admin.
 *
 *   npx jest tests/integration/pos-billing.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const {
  User, Category, Item, Location, LocationItemPrice, Booking, BookingItem, PosDraft,
} = require('../../src/models');
const {
  Service, ServiceItemPrice, BookingGarment, GarmentEvent, Invoice, Payment,
} = require('../../src/models/billing.model');
const GstSettings = require('../../src/models/gst-settings.model');
const { saveSettings, getEffectiveSettings } = require('../../src/services/invoice-settings.service');
const { signPrintLink } = require('../../src/services/print.service');
const { billTotals } = require('../../src/services/pos-draft.service');
const { generateOrderNumber } = require('../../src/utils/helpers');
const { toPaise } = require('../../src/utils/money');

jest.setTimeout(120000);

const API = '/api/v1';
// Starts with a letter: a search for an all-digit tag would also look through real phone numbers
const RUN = `P${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5)}`;
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const indiaDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const TOMORROW = indiaDay(1);
const NOWHERE = '11111111-1111-4111-8111-111111111111'; // a well-formed id of nothing

const ctx = { users: [], locations: [], services: [], items: [], categories: [] };
let storeA; let storeB; let storeOff;
let counter; let manager;
let Counter; let Manager; let Other; let Owner; let OwnerAtA; // signed-in clients
let tokens; // role → token, for the role matrix
let laundry; let express; let serviceOff; // the default service, a test one with its own prices, a switched-off one
let shirt; let pants; let gone; // gone: deleted from the catalogue by one of the cases
let gstRow;

const as = (token, store) => {
  const go = (method, p, body) => {
    let r = request(app)[method](API + p);
    if (token) r = r.set('Authorization', `Bearer ${token}`);
    if (store) r = r.set('X-Location-Id', store);
    return body === undefined ? r : r.send(body);
  };
  return {
    get: (p) => go('get', p), post: (p, b) => go('post', p, b || {}), put: (p, b) => go('put', p, b || {}), del: (p) => go('delete', p),
  };
};

const makeUser = async (fields) => {
  const user = await User.create({ phone: phone(), isVerified: true, isProfileComplete: true, ...fields });
  ctx.users.push(user.id);
  return user;
};

const row = (id) => PosDraft.findByPk(id);
const code = (res) => res.body.errors?.[0]?.code;

/** A garment of a bill as the page sends it */
const piece = (seq, over = {}) => ({ seq, itemId: shirt.id, name: shirt.name, serviceId: laundry.id, price: 50, discount: 0, color: '', size: '', remarks: '', ...over });
/** A whole bill: two shirts (one dearer, with a note), pants dry-cleaned with a discount, and a third shirt */
const sampleBill = (over = {}) => ({
  garments: [piece(1), piece(2, { price: 60, remarks: 'Stain <b>on</b> collar' }), piece(3, { itemId: pants.id, name: pants.name, serviceId: express.id, price: 70, discount: 10, color: 'Blue', size: 'L' }), piece(4)],
  customer: { name: `Walk In ${RUN}`, phone: '9000000001', userId: null },
  note: 'No starch\nHang the shirts',
  discount: { type: 'percent', value: 10 },
  payment: { method: 'upi', detail: 'PhonePe 4821', advance: 0 },
  ready: { date: TOMORROW, time: '18:00' },
  serviceId: laundry.id,
  ...over,
});
/** The order the page makes of a bill */
const orderOf = (bill, over = {}) => ({
  customerName: bill.customer.name, customerPhone: bill.customer.phone, customerNote: bill.note,
  garments: bill.garments.map(({ seq, ...g }) => ({ ...g, sequence: seq })),
  discount: 0, paymentMethod: 'cod', paymentMethodDetail: 'Cash', paymentStatus: 'paid',
  expectedDeliveryDate: bill.ready.date, dueTime: bill.ready.time, ...over,
});

const reserve = async (client = Counter, body) => {
  const res = await client.post('/admin/pos/drafts', body);
  expect(res.status).toBe(201);
  return res.body.data.draft;
};
const reserveWith = async (bill, client = Counter) => {
  const draft = await reserve(client);
  const res = await client.put(`/admin/pos/drafts/${draft.id}`, { bill });
  expect(res.status).toBe(200);
  return { ...res.body.data.draft, holder: draft.holder };
};
/** Delete a bill as the screen that has it */
const discard = (draft, client = Counter) => client.del(`/admin/pos/drafts/${draft.id}?holder=${draft.holder}`);

const open = (url) => { const u = new URL(url); return request(app).get(u.pathname + u.search); };
/** The labels of a tag page, one string each */
const labels = (html) => [...html.matchAll(/<div class="tag(?: compact)?" style=[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/g)].map(m => m[0].replace(/\s+/g, ' '));
const tagNumber = (draft, seq) => `TST-${storeA.code}-${draft.orderNumber}-${String(seq).padStart(3, '0')}`;

/** What the app reads as the GST setting, until restoreGst() */
const pretendGst = (fields) => jest.spyOn(GstSettings, 'findOne').mockImplementation(async () => GstSettings.build({ ...gstRow.toJSON(), ...fields }));

beforeAll(async () => {
  const owner = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!owner) throw new Error('The dev database needs an active admin user');
  gstRow = await GstSettings.findOne();
  if (!gstRow) throw new Error('The dev database needs a GST settings row');
  laundry = await Service.findOne({ where: { isDefault: true, isActive: true } });
  if (!laundry) throw new Error('The dev database needs an active default service');

  const store = async (prefix, isActive = true) => {
    const l = await Location.create({ name: `Counter ${prefix} ${RUN}`, code: `${prefix}${RUN}`, invoicePrefix: `${prefix}${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive });
    ctx.locations.push(l.id);
    return l;
  };
  storeA = await store('A');
  storeB = await store('B');
  storeOff = await store('Z', false);
  // Own tag settings, so the labels don't depend on how the business set its own
  await saveSettings(storeA.id, { roundOff: false, tag: { brand: 'TST', format: '{BRAND}-{BRANCH}-{ORDER}-{SEQ}', labelSize: '50x30', showDeliveryDate: true, showCustomerRef: false, showRemarks: true } });
  await saveSettings(storeB.id, { roundOff: true, tag: { brand: 'OTH', format: '{BRAND}-{BRANCH}-{ORDER}-{SEQ}', labelSize: '40x25' } });

  // An inactive category keeps the test items out of the apps and the panel
  const category = await Category.create({ name: `Counter test ${RUN}`, slug: `counter-test-${RUN.toLowerCase()}`, isActive: false });
  ctx.categories.push(category.id);
  const item = async (name, price) => {
    const i = await Item.create({ name: `${name} ${RUN}`, categoryId: category.id, price, isActive: true });
    ctx.items.push(i.id);
    return i;
  };
  shirt = await item('Shirt', 50);
  pants = await item('Pants', 70);
  gone = await item('Gown', 90);
  const service = async (name, isActive) => {
    const s = await Service.create({ name: `${name} ${RUN}`, code: `${name.toUpperCase().slice(0, 6)}_${RUN}`, isActive, sortOrder: 98 });
    ctx.services.push(s.id);
    return s;
  };
  express = await service('Express', true);
  serviceOff = await service('Retired', false);
  await ServiceItemPrice.create({ serviceId: express.id, itemId: shirt.id, price: 80.5, isAvailable: true });
  await ServiceItemPrice.create({ serviceId: express.id, itemId: gone.id, price: 0, isAvailable: false });
  await LocationItemPrice.create({ locationId: storeA.id, itemId: shirt.id, price: 45, isAvailable: true });

  counter = await makeUser({ role: 'counter_staff', name: `Priya ${RUN}`, locationId: storeA.id });
  manager = await makeUser({ role: 'manager', name: `Manager ${RUN}`, locationId: storeA.id });
  const other = await makeUser({ role: 'counter_staff', name: `Ravi ${RUN}`, locationId: storeB.id });
  const workshop = await makeUser({ role: 'workshop_staff', name: `Workshop ${RUN}`, locationId: storeA.id });
  const driver = await makeUser({ role: 'driver', name: `Driver ${RUN}`, locationId: storeA.id });
  const customer = await makeUser({ role: 'customer', name: `Account ${RUN}` });
  const token = (u) => generateToken({ id: u.id, role: u.role });
  tokens = { nobody: null, customer: token(customer), driver: token(driver), workshop_staff: token(workshop) };
  Counter = as(token(counter));
  Manager = as(token(manager));
  Other = as(token(other));
  Owner = as(token(owner));
  OwnerAtA = as(token(owner), storeA.id);
});

afterEach(() => { jest.restoreAllMocks(); });

afterAll(async () => {
  const q = (sql, replacements) => sequelize.query(sql, { replacements });
  const { users, locations, services, items, categories } = ctx;
  if (locations.length) {
    const bookingIds = (await sequelize.query('SELECT id FROM bookings WHERE location_id IN (:locations)', {
      replacements: { locations }, type: sequelize.QueryTypes.SELECT,
    })).map(r => r.id);
    if (bookingIds.length) {
      await q('DELETE FROM payments WHERE booking_id IN (:bookingIds)', { bookingIds });
      await q('UPDATE invoices SET supersedes_id = NULL WHERE booking_id IN (:bookingIds)', { bookingIds });
      await q('DELETE FROM invoices WHERE booking_id IN (:bookingIds)', { bookingIds });
      await q('DELETE FROM bookings WHERE id IN (:bookingIds)', { bookingIds }); // items, garments, history and drafts cascade
    }
    await q('DELETE FROM pos_drafts WHERE location_id IN (:locations)', { locations });
    await q('DELETE FROM location_item_prices WHERE location_id IN (:locations)', { locations });
    await q('DELETE FROM invoice_settings WHERE location_id IN (:locations)', { locations });
  }
  if (users.length) {
    await q('DELETE FROM notifications WHERE user_id IN (:users)', { users });
    await q('DELETE FROM users WHERE id IN (:users)', { users });
  }
  if (services.length) {
    await q('DELETE FROM service_item_prices WHERE service_id IN (:services)', { services });
    await q('DELETE FROM services WHERE id IN (:services)', { services });
  }
  if (items.length) await q('DELETE FROM items WHERE id IN (:items)', { items });
  if (categories.length) await q('DELETE FROM categories WHERE id IN (:categories)', { categories });
  if (locations.length) await q('DELETE FROM locations WHERE id IN (:locations)', { locations });
  await sequelize.close();
});

// ---------------------------------------------------------------------------------------------------------------
describe('Who may use the counter', () => {
  const ROUTES = [
    ['get', () => '/admin/pos/config'],
    ['get', () => `/admin/pos/customers?search=${RUN}`],
    ['get', () => '/admin/pos/drafts'],
    ['post', () => '/admin/pos/drafts'],
    ['put', (id) => `/admin/pos/drafts/${id}`],
    ['post', (id) => `/admin/pos/drafts/${id}/resume`],
    ['post', (id) => `/admin/pos/drafts/${id}/tags/print`],
    ['del', (id) => `/admin/pos/drafts/${id}`],
  ];
  let draft;
  let before;

  beforeAll(async () => {
    draft = await reserveWith(sampleBill());
    before = (await row(draft.id)).toJSON();
  });

  test.each([['nobody', 401], ['customer', 403], ['driver', 403], ['workshop_staff', 403]])('%s gets %i on every route', async (role, status) => {
    const client = as(tokens[role]);
    for (const [method, url] of ROUTES) {
      const res = await client[method](url(draft.id), method === 'put' || method === 'post' ? { bill: sampleBill(), hold: true, takeOver: true } : undefined);
      expect([method, url(':id'), res.status]).toEqual([method, url(':id'), status]);
    }
    expect((await row(draft.id)).toJSON()).toEqual(before);
    expect(await PosDraft.count({ where: { locationId: storeA.id } })).toBe(1);
  });

  test('counter staff of another store can\'t see, change, resume, print or delete the bill', async () => {
    for (const res of [
      await Other.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill({ garments: [] }) }),
      await Other.post(`/admin/pos/drafts/${draft.id}/resume`, { takeOver: true }),
      await Other.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill() }),
      await Other.del(`/admin/pos/drafts/${draft.id}`),
    ]) expect([res.status, code(res)]).toEqual([404, 'DRAFT_GONE']);
    expect((await Other.get('/admin/pos/drafts')).body.data).toEqual([]);
    expect((await row(draft.id)).toJSON()).toEqual(before);
  });

  test('branch staff stay in their own store whatever store they name', async () => {
    const spoof = as(generateToken({ id: counter.id, role: 'counter_staff' }), storeB.id);
    expect((await spoof.get(`/admin/pos/config?locationId=${storeB.id}`)).body.data.location.id).toBe(storeA.id);
    const made = await reserve(spoof, { locationId: storeB.id });
    expect(made.location).toEqual({ id: storeA.id, name: storeA.name, code: storeA.code });
    expect((await spoof.get(`/admin/pos/drafts?locationId=${storeB.id}`)).body.data.map(d => d.id)).toEqual([draft.id]);
  });

  test('the manager and the owner reach it; the owner on All stores names the store', async () => {
    for (const client of [Manager, OwnerAtA]) expect((await client.get('/admin/pos/drafts')).body.data.map(d => d.id)).toEqual([draft.id]);
    expect((await Owner.get('/admin/pos/drafts')).body.data.map(d => d.id)).toContain(draft.id);
    expect((await Owner.get(`/admin/pos/drafts?locationId=${storeB.id}`)).body.data).toEqual([]);
    expect((await Owner.post('/admin/pos/drafts')).status).toBe(422); // no store named
    expect((await Owner.post('/admin/pos/drafts', { locationId: storeOff.id })).status).toBe(422); // closed
    expect((await Owner.post('/admin/pos/drafts', { locationId: NOWHERE })).status).toBe(422);
    expect((await reserve(Owner, { locationId: storeB.id })).location.id).toBe(storeB.id);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Billing settings (GET /admin/pos/config)', () => {
  test('the store, its tag format and round-off, and the GST setting', async () => {
    const a = (await Counter.get('/admin/pos/config')).body.data;
    expect(a.location).toEqual({ id: storeA.id, name: storeA.name, code: storeA.code });
    expect(a.roundOff).toBe(false);
    expect(a.tag).toEqual({ brand: 'TST', format: '{BRAND}-{BRANCH}-{ORDER}-{SEQ}', labelSize: '50x30' });
    expect(a.gst).toEqual({ enabled: Boolean(gstRow.isEnabled), rate: Number(gstRow.gstRate), type: gstRow.gstType });
    const b = (await Owner.get(`/admin/pos/config?locationId=${storeB.id}`)).body.data;
    expect([b.location.id, b.roundOff, b.tag.brand, b.tag.labelSize]).toEqual([storeB.id, true, 'OTH', '40x25']);
  });

  test('active services in their order, each with its own item prices only', async () => {
    const { services } = (await Counter.get('/admin/pos/config')).body.data;
    const active = await Service.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
    expect(services.map(s => s.id)).toEqual(active.map(s => s.id));
    expect(services.some(s => s.id === serviceOff.id)).toBe(false);
    const own = services.find(s => s.id === express.id);
    expect(own).toEqual({
      id: express.id, name: express.name, code: express.code, icon: express.icon ?? null, isDefault: false,
      prices: { [shirt.id]: { price: 80.5, isAvailable: true }, [gone.id]: { price: 0, isAvailable: false } },
    });
    // The store's own price (45 here) is not repeated: the page has it from the items list
    expect(services.find(s => s.id === laundry.id).prices[shirt.id]).toBeUndefined();
  });

  test('needs a store', async () => {
    expect((await Owner.get('/admin/pos/config')).status).toBe(422);
    expect((await Owner.get('/admin/pos/config?locationId=nonsense')).status).toBe(422);
    expect((await Owner.get(`/admin/pos/config?locationId=${NOWHERE}`)).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Customer lookup (GET /admin/pos/customers)', () => {
  const find = async (client, text) => {
    const res = await client.get(`/admin/pos/customers?search=${encodeURIComponent(text)}`);
    expect(res.status).toBe(200);
    return res.body.data;
  };
  const visit = async (fields) => Booking.create({
    orderNumber: await generateOrderNumber(), orderType: 'offline', locationId: storeA.id, paymentMethod: 'cod', paymentStatus: 'pending', status: 'confirmed', subtotal: 10, total: 10, ...fields,
  });
  const regular = phone();
  const elsewhere = phone();

  beforeAll(async () => {
    await visit({ customerName: `Old Name ${RUN}`, customerPhone: regular, created_at: new Date(Date.now() - 86400000) });
    await visit({ customerName: `Regular ${RUN}`, customerPhone: `+91 ${regular.slice(0, 5)} ${regular.slice(5)}` });
    await visit({ customerName: `Elsewhere ${RUN}`, customerPhone: elsewhere, locationId: storeB.id });
    await visit({ customerName: `100% ${RUN}`, customerPhone: phone() });
  });

  test('one row per phone with the latest name and the number of orders', async () => {
    const [found, ...rest] = await find(Counter, regular);
    expect(rest).toEqual([]);
    expect(found).toEqual({ source: 'walkin', userId: null, name: `Regular ${RUN}`, phone: regular, orders: 2, lastOrderAt: expect.any(String) });
    for (const typed of [`+91 ${regular}`, `${regular.slice(0, 5)}-${regular.slice(5)}`, regular.slice(2, 9), `regular ${RUN}`]) {
      expect((await find(Counter, typed)).map(c => c.phone)).toContain(regular);
    }
  });

  test('walk-ins of the requester\'s store only; the owner on All stores finds every store\'s', async () => {
    expect(await find(Counter, elsewhere)).toEqual([]);
    expect((await find(Other, elsewhere)).map(c => c.name)).toEqual([`Elsewhere ${RUN}`]);
    expect((await find(OwnerAtA, elsewhere))).toEqual([]);
    expect((await find(Owner, elsewhere)).map(c => c.name)).toEqual([`Elsewhere ${RUN}`]);
  });

  test('registered customers are found, staff, partners and the owner never are', async () => {
    const everyone = await find(Counter, RUN);
    expect(everyone.find(c => c.name === `Account ${RUN}`)).toMatchObject({ source: 'app', orders: 0, lastOrderAt: null });
    expect(everyone.map(c => c.name).filter(n => /Priya|Manager|Ravi|Workshop|Driver/.test(n))).toEqual([]);
    for (const user of [counter, manager]) expect(await find(Counter, user.phone)).toEqual([]);
  });

  test('an account wins over a walk-in with the same phone, also when it is found by the walk-in\'s name', async () => {
    const number = phone();
    await visit({ customerName: `Before Signing Up ${RUN}`, customerPhone: number });
    const account = await makeUser({ role: 'customer', name: `Registered ${RUN}`, phone: number });
    const expected = { source: 'app', userId: account.id, name: `Registered ${RUN}`, phone: number };
    for (const text of [number, `Before Signing Up ${RUN}`]) {
      const list = await find(Counter, text);
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject(expected);
    }
    await visit({ customerName: `Registered ${RUN}`, customerPhone: number, userId: account.id });
    expect((await find(Counter, number))[0]).toMatchObject({ ...expected, orders: 1 });
    expect((await find(Other, number))[0]).toMatchObject({ ...expected, orders: 0 }); // found everywhere, counted per store
  });

  test('% and _ are ordinary characters, and fewer than 3 characters find nobody', async () => {
    expect((await find(Counter, `0% ${RUN}`)).map(c => c.name)).toEqual([`100% ${RUN}`]);
    for (const text of ['%%%', '___', '\\\\\\', `1_0% ${RUN}`, `Reg%${RUN}`, 'Re', '', '  a ']) expect(await find(Counter, text)).toEqual([]);
    expect(await find(Counter, `x'; DROP TABLE pos_drafts; --`)).toEqual([]);
  });

  test('at most 8', async () => {
    for (let i = 0; i < 9; i += 1) await visit({ customerName: `Crowd ${RUN}`, customerPhone: phone() });
    expect(await find(Counter, `Crowd ${RUN}`)).toHaveLength(8);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('A bill in progress', () => {
  test('starting a bill reserves the next order number and an empty bill', async () => {
    const draft = await reserve();
    expect(draft).toMatchObject({ status: 'open', garmentCount: 0, total: 0, printedTags: [], printedCount: 0, heldAt: null, updatedBy: { id: counter.id, name: counter.name } });
    expect(draft.bill).toEqual({
      garments: [], customer: { name: '', phone: '', userId: null }, note: '', discount: { type: 'amount', value: 0 },
      payment: { method: 'cod', detail: '', advance: 0 }, ready: { date: null, time: null }, serviceId: null,
    });
    const next = await reserve();
    expect(Number(next.orderNumber)).toBeGreaterThan(Number(draft.orderNumber));
    expect(await Booking.count({ where: { orderNumber: draft.orderNumber } })).toBe(0);
  });

  test('saving keeps the bill exactly, drops unknown keys, and works out the total', async () => {
    const draft = await reserve();
    const bill = sampleBill();
    const sent = { ...bill, garments: bill.garments.map(g => ({ ...g, imageUrl: 'x', tag: 'y' })), customer: { ...bill.customer, isAdmin: true }, status: 'done' };
    pretendGst({ isEnabled: true, gstRate: 18, gstType: 'exclusive' });
    const res = await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sent });
    expect(res.status).toBe(200);
    expect(res.body.data.draft.bill).toEqual(bill);
    // 50 + 60 + (70 − 10) + 50 = 220, less 10% = 198, plus 18% = 233.64
    expect(res.body.data.draft).toMatchObject({ status: 'open', garmentCount: 4, total: 233.64, customerName: `Walk In ${RUN}`, customerPhone: '9000000001' });
  });

  test('a price set by hand stays marked as such, also after hold and resume', async () => {
    const bill = sampleBill({ garments: [piece(1, { price: 95, priceEdited: true }), piece(2), piece(3, { priceEdited: 'yes' })] });
    const draft = await reserveWith(bill);
    await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill, hold: true, holder: draft.holder });
    const back = (await Manager.post(`/admin/pos/drafts/${draft.id}/resume`)).body.data.draft;
    expect(back.bill.garments.map(g => g.priceEdited)).toEqual([true, undefined, undefined]);
  });

  test('hold, list, resume', async () => {
    const draft = await reserveWith(sampleBill());
    const held = await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill(), hold: true });
    expect(held.body.message).toBe(`Bill #${draft.orderNumber} is on hold`);
    expect(held.body.data.draft).toMatchObject({ status: 'held', heldAt: expect.any(String) });

    const listed = (await Manager.get('/admin/pos/drafts')).body.data.find(d => d.id === draft.id);
    expect(listed).toEqual({
      id: draft.id, orderNumber: draft.orderNumber, status: 'held', customerName: `Walk In ${RUN}`, customerPhone: '9000000001', garmentCount: 4,
      total: held.body.data.draft.total, printedCount: 0, heldAt: expect.any(String), updatedAt: expect.any(String),
      updatedBy: { id: counter.id, name: counter.name }, location: { id: storeA.id, name: storeA.name, code: storeA.code },
    });

    // A late quiet save from the first screen doesn't take it off hold
    const late = await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill({ garments: [piece(1)] }) });
    expect(late.body.data.draft).toMatchObject({ status: 'held', garmentCount: 4 }); // nor brings the older bill back

    const resumed = await Manager.post(`/admin/pos/drafts/${draft.id}/resume`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.draft).toMatchObject({ status: 'open', heldAt: null, updatedBy: { id: manager.id } });
    expect(resumed.body.data.draft.bill).toEqual(sampleBill());
  });

  test('empty bills are neither listed nor held, and the list is newest first', async () => {
    const empty = await reserve();
    const res = await Counter.put(`/admin/pos/drafts/${empty.id}`, { bill: sampleBill({ garments: [] }), hold: true });
    expect([res.status, res.body.message]).toEqual([422, 'Add a garment before putting the bill on hold']);
    const older = await reserveWith(sampleBill());
    const newer = await reserveWith(sampleBill());
    const ids = (await Counter.get('/admin/pos/drafts')).body.data.map(d => d.id);
    expect(ids).not.toContain(empty.id);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
  });

  test('a bill open on another screen is only handed over when asked for', async () => {
    const draft = await reserveWith(sampleBill());
    const refused = await Manager.post(`/admin/pos/drafts/${draft.id}/resume`);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toBe(`Bill #${draft.orderNumber} is open on another screen (${counter.name})`);
    expect(refused.body.errors[0]).toMatchObject({ code: 'DRAFT_OPEN', updatedBy: { id: counter.id, name: counter.name } });
    const taken = await Manager.post(`/admin/pos/drafts/${draft.id}/resume`, { takeOver: true });
    expect([taken.status, taken.body.data.draft.updatedBy.id]).toEqual([200, manager.id]);
  });

  test('a bill taken over can\'t be changed, held, printed, deleted or saved by the first screen any more', async () => {
    const draft = await reserveWith(sampleBill());
    const { holder } = draft;
    expect(holder).toMatch(/^[0-9a-f-]{36}$/);
    expect((await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill(), holder })).status).toBe(200);
    const mine = (await Manager.post(`/admin/pos/drafts/${draft.id}/resume`, { takeOver: true })).body.data.draft;
    expect(mine.holder).not.toBe(holder);

    const other = sampleBill({ garments: [piece(1)] });
    const orders = await Booking.count({ where: { locationId: storeA.id } });
    for (const res of [
      await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: other, holder }),
      await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: other, hold: true, holder }),
      await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: other, holder }),
      await discard(draft),
      await Counter.post('/admin/pos/create-order', orderOf(other, { draftId: draft.id, draftHolder: holder })),
    ]) {
      expect([res.status, code(res), res.body.message]).toEqual([409, 'DRAFT_TAKEN', `Bill #${draft.orderNumber} is open on another screen (${manager.name})`]);
    }
    expect(await Booking.count({ where: { locationId: storeA.id } })).toBe(orders);
    expect(await row(draft.id)).toMatchObject({ status: 'open', garmentCount: 4, printedTags: [] });

    // The screen that has it goes on, and its order is saved under the reserved number
    expect((await Manager.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill(), holder: mine.holder })).status).toBe(200);
    const saved = await Manager.post('/admin/pos/create-order', orderOf(sampleBill(), { draftId: draft.id, draftHolder: mine.holder }));
    expect([saved.status, saved.body.data.booking.orderNumber]).toEqual([201, draft.orderNumber]);
  });

  test('a held bill can be deleted from the list; one open on a screen only by that screen', async () => {
    const draft = await reserveWith(sampleBill());
    const refused = await Manager.del(`/admin/pos/drafts/${draft.id}`);
    expect([refused.status, code(refused)]).toEqual([409, 'DRAFT_OPEN']);
    await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill(), hold: true, holder: draft.holder });
    expect((await Manager.del(`/admin/pos/drafts/${draft.id}`)).status).toBe(200);
    expect(await row(draft.id)).toBeNull();
  });

  test('the list never says who holds a bill in a way another screen could use', async () => {
    const draft = await reserveWith(sampleBill());
    const listed = await Counter.get('/admin/pos/drafts');
    expect(JSON.stringify(listed.body)).not.toContain(draft.holder);
  });

  test('two counters resuming at once: only one gets the bill', async () => {
    const draft = await reserveWith(sampleBill());
    await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill(), hold: true });
    const answers = await Promise.all([Counter, Manager, OwnerAtA].map(c => c.post(`/admin/pos/drafts/${draft.id}/resume`)));
    expect(answers.map(r => r.status).sort()).toEqual([200, 409, 409]);
    expect(answers.filter(r => r.status === 409).map(code)).toEqual(['DRAFT_OPEN', 'DRAFT_OPEN']);
  });

  test('a deleted bill is gone for every action', async () => {
    const draft = await reserveWith(sampleBill());
    expect((await discard(draft)).body.data).toEqual({ id: draft.id, orderNumber: draft.orderNumber });
    for (const id of [draft.id, 'nonsense']) {
      for (const res of [
        await Counter.put(`/admin/pos/drafts/${id}`, { bill: sampleBill() }), await Counter.post(`/admin/pos/drafts/${id}/resume`),
        await Counter.post(`/admin/pos/drafts/${id}/tags/print`, { bill: sampleBill() }), await Counter.del(`/admin/pos/drafts/${id}`),
      ]) expect([res.status, code(res)]).toEqual([404, 'DRAFT_GONE']);
    }
  });

  test('a new bill clears this store\'s leftovers: old empty ones and long-saved ones, nothing with garments', async () => {
    const emptyOld = await reserve();
    const emptyFresh = await reserve();
    const withGarments = await reserveWith(sampleBill());
    const saved = await reserve();
    const order = await Counter.post('/admin/pos/create-order', orderOf(sampleBill(), { draftId: saved.id }));
    expect(order.status).toBe(201);
    const savedLately = await reserve();
    expect((await Counter.post('/admin/pos/create-order', orderOf(sampleBill(), { draftId: savedLately.id }))).status).toBe(201);
    const elsewhere = await reserve(Other);
    const age = (ids, days) => sequelize.query(`UPDATE pos_drafts SET updated_at = NOW() - INTERVAL '${days} days' WHERE id IN (:ids)`, { replacements: { ids } });
    await age([emptyOld.id, elsewhere.id], 2);
    await age([withGarments.id, saved.id], 40);
    await age([savedLately.id], 20);

    await reserve();
    const left = async (d) => Boolean(await row(d.id));
    expect(await left(emptyOld)).toBe(false);
    expect(await left(saved)).toBe(false);
    for (const kept of [emptyFresh, withGarments, savedLately, elsewhere]) expect(await left(kept)).toBe(true);
    expect(await Booking.count({ where: { id: order.body.data.booking.id } })).toBe(1); // the order itself stays
  });

  test('deleting an order, a user or a store still works with drafts around', async () => {
    const draft = await reserveWith(sampleBill());
    const { booking } = (await Counter.post('/admin/pos/create-order', orderOf(sampleBill(), { draftId: draft.id }))).body.data;
    for (const t of ['payments', 'invoices']) await sequelize.query(`DELETE FROM ${t} WHERE booking_id = :id`, { replacements: { id: booking.id } });
    await Booking.destroy({ where: { id: booking.id } });
    expect(await row(draft.id)).toBeNull();

    const leaver = await makeUser({ role: 'counter_staff', name: `Leaver ${RUN}`, locationId: storeA.id });
    const theirs = await reserve(as(generateToken({ id: leaver.id, role: 'counter_staff' })));
    await User.destroy({ where: { id: leaver.id } });
    expect(await row(theirs.id)).toMatchObject({ createdBy: null, updatedBy: null });

    const closing = await Location.create({ name: `Counter C ${RUN}`, code: `C${RUN}`, invoicePrefix: `C${RUN}`, isActive: true });
    ctx.locations.push(closing.id);
    const there = await reserve(Owner, { locationId: closing.id });
    // On the Locations page a store with bills waiting can't be deleted; an empty bill is no reason to keep it
    await Owner.put(`/admin/pos/drafts/${there.id}`, { bill: sampleBill() });
    const refused = await Owner.del(`/admin/locations/${closing.id}`);
    expect([refused.status, refused.body.message]).toEqual([409, 'This location has 1 bill on hold at the counter. Save or delete it first.']);
    await Location.destroy({ where: { id: closing.id } });
    expect(await row(there.id)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('What a bill may hold', () => {
  let draft;
  beforeAll(async () => { draft = await reserveWith(sampleBill()); });

  const one = (over) => () => sampleBill({ garments: [piece(1, over)] });
  test.each([
    ['no bill', () => undefined, /Send the bill/],
    ['a list instead of a bill', () => [], /Send the bill/],
    ['garments that are no list', () => sampleBill({ garments: {} }), /must be a list/],
    ['201 garments', () => sampleBill({ garments: Array.from({ length: 201 }, (_, i) => piece(i + 1)) }), /at most 200 garments/],
    ['an empty garment', () => sampleBill({ garments: [null] }), /Garment 1 is not valid/],
    ['a tag number twice', () => sampleBill({ garments: [piece(2), piece(2)] }), /tag number 2 is used twice/],
    ['tag number 0', one({ seq: 0 }), /from 1 to 999/],
    ['tag number 1000', one({ seq: 1000 }), /from 1 to 999/],
    ['a tag number as text', one({ seq: '1' }), /from 1 to 999/],
    ['a blank name', one({ name: '  ' }), /Enter the name of garment 1/],
    ['a name of 121 characters', one({ name: 'x'.repeat(121) }), /at most 120 characters/],
    ['a name that is no text', one({ name: {} }), /must be text/],
    ['a negative price', one({ price: -1 }), /price must be from 0 to 100000/],
    ['a price over the limit', one({ price: 100000.01 }), /price must be from 0 to 100000/],
    ['a blank price', one({ price: '' }), /price must be from 0 to 100000/],
    ['a discount over the price', one({ discount: 50.01 }), /discount can't be more than the price/],
    ['an item id that is none', one({ itemId: 'x' }), /item is not valid/],
    ['a service id that is none', one({ serviceId: 5 }), /choose an active service/],
    ['a colour of 61 characters', one({ color: 'x'.repeat(61) }), /at most 60 characters/],
    ['a size of 31 characters', one({ size: 'x'.repeat(31) }), /at most 30 characters/],
    ['a note of 256 characters on a garment', one({ remarks: 'x'.repeat(256) }), /at most 255 characters/],
    ['a phone of 11 digits', () => sampleBill({ customer: { name: 'A', phone: '98765432101' } }), /at most 10 digits/],
    ['letters in the phone', () => sampleBill({ customer: { phone: '98765abcde' } }), /at most 10 digits/],
    ['a customer that is text', () => sampleBill({ customer: 'Ananya' }), /customer is not valid/],
    ['a note of 501 characters', () => sampleBill({ note: 'x'.repeat(501) }), /at most 500 characters/],
    ['a discount of 101%', () => sampleBill({ discount: { type: 'percent', value: 101 } }), /from 0 to 100%/],
    ['an unknown discount type', () => sampleBill({ discount: { type: 'gift', value: 1 } }), /amount or a percentage/],
    ['an unknown payment method', () => sampleBill({ payment: { method: 'gold' } }), /cash, UPI, card or pay later/],
    ['an advance that is no amount', () => sampleBill({ payment: { method: 'wallet', advance: 'ten' } }), /advance must be an amount/],
    ['a day that does not exist', () => sampleBill({ ready: { date: '2026-02-30' } }), /due date as YYYY-MM-DD/],
    ['a time that does not exist', () => sampleBill({ ready: { date: TOMORROW, time: '24:00' } }), /due time as HH:MM/],
  ])('%s is refused with a plain message', async (_, bill, message) => {
    const res = await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: bill() });
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(message);
  });

  test('a refused bill changes nothing', async () => {
    expect((await row(draft.id)).bill).toEqual(sampleBill());
  });

  test('amounts are kept to the paisa, and text that JSON can\'t hold is cleaned', async () => {
    const res = await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill({ garments: [piece(999, { price: '40.505', remarks: 'half \ud83d emoji \u0000 and a whole one 🧥' })] }) });
    expect(res.status).toBe(200);
    expect(res.body.data.draft.bill.garments[0]).toMatchObject({ seq: 999, price: 40.51, remarks: 'half emoji and a whole one 🧥' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Tags before payment', () => {
  test('printing saves the bill and notes what was printed; again is a reprint', async () => {
    const draft = await reserve();
    const bill = sampleBill();
    const some = await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill, sequences: [2, 3, 3], size: '50x25' });
    expect(some.status).toBe(200);
    expect(some.body.data).toMatchObject({ count: 2, reprints: 0, draft: { status: 'open', garmentCount: 4, printedTags: [2, 3], printedCount: 2 } });
    expect(some.body.data.url).toMatch(/\/api\/v1\/print\/tags\/[^/]+\?size=50x25&print=1$/);
    const page = await open(some.body.data.url);
    expect([page.status, labels(page.text).length]).toEqual([200, 2]);
    expect(page.headers['cache-control']).toBe('no-store');

    const all = await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill });
    expect(all.body.data).toMatchObject({ count: 4, reprints: 2, draft: { printedTags: [1, 2, 3, 4], printedCount: 4 } });

    // A printed number stays noted when its garment is taken off, so the page never gives it away again
    const fewer = await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: { ...bill, garments: bill.garments.slice(0, 3) } });
    expect(fewer.body.data.draft).toMatchObject({ printedTags: [1, 2, 3, 4], printedCount: 3 });
  });

  test('nothing to print, a tag not on the bill, a bad list: 422 and nothing noted', async () => {
    const draft = await reserve();
    const print = (body) => Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, body);
    expect((await print({ bill: sampleBill({ garments: [] }) })).body.message).toBe('There are no garments to print');
    expect((await print({ bill: sampleBill(), sequences: [9] })).body.message).toBe('One of these tags is not on the bill');
    expect((await print({ bill: sampleBill(), sequences: 'all' })).status).toBe(422);
    expect(await row(draft.id)).toMatchObject({ printedTags: [], garmentCount: 0 });
  });

  test('a tag printed before payment is identical to the one printed after', async () => {
    const draft = await reserve();
    const bill = sampleBill();
    const before = await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill });
    const beforePage = await open(before.body.data.url);
    const tags = labels(beforePage.text);
    expect(tags).toHaveLength(4);
    bill.garments.forEach((g, i) => {
      expect(tags[i]).toContain(tagNumber(draft, g.seq));
      expect(tags[i]).toContain(`${g.seq}/4`); // n/N
      expect(tags[i]).toMatch(new RegExp(`Due \\d\\d/\\d\\d/\\d{4} 6 PM`));
    });
    // Numbered within the order by name: shirts 01, 02, 03 around the pants
    expect(tags.map(t => /class="name"[^>]*>([^<]+?)\s*</.exec(t)[1])).toEqual([1, 2].map(n => `${shirt.name.toUpperCase()} - 0${n}`)
      .concat(`${pants.name.toUpperCase()} - 01`, `${shirt.name.toUpperCase()} - 03`));
    expect(tags[1]).toContain('Stain &lt;b&gt;on&lt;/b&gt; collar');
    expect(tags[2]).toContain(express.name.toUpperCase());

    const order = await Counter.post('/admin/pos/create-order', orderOf(bill, { draftId: draft.id }));
    expect(order.status).toBe(201);
    const after = await Counter.post(`/admin/bookings/${order.body.data.booking.id}/tags/print`);
    expect(after.body.data.reprints).toBe(4); // counted as printed at the counter
    expect(labels((await open(after.body.data.url)).text)).toEqual(tags);
    // The page opened before payment keeps working, and shows the order's garments now
    expect(labels((await open(before.body.data.url)).text)).toEqual(tags);

    // Scanning that tag finds the order, with its due time
    const scan = await Counter.get(`/admin/garments/by-tag/${tagNumber(draft, 3)}`);
    expect(scan.body.data.garment).toMatchObject({ name: pants.name, sequence: 3, serviceName: express.name });
    expect(scan.body.data.booking).toMatchObject({ id: order.body.data.booking.id, orderNumber: draft.orderNumber, estimatedDeliveryDate: TOMORROW, dueTime: '18:00' });
  });

  test('a garment without a service is tagged with the default one, as the order will have it', async () => {
    const draft = await reserve();
    const bill = sampleBill({ garments: [piece(1, { serviceId: null })] });
    const url = (await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill })).body.data.url;
    // Escaped, as in the page: the name can hold an & ("Wash & Iron")
    expect(labels((await open(url)).text)[0]).toContain(laundry.name.toUpperCase().replace(/&/g, '&amp;'));
  });

  test('a tag printed before the store\'s code or tag format changed stays the garment\'s tag', async () => {
    const draft = await reserve();
    const bill = sampleBill();
    const url = (await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill, sequences: [1, 2] })).body.data.url;
    const tags = labels((await open(url)).text);
    const { code: oldCode } = storeA;
    const { tag } = await getEffectiveSettings(storeA.id);
    try {
      await saveSettings(storeA.id, { tag: { ...tag, brand: 'NEW' } });
      await Location.update({ code: `Q${RUN}` }, { where: { id: storeA.id } });
      const numbers = (html) => labels(html).map(t => /(?:TST|NEW)-[A-Z0-9]+-\d+-\d{3}/.exec(t)[0]);
      const [one, two] = [1, 2].map(n => `TST-${oldCode}-${draft.orderNumber}-00${n}`);
      expect(tags[0]).toContain(one);
      expect(numbers((await open(url)).text)).toEqual([one, two]); // the open link still shows them
      const rest = [3, 4].map(n => `NEW-Q${RUN}-${draft.orderNumber}-00${n}`);
      const order = await Counter.post('/admin/pos/create-order', orderOf(bill, { draftId: draft.id }));
      expect(order.body.data.garments.map(g => g.tagNumber)).toEqual([one, two, ...rest]);
      expect((await Counter.get(`/admin/garments/by-tag/${one}`)).status).toBe(200);
    } finally {
      await saveSettings(storeA.id, { tag });
      await Location.update({ code: oldCode }, { where: { id: storeA.id } });
    }
  });

  test('piece 2 of 2, also when the number between them belonged to a garment taken off', async () => {
    const draft = await reserve();
    await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill({ garments: [piece(1), piece(2), piece(3)] }) });
    const url = (await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill({ garments: [piece(1), piece(3)] }) })).body.data.url;
    const tags = labels((await open(url)).text);
    expect(tags.map(t => / (\d+\/\d+)/.exec(t.replace(/\d\d\/\d\d\/\d{4}/g, ''))?.[1] || /\b(\d\/\d)\b/.exec(t.replace(/\d\d\/\d\d\/\d{4}/g, ''))[1])).toEqual(['1/2', '2/2']);
    expect(tags[1]).toContain(tagNumber(draft, 3));
  });

  test('expired, foreign and made-up links open nothing; neither does a deleted bill', async () => {
    const draft = await reserve();
    const url = (await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill() })).body.data.url;
    const tagPage = (token) => request(app).get(`${API}/print/tags/${token}`);
    const token = new URL(url).pathname.split('/').pop();
    expect((await tagPage(token)).status).toBe(200);
    expect((await tagPage(signPrintLink({ t: 'dtags', d: draft.id, s: [1] }, -5))).status).toBe(410); // expired
    expect((await tagPage(signPrintLink({ t: 'inv', id: draft.id }))).status).toBe(410); // a link to something else
    expect((await tagPage(generateToken({ id: counter.id, role: 'counter_staff' }))).status).toBe(410); // a sign-in
    expect((await tagPage(`${token.slice(0, -4)}AAAA`)).status).toBe(410);
    expect((await request(app).get(`${API}/print/invoice/${token}`)).status).toBe(410); // a tag link opens no invoice
    expect((await tagPage(signPrintLink({ t: 'dtags', d: draft.id, s: [77] }))).status).toBe(404);
    await discard(draft);
    const deleted = await tagPage(token);
    expect([deleted.status, deleted.text.includes('This bill was deleted')]).toEqual([404, true]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Saving the order, one entry per garment', () => {
  const save = (body, client = Counter) => client.post('/admin/pos/create-order', body);

  test('uses the reserved number, keeps the garments\' order and numbers, and closes the draft', async () => {
    const draft = await reserve();
    const bill = sampleBill();
    await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill, sequences: [2, 3] });
    pretendGst({ isEnabled: true, gstRate: 18, gstType: 'exclusive' });
    const res = await save(orderOf(bill, { draftId: draft.id, discount: 22, paymentMethod: 'upi', paymentMethodDetail: 'UPI - PhonePe 4821' }));
    expect(res.status).toBe(201);
    const { booking, garments, payment, invoiceId } = res.body.data;
    expect(booking).toMatchObject({
      orderNumber: draft.orderNumber, orderType: 'offline', orderSource: 'pos', locationId: storeA.id, status: 'in_process', pricingStatus: 'finalized',
      customerName: `Walk In ${RUN}`, customerPhone: '9000000001', customerNote: bill.note, estimatedDeliveryDate: TOMORROW, dueTime: '18:00', paymentMethod: 'upi', barcodePrinted: false,
    });
    expect([booking.subtotal, booking.discount, booking.gstAmount, booking.total].map(Number)).toEqual([220, 22, 35.64, 233.64]);
    expect(payment).toMatchObject({ amountPaid: 233.64, balanceDue: 0 });
    expect(garments.map(g => [g.sequence, g.name, Number(g.price), g.tagNumber])).toEqual(bill.garments.map(g => [g.seq, g.name, g.price, tagNumber(draft, g.seq)]));

    const rows = await BookingGarment.findAll({ where: { bookingId: booking.id }, order: [['sequence', 'ASC']] });
    expect(rows.map(g => g.serviceId)).toEqual([laundry.id, laundry.id, express.id, laundry.id]);
    expect(rows[2]).toMatchObject({ color: 'Blue', size: 'L', discount: '10.00', lineTotal: '60.00' });
    expect(rows[1].remarks).toBe('Stain <b>on</b> collar');
    // What the catalogue would have asked, so a changed price shows: the store's 45 for the shirts; pants have no express price, so the store's 70
    expect(rows.map(g => Number(g.defaultPrice))).toEqual([45, 45, 70, 45]);
    // Only the tags printed at the counter count as printed
    expect(rows.map(g => [g.tagPrintCount, Boolean(g.tagPrintedAt)])).toEqual([[0, false], [1, true], [1, true], [0, false]]);
    expect(await GarmentEvent.findAll({ where: { bookingId: booking.id, type: 'tag_printed' }, attributes: ['tagNumber', 'actorId'], order: [['tagNumber', 'ASC']], raw: true }))
      .toEqual([2, 3].map(n => ({ tagNumber: tagNumber(draft, n), actorId: counter.id })));

    expect(await Invoice.findByPk(invoiceId)).toMatchObject({ bookingId: booking.id, total: '233.64', status: 'issued' });
    expect(await Payment.findAll({ where: { bookingId: booking.id }, attributes: ['amount', 'method', 'reference'], raw: true }))
      .toEqual([{ amount: '233.64', method: 'upi', reference: 'UPI - PhonePe 4821' }]);

    // The draft keeps neither the bill nor the customer once the order has them
    expect(await row(draft.id)).toMatchObject({ status: 'done', bookingId: booking.id, bill: {}, customerName: null, customerPhone: null, heldAt: null });
    expect((await Counter.get('/admin/pos/drafts')).body.data.some(d => d.id === draft.id)).toBe(false);
  });

  test('alike garments make one line with a quantity; anything priced or described differently its own', async () => {
    const list = [
      piece(1), piece(2, { color: 'Blue' }), piece(3, { remarks: 'Button missing' }), piece(4, { price: 60 }), piece(5, { color: 'Blue' }),
      piece(6, { serviceId: express.id }), piece(7, { size: 'L' }), piece(8, { price: 60, discount: 10 }), piece(9, { remarks: 'Torn' }), piece(10, { itemId: null, name: 'Own thing', price: 33.33 }), piece(11, { itemId: null, name: 'Own thing', price: 33.33 }),
    ];
    const res = await save(orderOf(sampleBill({ garments: list })));
    expect(res.status).toBe(201);
    const { booking } = res.body.data;
    const items = await BookingItem.findAll({ where: { bookingId: booking.id } });
    const garments = await BookingGarment.findAll({ where: { bookingId: booking.id }, order: [['sequence', 'ASC']] });
    expect(garments.map(g => g.sequence)).toEqual(list.map(g => g.seq));
    // Which garments share a line, in bill order
    const groups = new Map();
    for (const g of garments) groups.set(g.bookingItemId, [...(groups.get(g.bookingItemId) || []), g.sequence]);
    expect([...groups.values()]).toEqual([[1, 3, 9], [2, 5], [4], [6], [7], [8], [10, 11]]);
    for (const item of items) {
      const own = garments.filter(g => g.bookingItemId === item.id);
      expect(item.quantity).toBe(own.length);
      expect(toPaise(item.price) * item.quantity).toBe(toPaise(item.lineTotal));
      expect(toPaise(item.lineTotal)).toBe(own.reduce((s, g) => s + toPaise(g.lineTotal), 0));
    }
    const line = (seq) => items.find(i => i.id === garments[seq - 1].bookingItemId);
    expect(line(1)).toMatchObject({ itemNote: 'Button missing; Torn', garmentColor: null });
    expect(line(2)).toMatchObject({ garmentColor: 'Blue' });
    expect(line(8)).toMatchObject({ price: '50.00' });
    expect(line(10)).toMatchObject({ itemId: null, name: 'Own thing', lineTotal: '66.66' });
    expect(Number(booking.subtotal)).toBe(items.reduce((s, i) => s + toPaise(i.lineTotal), 0) / 100);
    // The catalogue's price next to each: the express price, and none for something that isn't in the catalogue
    expect(garments[5].defaultPrice).toBe('80.50');
    expect(garments[9].defaultPrice).toBeNull();
  });

  test('without sequences or a draft: 1, 2, 3… under the next order number; a later garment follows the highest', async () => {
    const plain = await save(orderOf(sampleBill({ garments: [piece(undefined), piece(undefined), piece(undefined)] })));
    expect(plain.body.data.garments.map(g => g.sequence)).toEqual([1, 2, 3]);
    const gaps = await save(orderOf(sampleBill({ garments: [piece(7), piece(undefined), piece(3)] })));
    expect(gaps.body.data.garments.map(g => g.sequence)).toEqual([3, 7, 8]);
    expect(Number(gaps.body.data.booking.orderNumber)).toBeGreaterThan(Number(plain.body.data.booking.orderNumber));
    const id = gaps.body.data.booking.id;
    await Counter.post(`/admin/bookings/${id}/reopen-pricing`, { reason: 'One more shirt' });
    const more = await Counter.post(`/admin/bookings/${id}/garments`, { itemId: shirt.id });
    expect(more.body.data.garments.map(g => g.sequence)).toEqual([3, 7, 8, 9]);
  });

  test('a number printed for a garment taken off the bill is never used on the order either', async () => {
    const draft = await reserve();
    await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill({ garments: [piece(1), piece(2), piece(3)] }) });
    const res = await save(orderOf(sampleBill({ garments: [piece(1), piece(2)] }), { draftId: draft.id }));
    const { id } = res.body.data.booking;
    expect((await row(draft.id)).printedTags).toEqual([3]);
    // It is kept for as long as the order is, unlike the other saved drafts
    await sequelize.query("UPDATE pos_drafts SET updated_at = NOW() - INTERVAL '90 days' WHERE id = :id", { replacements: { id: draft.id } });
    await reserve();
    await Counter.post(`/admin/bookings/${id}/reopen-pricing`, { reason: 'One more shirt' });
    const more = await Counter.post(`/admin/bookings/${id}/garments`, { itemId: shirt.id });
    expect(more.body.data.garments.map(g => g.sequence)).toEqual([1, 2, 4]);
  });

  test('renaming a service leaves issued invoices alone; another service on a garment does not', async () => {
    const res = await save(orderOf(sampleBill({ garments: [piece(1, { serviceId: express.id, price: 80 })] })));
    const { booking: { id }, invoiceId } = res.body.data;
    const repriced = async () => {
      expect((await Counter.post(`/admin/bookings/${id}/reopen-pricing`, { reason: 'Checked again' })).status).toBe(200);
      const done = await Counter.post(`/admin/bookings/${id}/finalize-pricing`, {});
      expect(done.status).toBe(200);
      return (await Invoice.findAll({ where: { bookingId: id, status: 'issued' } })).map(i => i.id);
    };
    const { name } = express;
    try {
      await express.update({ name: `Renamed ${RUN}` });
      expect(await repriced()).toEqual([invoiceId]);
      expect((await Invoice.findByPk(invoiceId)).lines[0].service).toBe(name); // as it was when issued
    } finally { await express.update({ name }); }
    // Issued before the lines kept the service's id: compared by name
    const old = await Invoice.findByPk(invoiceId);
    await old.update({ lines: old.lines.map(({ serviceId, ...line }) => line) });
    expect(await repriced()).toEqual([invoiceId]);
    // The same price with another service is another line
    await BookingGarment.update({ serviceId: null }, { where: { bookingId: id } });
    const [next] = await repriced();
    expect(next).not.toBe(invoiceId);
    expect((await Invoice.findByPk(invoiceId)).status).toBe('cancelled');
  });

  test('a due date that has passed is refused; today is not', async () => {
    const draft = await reserveWith(sampleBill());
    const late = await save(orderOf(sampleBill(), { draftId: draft.id, expectedDeliveryDate: indiaDay(-1) }));
    expect([late.status, late.body.message]).toEqual([422, 'The due date can\'t be before the day the order is placed']);
    expect((await save(orderOf(sampleBill(), { draftId: draft.id, expectedDeliveryDate: indiaDay(0) }))).status).toBe(201);
  });

  test('all tags printed before payment: the order counts as tagged', async () => {
    const draft = await reserve();
    await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill() });
    expect((await save(orderOf(sampleBill(), { draftId: draft.id }))).body.data.booking.barcodePrinted).toBe(true);
  });

  test('pay later with an advance', async () => {
    const res = await save(orderOf(sampleBill(), { paymentMethod: 'wallet', paymentMethodDetail: 'Pay Later', paymentStatus: 'pending', amountReceived: 50 }));
    expect(res.status).toBe(201);
    const { booking, payment } = res.body.data;
    expect([toPaise(payment.amountPaid), toPaise(payment.balanceDue)]).toEqual([5000, toPaise(booking.total) - 5000]);
    expect(booking.paymentStatus).not.toBe('paid');
  });

  test('an item deleted while the bill was on hold is billed by the name and price on the bill', async () => {
    await Item.destroy({ where: { id: gone.id } });
    const res = await save(orderOf(sampleBill({ garments: [piece(1, { itemId: gone.id, name: gone.name, price: 90 })] })));
    expect(res.status).toBe(201);
    expect(await BookingGarment.findOne({ where: { bookingId: res.body.data.booking.id } })).toMatchObject({ itemId: null, name: gone.name, price: '90.00', defaultPrice: null });
  });

  test.each([
    ['no garments', (b) => ({ ...b, garments: [] }), /Add 1 to 200 garments/],
    ['201 garments', (b) => ({ ...b, garments: Array.from({ length: 201 }, () => ({ name: 'Shirt', price: 1 })) }), /Add 1 to 200 garments/],
    ['garments that are no list, and no items', (b) => ({ ...b, garments: 'shirt' }), /At least one item/],
    ['a tag number twice', (b) => ({ ...b, garments: [b.garments[0], b.garments[0]] }), /used twice/],
    ['a switched-off service', (b) => ({ ...b, garments: [{ ...b.garments[0], serviceId: serviceOff.id }] }), /choose an active service/],
    ['a service that does not exist', (b) => ({ ...b, garments: [{ ...b.garments[0], serviceId: NOWHERE }] }), /choose an active service/],
    ['a discount over the price', (b) => ({ ...b, garments: [{ ...b.garments[0], discount: 51 }] }), /discount can't be more/],
    ['a due time without a date', (b) => ({ ...b, expectedDeliveryDate: null }), /Set a due date for the due time/],
    ['a due time that does not exist', (b) => ({ ...b, dueTime: '6 PM' }), /due time as HH:MM/],
    ['a due date that does not exist', (b) => ({ ...b, expectedDeliveryDate: '2026-02-30' }), /due date as YYYY-MM-DD/],
    ['no customer', (b) => ({ ...b, customerPhone: '' }), /name and phone are required/],
  ])('%s: 422, nothing saved and the draft as it was', async (_, change, message) => {
    const draft = await reserveWith(sampleBill());
    const before = (await row(draft.id)).toJSON();
    const res = await save(change(orderOf(sampleBill(), { draftId: draft.id })));
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(message);
    expect((await row(draft.id)).toJSON()).toEqual(before);
    expect(await Booking.count({ where: { orderNumber: draft.orderNumber } })).toBe(0);
  });

  test('a save that fails at the last step leaves everything as it was, and can be tried again', async () => {
    const draft = await reserve();
    await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill() });
    const before = (await row(draft.id)).toJSON();
    const invoices = (await Location.findByPk(storeA.id)).toJSON();
    const body = orderOf(sampleBill(), { draftId: draft.id, idempotencyKey: `fails-${RUN}-1` });
    // The payment is the last thing written: by then the order, its garments and the closed draft are in the transaction
    jest.spyOn(Payment, 'create').mockRejectedValueOnce(new Error('Test: the payment could not be written'));
    expect((await save(body)).status).toBe(500);
    expect((await row(draft.id)).toJSON()).toEqual(before);
    expect(await Booking.count({ where: { orderNumber: draft.orderNumber } })).toBe(0);
    expect((await Location.findByPk(storeA.id)).toJSON()).toEqual(invoices); // no invoice number used up
    const again = await save(body);
    expect([again.status, again.body.data.booking.orderNumber]).toEqual([201, draft.orderNumber]);
  });

  test('the same submit again, or three at once, is one order', async () => {
    const draft = await reserveWith(sampleBill());
    const body = orderOf(sampleBill(), { draftId: draft.id, idempotencyKey: `same-${RUN}-1` });
    const answers = await Promise.all([save(body), save(body), save(body)]);
    expect(answers.map(r => r.status).sort()).toEqual([200, 200, 201]);
    const again = await save(body);
    expect([again.status, again.body.message]).toEqual([200, 'Order already created']);
    expect(new Set([...answers, again].map(r => r.body.data.booking.id)).size).toBe(1);
    expect(await Booking.count({ where: { locationId: storeA.id, orderNumber: draft.orderNumber } })).toBe(1);
    expect(await Payment.count({ where: { bookingId: again.body.data.booking.id } })).toBe(1);
  });

  test('a submit that finds its first order deletes the bill it was sent with, as its number is not needed', async () => {
    const body = orderOf(sampleBill(), { idempotencyKey: `spare-${RUN}-1` });
    const first = await save(body); // no number could be reserved, and the answer got lost
    const draft = await reserveWith(sampleBill());
    const again = await save({ ...body, draftId: draft.id, draftHolder: draft.holder });
    expect([again.status, again.body.data.booking.id]).toEqual([200, first.body.data.booking.id]);
    expect(await row(draft.id)).toBeNull();
    // But never a bill another screen has taken over since
    const taken = await reserveWith(sampleBill());
    await Manager.post(`/admin/pos/drafts/${taken.id}/resume`, { takeOver: true });
    expect((await save({ ...body, draftId: taken.id, draftHolder: taken.holder })).status).toBe(200);
    expect(await row(taken.id)).not.toBeNull();
  });

  test('a bill changed after a try without an answer is not billed twice', async () => {
    const key = `unsure-${RUN}-1`;
    const first = await save(orderOf(sampleBill(), { idempotencyKey: key })); // saved, but say the answer got lost
    const { id, orderNumber } = first.body.data.booking;
    const orders = () => Booking.count({ where: { locationId: storeA.id } });
    const before = await orders();
    const changed = orderOf(sampleBill({ garments: [piece(1)] }), { idempotencyKey: `unsure-${RUN}-2` });
    const again = await save({ ...changed, earlierKeys: [`never-${RUN}-x`, key] });
    expect([again.status, code(again), again.body.errors[0].orderId, again.body.errors[0].orderNumber]).toEqual([409, 'DRAFT_DONE', id, orderNumber]);
    expect(await orders()).toBe(before);
    // A number reserved since the first try goes with it: it must not wait in the list to be billed again
    const spare = await reserve();
    await Counter.put(`/admin/pos/drafts/${spare.id}`, { bill: sampleBill(), holder: spare.holder });
    const third = await save({ ...changed, draftId: spare.id, draftHolder: spare.holder, earlierKeys: [key] });
    expect([third.status, code(third), third.body.errors[0].orderId]).toEqual([409, 'DRAFT_DONE', id]);
    expect((await Counter.get('/admin/pos/drafts')).body.data.some(d => d.id === spare.id)).toBe(false);
    expect(await orders()).toBe(before);
    // Nothing saved under the earlier keys (or nonsense in their place): an order like any other
    expect((await save({ ...changed, earlierKeys: [`never-${RUN}-x`, { $ne: 1 }, 7] })).status).toBe(201);
  });

  test('the same item with two services: the order says which line is which', async () => {
    const res = await save(orderOf(sampleBill({ garments: [piece(1), piece(2, { serviceId: express.id, price: 80 })] })));
    const { id, orderNumber } = res.body.data.booking;
    const names = (items) => items.map(i => [Number(i.price), i.serviceName]).sort((a, b) => a[0] - b[0]);
    const one = await Counter.get(`/bookings/${id}`);
    expect(names(one.body.data.items)).toEqual([[50, null], [80, express.name]]);
    const list = await Counter.get(`/bookings?search=${orderNumber}`);
    expect(names(list.body.data.bookings.find(b => b.id === id).items)).toEqual([[50, null], [80, express.name]]);
  });

  test('two screens saving the same bill at once: one order, the other is told which', async () => {
    const draft = await reserveWith(sampleBill());
    const answers = await Promise.all([
      save(orderOf(sampleBill(), { draftId: draft.id, idempotencyKey: `screen-${RUN}-1` })),
      save(orderOf(sampleBill(), { draftId: draft.id, idempotencyKey: `screen-${RUN}-2` }), Manager),
    ]);
    expect(answers.map(r => r.status).sort()).toEqual([201, 409]);
    const order = answers.find(r => r.status === 201).body.data.booking;
    const told = answers.find(r => r.status === 409);
    expect(told.body.message).toBe(`This bill is already saved as order #${draft.orderNumber}`);
    expect(told.body.errors).toEqual([{ code: 'DRAFT_DONE', message: told.body.message, orderId: order.id, orderNumber: draft.orderNumber }]);

    // And nothing more can be done with the draft
    for (const res of [
      await Counter.put(`/admin/pos/drafts/${draft.id}`, { bill: sampleBill(), hold: true }), await Counter.post(`/admin/pos/drafts/${draft.id}/resume`, { takeOver: true }),
      await Counter.post(`/admin/pos/drafts/${draft.id}/tags/print`, { bill: sampleBill() }), await Counter.del(`/admin/pos/drafts/${draft.id}`),
    ]) expect([res.status, code(res), res.body.errors[0].orderId]).toEqual([409, 'DRAFT_DONE', order.id]);
  });

  test('different bills saved at once each keep their own number', async () => {
    const drafts = await Promise.all([1, 2, 3, 4].map(() => reserveWith(sampleBill())));
    const answers = await Promise.all(drafts.map(d => save(orderOf(sampleBill(), { draftId: d.id }))));
    expect(answers.map(r => [r.status, r.body.data.booking.orderNumber])).toEqual(drafts.map(d => [201, d.orderNumber]));
    expect(new Set(answers.map(r => r.body.data.invoiceNumber)).size).toBe(4);
  });

  test('a draft that is deleted, of another store or no draft at all: DRAFT_GONE and no order', async () => {
    const deleted = await reserveWith(sampleBill());
    await discard(deleted);
    const elsewhere = await reserve(Other);
    const orders = await Booking.count({ where: { locationId: storeA.id } });
    for (const draftId of [deleted.id, elsewhere.id, NOWHERE, 'nonsense']) {
      const res = await save(orderOf(sampleBill(), { draftId }));
      expect([res.status, code(res)]).toEqual([409, 'DRAFT_GONE']);
    }
    expect(await Booking.count({ where: { locationId: storeA.id } })).toBe(orders);
    expect((await row(elsewhere.id)).status).toBe('open');
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('A bill of ₹0', () => {
  const save = (body) => Counter.post('/admin/pos/create-order', body);
  test('is saved without an invoice, and takes no invoice number', async () => {
    const number = (res) => Number(res.body.data.invoiceNumber.split('-').pop());
    const before = await save(orderOf(sampleBill()));
    const free = await save(orderOf(sampleBill(), { discount: 99999 }));
    expect([free.status, Number(free.body.data.booking.total), free.body.data.booking.paymentStatus]).toEqual([201, 0, 'paid']);
    expect([free.body.data.invoiceId, free.body.data.invoiceNumber]).toEqual([null, null]);
    const after = await save(orderOf(sampleBill()));
    expect(number(after)).toBe(number(before) + 1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('The payload from before this page', () => {
  test('quantity lines and priced pieces are saved as they always were, without a draft', async () => {
    pretendGst({ isEnabled: true, gstRate: 18, gstType: 'exclusive' });
    const drafts = await PosDraft.count({ where: { locationId: storeA.id } });
    const res = await Counter.post('/admin/pos/create-order', {
      customerName: `Old Page ${RUN}`, customerPhone: phone(), discount: 5, paymentMethod: 'cod', expectedDeliveryDate: TOMORROW,
      items: [
        { itemId: shirt.id, name: shirt.name, quantity: 2, price: 40, garmentColor: 'White', size: 'M', itemNote: 'Starch' },
        { name: 'Saree', pricingMode: 'individual', garments: [{ price: 100 }, { price: 150, discount: 50, remarks: 'Fragile' }, { price: 120 }, { price: 100 }] },
      ],
    });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body.data).sort()).toEqual(['barcodes', 'booking', 'garments', 'invoiceId', 'invoiceNumber', 'links', 'location', 'payment']);
    const { booking, garments } = res.body.data;
    expect(booking).toMatchObject({ dueTime: null, estimatedDeliveryDate: TOMORROW, paymentStatus: 'paid', barcodePrinted: false });
    // 80 + 100 + 100 + 120 + 100 = 500, less 5 = 495, plus 18% = 584.10
    expect([booking.subtotal, booking.discount, booking.gstAmount, booking.total].map(Number)).toEqual([500, 5, 89.1, 584.1]);
    // Numbered line by line: pieces at the same price together, as before
    expect(garments.map(g => [g.sequence, Number(g.price), g.remarks])).toEqual([[1, 40, 'Starch'], [2, 40, 'Starch'], [3, 100, null], [4, 100, null], [5, 150, 'Fragile'], [6, 120, null]]);
    expect(booking.items.map(i => [i.name, i.quantity, Number(i.price)]).sort((a, b) => a[2] - b[2] || a[1] - b[1]))
      .toEqual([[shirt.name, 2, 40], ['Saree', 1, 100], ['Saree', 2, 100], ['Saree', 1, 120]]);
    expect(await PosDraft.count({ where: { locationId: storeA.id } })).toBe(drafts);
  });
});

// ---------------------------------------------------------------------------------------------------------------
const PAGE_MATH = path.resolve(__dirname, '../../../laundry-admin/src/pages/pos/billMath.js');
const withPage = fs.existsSync(PAGE_MATH) ? describe : describe.skip;

withPage('The page shows what the server bills', () => {
  // The page's file is an ES module, which Jest can't load: Node runs it as it is, once for a list of bills
  const RUNNER = `import { readFileSync } from 'node:fs';
    const page = await import(process.argv[1]);
    console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(({ bill, config, ready, today, locationId }) => {
      const totals = page.billTotals(bill, config);
      return { totals, order: page.orderPayload(bill, { locationId, totals, ready }), draft: page.draftBill(bill, { ready }), problem: page.billProblem(bill, { totals, ready, today }) };
    })));`;
  const onPage = (cases) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', RUNNER, pathToFileURL(PAGE_MATH).href], { input: JSON.stringify(cases), maxBuffer: 64 * 1024 * 1024 }).toString());

  /** A bill in the shape the page holds it (amounts as typed) */
  const pageBill = (prices, discount, over = {}) => ({
    garments: prices.map(([price, off = 0], i) => ({ key: i, itemId: shirt?.id || null, name: shirt?.name || 'Shirt', serviceId: laundry?.id || null, price, discount: off, color: i % 2 ? 'Blue' : '', size: '', remarks: '', printedSeq: null })),
    customer: { name: `Page ${RUN}`, phone: '9000000002', userId: null }, note: '', discount, payment: { method: 'cod', detail: '', advance: '' }, printedTags: [], draft: {}, ...over,
  });

  const GST = [
    ['GST on top', { isEnabled: true, gstRate: 18, gstType: 'exclusive' }],
    ['GST included', { isEnabled: true, gstRate: 18, gstType: 'inclusive' }],
    ['5% GST included', { isEnabled: true, gstRate: 5, gstType: 'inclusive' }],
    ['GST off', { isEnabled: false, gstRate: 18, gstType: 'exclusive' }],
  ];
  const DISCOUNTS = [
    ['no discount', { type: 'amount', value: '' }], ['₹33.33 off', { type: 'amount', value: '33.33' }], ['12.5% off', { type: 'percent', value: '12.5' }],
    ['more off than the bill', { type: 'amount', value: '99999' }],
  ];
  const CASES = GST.flatMap(([gstName, gst]) => DISCOUNTS.flatMap(([discountName, discount]) => [['A', 'exact'], ['B', 'rounded to the rupee']]
    .map(([store, round]) => [`${gstName}, ${discountName}, ${round}`, gst, discount, store])));

  test.each(CASES)('%s', async (_, gst, discount, storeKey) => {
    pretendGst(gst);
    const [client, locationId] = storeKey === 'A' ? [Counter, storeA.id] : [Other, storeB.id];
    const config = (await client.get('/admin/pos/config')).body.data;
    expect([config.gst.enabled, config.roundOff]).toEqual([gst.isEnabled, storeKey === 'B']);
    const bill = pageBill([[40.35], [60, 5.05], [99.99], [33.33]], discount);
    const [page] = onPage([{ bill, config, ready: { date: TOMORROW, time: '18:00' }, locationId }]);

    // The held bill's total
    const reserved = await reserve(client);
    const held = await client.put(`/admin/pos/drafts/${reserved.id}`, { bill: page.draft, hold: true });
    expect(held.status).toBe(200);
    expect(toPaise(held.body.data.draft.total)).toBe(page.totals.total);

    // The order, its tax and its invoice
    const res = await client.post('/admin/pos/create-order', { ...page.order, draftId: reserved.id });
    expect(res.status).toBe(201);
    const b = res.body.data.booking;
    expect({ subtotal: toPaise(b.subtotal), discount: toPaise(b.discount), tax: toPaise(b.gstAmount), cgst: toPaise(b.cgst), sgst: toPaise(b.sgst), total: toPaise(b.total) })
      .toEqual({ subtotal: page.totals.subtotal, discount: page.totals.discount, tax: page.totals.tax, cgst: page.totals.cgst, sgst: page.totals.sgst, total: page.totals.total });
    if (storeKey === 'B') expect(page.totals.total % 100).toBe(0);
    if (!page.totals.total) { expect(res.body.data.invoiceId).toBeNull(); return; } // nothing to invoice
    const invoice = await Invoice.findByPk(res.body.data.invoiceId);
    expect(toPaise(invoice.total)).toBe(page.totals.total);
    expect(toPaise(invoice.roundOff)).toBe(page.totals.roundOff);
  });

  test('3,000 random bills', () => {
    const random = (n) => crypto.randomInt(n + 1);
    const cases = Array.from({ length: 3000 }, () => {
      const prices = Array.from({ length: 1 + random(7) }, () => { const p = random(200000); return [p / 100, random(3) ? 0 : random(p) / 100]; });
      const discount = [{ type: 'amount', value: '' }, { type: 'amount', value: String(random(300000) / 100) }, { type: 'percent', value: String(random(10000) / 100) }][random(2)];
      return {
        bill: pageBill(prices, discount), locationId: NOWHERE, ready: null,
        config: { gst: { enabled: random(4) > 0, rate: [0, 5, 12, 18, 28, 2.5][random(5)], type: random(1) ? 'inclusive' : 'exclusive' }, roundOff: random(1) === 1 },
      };
    });
    const wrong = onPage(cases).flatMap(({ totals, order }, i) => {
      const { gst, roundOff } = cases[i].config;
      const subtotalP = order.garments.reduce((s, g) => s + toPaise(g.price) - toPaise(g.discount || 0), 0);
      const server = billTotals({ subtotalP, discountP: toPaise(order.discount) }, { isEnabled: gst.enabled, gstRate: gst.rate, gstType: gst.type }, roundOff);
      const same = server.subtotal === totals.subtotal && server.discount === totals.discount && server.total === totals.total
        && server.tax.tax === totals.tax && server.tax.cgst === totals.cgst && server.tax.sgst === totals.sgst;
      return same ? [] : [{ case: cases[i], totals, server }];
    });
    expect(wrong).toEqual([]);
  });

  test('a held bill with printed and new tags goes to the server with the numbers on screen', async () => {
    const bill = pageBill([[50], [50], [50]], { type: 'amount', value: '' });
    bill.garments[1].printedSeq = 5; // its tag is on the garment
    bill.printedTags = [5, 6]; // 6 was printed for a garment taken off since
    const [page] = onPage([{ bill, config: null, ready: { date: null, time: null }, locationId: storeA.id }]);
    expect(page.draft.garments.map(g => g.seq)).toEqual([1, 5, 2]);
    const res = await Counter.post('/admin/pos/create-order', page.order);
    expect(res.status).toBe(201);
    expect(res.body.data.garments.map(g => g.sequence)).toEqual([1, 2, 5]);
  });

  test('printing one tag leaves the other numbers as they were, and a printed number is never given again', () => {
    const none = { type: 'amount', value: '' };
    const four = () => pageBill([[50], [50], [50], [50]], none);
    const last = four(); last.garments[3].printedSeq = 4; last.printedTags = [4]; // only the last tag was printed
    const off = four(); off.garments.splice(1, 1); off.printedTags = [2]; // its tag was printed, then the garment taken off
    const seqs = onPage([four(), last, off].map(bill => ({ bill, config: null, ready: null, locationId: NOWHERE }))).map(p => p.draft.garments.map(g => g.seq));
    expect(seqs).toEqual([[1, 2, 3, 4], [1, 2, 3, 4], [1, 3, 4]]);
  });

  test('a due date that passed while the bill was on hold has to be chosen again', () => {
    const bill = pageBill([[50]], { type: 'amount', value: '' });
    const on = (date) => ({ bill, config: null, ready: { date, time: '18:00' }, today: '2026-12-20', locationId: NOWHERE });
    expect(onPage([on('2026-12-19'), on('2026-12-20'), on(null)]).map(p => p.problem?.field || null)).toEqual(['ready', null, null]);
  });
});
