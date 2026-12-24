/**
 * Staff order search (the admin header search and the Orders page): order number with or without #,
 * invoice number, customer name or mobile; exact number first; % and _ taken literally; store scope kept.
 *
 * Creates two throw-away stores and a few walk-in orders in them, deleted in afterAll.
 *
 *   npx jest tests/integration/order-search.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, Booking } = require('../../src/models');

jest.setTimeout(60000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const phone = `9${crypto.randomInt(100000000, 999999999)}`;

let adminToken; let store; let otherStore; let padded; let paddedNumber;
const made = {};

const search = (text, locationId = store.id) => request(app).get(`${API}/bookings`)
  .query({ search: text, limit: 50 })
  .set('Authorization', `Bearer ${adminToken}`)
  .set('X-Location-Id', locationId);
const numbers = (res) => res.body.data.bookings.map(b => b.orderNumber);

beforeAll(async () => {
  const admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: 'admin' });

  const newStore = (prefix) => Location.create({
    name: `Search Store ${prefix}${RUN}`, code: `${prefix}${RUN}`, invoicePrefix: `${prefix}${RUN}`,
    pincode: `9${crypto.randomInt(10000, 99999)}`, city: 'Hyderabad', state: 'Telangana', isActive: true,
  });
  store = await newStore('S');
  otherStore = await newStore('O');

  // Placed oldest first, so without the exact-match rule the longer numbers would come first. Each gets its own
  // placed time: rows created back to back can share a created_at millisecond, and the list then orders them by id.
  const now = Date.now();
  const minutesAgo = (m) => new Date(now - m * 60 * 1000);
  const order = async (key, fields, createdAt) => {
    const b = await Booking.create({
      orderNumber: `Q${RUN}${key}`, orderType: 'offline', locationId: store.id, paymentMethod: 'cod', paymentStatus: 'pending',
      customerName: `Walk-in ${RUN}`, subtotal: 100, total: 100, ...fields,
    });
    await sequelize.query('UPDATE bookings SET created_at = :at WHERE id = :id', { replacements: { at: createdAt, id: b.id } });
    made[key] = b;
  };
  await order('7', { invoiceNumber: `INV-${RUN}-1`, customerPhone: phone }, minutesAgo(50));
  await order('70', { invoiceNumber: `INV-${RUN}-10` }, minutesAgo(40));
  await order('71', { customerName: `Asha axb ${RUN}` }, minutesAgo(30));

  // A short zero-padded number, as generateOrderNumber makes them (0017), that no order has yet
  for (let tries = 1; ; tries += 1) {
    padded = String(crypto.randomInt(1, 1000));
    paddedNumber = padded.padStart(4, '0');
    if (!await Booking.findOne({ where: { orderNumber: paddedNumber }, attributes: ['id'] })) break;
    if (tries >= 200) throw new Error('No free order number below 1000 for the zero-padded search test');
  }
  const pad = await Booking.create({
    orderNumber: paddedNumber, orderType: 'offline', locationId: store.id, paymentMethod: 'cod', paymentStatus: 'pending',
    customerName: `Pad ${RUN}`, subtotal: 100, total: 100,
  });
  await sequelize.query('UPDATE bookings SET created_at = :at WHERE id = :id', { replacements: { at: minutesAgo(20), id: pad.id } });
  made.pad = pad;
  await order('80', { customerName: `Later ${padded} ${RUN}` }, minutesAgo(10)); // newer, and also matches the digits
});

afterAll(async () => {
  await Booking.destroy({ where: { id: Object.values(made).map(b => b.id) } });
  await Location.destroy({ where: { id: [store?.id, otherStore?.id].filter(Boolean) } });
});

describe('Staff order search', () => {
  it('lists the order whose number is exactly the text first, with or without #', async () => {
    for (const text of [`Q${RUN}7`, `#Q${RUN}7`, `# Q${RUN}7`]) {
      const res = await search(text);
      expect(res.status).toBe(200);
      expect(numbers(res)).toEqual([`Q${RUN}7`, `Q${RUN}71`, `Q${RUN}70`]);
    }
  });

  it('finds an invoice number in any case, exact match first', async () => {
    const res = await search(`inv-${RUN.toLowerCase()}-1`);
    expect(numbers(res)).toEqual([`Q${RUN}7`, `Q${RUN}70`]);
  });

  it('finds a mobile typed with +91 or a leading 0', async () => {
    for (const text of [phone, `+91 ${phone}`, `0${phone}`, phone.slice(-5)]) {
      expect(numbers(await search(text))).toEqual([`Q${RUN}7`]);
    }
  });

  it('takes % and _ literally', async () => {
    expect((await search('%')).body.data.total).toBe(0);
    expect((await search('a_b')).body.data.total).toBe(0);
    expect(numbers(await search('axb'))).toEqual([`Q${RUN}71`]);
  });

  it('keeps to the store picked in the header', async () => {
    expect((await search(`Q${RUN}`, otherStore.id)).body.data.total).toBe(0);
    expect((await search(`Q${RUN}`)).body.data.total).toBe(4);
  });

  it('lists a zero-padded order first when its number is typed without the zeros', async () => {
    for (const text of [padded, `#${padded}`]) {
      const res = await search(text);
      expect(numbers(res)[0]).toBe(paddedNumber);
      expect(numbers(res)).toContain(`Q${RUN}80`);
    }
  });

  it('answers 404 for an order link that is not an order id', async () => {
    const res = await request(app).get(`${API}/bookings/not-an-id`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });

  it('gives staff the delivery partner in the order detail', async () => {
    const res = await request(app).get(`${API}/bookings/${made['7'].id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('driver', null);
  });
});
