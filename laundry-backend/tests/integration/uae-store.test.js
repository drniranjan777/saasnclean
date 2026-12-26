/**
 * A store in the UAE (STORE_COUNTRY=AE): +971 phones, areas and emirates in place of pincodes, VAT and TRN on the bill,
 * the invoice and the reports, the invoice in Arabic, and Infobip for the SMS. The other tests run as India.
 *
 * Runs against the development database through the real app. What it makes is tagged with RUN and deleted at the end;
 * the store's country and tax settings are only pretended in this process, never written.
 *
 *   npx jest tests/integration/uae-store.test.js --runInBand
 */
const wasCountry = process.env.STORE_COUNTRY;
process.env.STORE_COUNTRY = 'AE';
process.env.WEBSITE_ENABLED = '0'; // a store, not our own server
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const logger = require('../../src/utils/logger');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, Category, Item, Booking } = require('../../src/models');
const ServiceablePincode = require('../../src/models/serviceable-pincode.model');
const GstSettings = require('../../src/models/gst-settings.model');
const storeAccount = require('../../src/services/store-account.service');
const infobip = require('../../src/services/infobip.service');
const integrations = require('../../src/services/integration.service');
const { toE164 } = require('../../src/services/twilio.service');
const print = require('../../src/services/print.service');

jest.setTimeout(60000);

const API = '/api/v1';
const RUN = `U${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5)}`;
const number = () => `50${crypto.randomInt(1000000, 9999999)}`;
const AREA = `Al Barsha ${RUN}`;
const TRN = '100234567890003';
const PHONE = number();
const DAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

const call = (method, path, token, body) => {
  let r = request(app)[method](API + path);
  if (token) r = r.set('Authorization', `Bearer ${token}`);
  return body === undefined ? r : r.send(body);
};
const open = (url, more = {}) => { const u = new URL(url); for (const [k, v] of Object.entries(more)) u.searchParams.set(k, v); return request(app).get(u.pathname + u.search); };

const made = { users: [], areas: [] };
let owner; let store; let category; let item; let token; let addressId; let invoice;

beforeAll(async () => {
  const account = await storeAccount.readAccount();
  jest.spyOn(storeAccount, 'readAccount').mockImplementation(async () => ({ ...(account.toJSON?.() || account), country: 'AE', arabicEnabled: true }));
  jest.spyOn(GstSettings, 'findOne').mockImplementation(async () => GstSettings.build({ gstRate: 5, gstType: 'exclusive', isEnabled: true, gstin: TRN, hsnCode: '9971' }));
  const admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  owner = generateToken({ id: admin.id, role: 'admin' });
  store = await Location.create({ name: `Dubai ${RUN}`, code: RUN, invoicePrefix: RUN, addressLine: 'Shop 4', pincode: 'Al Quoz', city: 'Dubai', gstin: TRN });
  category = await Category.create({ name: `UAE ${RUN}`, slug: `uae-${RUN.toLowerCase()}`, isActive: false });
  item = await Item.create({ name: `Kandura ${RUN}`, categoryId: category.id, price: 40, isActive: true });
});

afterAll(async () => {
  const q = (sql, replacements) => sequelize.query(sql, { replacements });
  const ids = (await Booking.findAll({ where: { locationId: store.id }, attributes: ['id'] })).map((b) => b.id);
  if (ids.length) for (const sql of ['DELETE FROM payments WHERE booking_id IN (:ids)', 'DELETE FROM invoices WHERE booking_id IN (:ids)', 'DELETE FROM bookings WHERE id IN (:ids)']) await q(sql, { ids });
  await q('DELETE FROM users WHERE phone = :phone', { phone: PHONE });
  if (made.areas.length) await q('DELETE FROM serviceable_pincodes WHERE id IN (:ids)', { ids: made.areas });
  await item.destroy(); await category.destroy(); await store.destroy();
  await sequelize.close();
  if (wasCountry === undefined) delete process.env.STORE_COUNTRY; else process.env.STORE_COUNTRY = wasCountry;
});

test('the apps are told the phone, tax and places of the country', async () => {
  const { data } = (await call('get', '/onboarding/app-config')).body;
  expect(data).toMatchObject({ country: 'AE', currencySymbol: expect.stringContaining('AED'), phone: { dial: '971', digits: 9 }, tax: { name: 'VAT', id: 'TRN', rate: 5, split: false } });
  expect(data.regions).toContain('Sharjah');
});

describe('Areas', () => {
  test('are added by name and emirate, once', async () => {
    const add = (body) => call('post', '/admin/pincodes', owner, { locationId: store.id, ...body });
    const res = await add({ pincode: `  ${AREA} `, city: 'Dubai' });
    expect([res.status, res.body.message, res.body.data.pincode, res.body.data.state]).toEqual([201, 'Area added', AREA, 'Dubai']);
    made.areas.push(res.body.data.id);
    expect((await add({ pincode: AREA.toLowerCase(), city: 'Sharjah' })).status).toBe(409);
    expect((await add({ pincode: 'Koramangala', city: 'Bengaluru' })).status).toBe(422);
    const list = (await call('get', `/location/serviceable-areas?search=${RUN}`)).body.data;
    expect(list.map((a) => [a.pincode, a.city])).toEqual([[AREA, 'Dubai']]);
  });
  test('a customer\'s area finds its store', async () => {
    const res = await call('post', '/location/check-pincode', null, { pincode: AREA });
    expect(res.body.data).toMatchObject({ isServiceable: true, city: 'Dubai', location: { id: store.id } });
  });
});

describe('A +971 customer', () => {
  const sent = {};
  beforeAll(() => { jest.spyOn(logger, 'info').mockImplementation((m) => { const x = /OTP for (\d+): (\d+)/.exec(m); if (x) [, sent.phone, sent.code] = x; return logger; }); });

  test.each(['9876543210', '+919876543210', '041234567', '50123'])('%s is not a mobile number here', async (phone) => {
    expect((await call('post', '/auth/send-otp', null, { phone })).status).toBe(422);
  });
  test('signs up however the number is typed', async () => {
    expect((await call('post', '/auth/send-otp', null, { phone: `+971 ${PHONE}` })).status).toBe(200);
    expect(sent.phone).toBe(PHONE);
    const res = await call('post', '/auth/verify-otp', null, { phone: `0${PHONE}`, otp: sent.code });
    expect(res.status).toBe(200);
    token = res.body.data.accessToken || res.body.data.token;
    expect(await User.findOne({ where: { phone: PHONE } })).toMatchObject({ countryCode: '+971' });
  });
  test('saves an address by area', async () => {
    const address = { fullName: 'Aisha', phone: PHONE, addressLine: 'Villa 12', city: 'Dubai', pincode: AREA, country: 'India' };
    const res = await call('post', '/addresses', token, address);
    expect([res.status, res.body.data.country, res.body.data.state]).toEqual([201, 'United Arab Emirates', 'Dubai']);
    addressId = res.body.data.id;
    expect((await call('post', '/pickups/quote', token, { addressId })).status).toBe(200);
  });
  test('renaming the area keeps the address in it', async () => {
    const res = await call('put', `/admin/pincodes/${made.areas[0]}`, owner, { pincode: `${AREA} 1` });
    expect(res.status).toBe(200);
    expect((await call('get', '/addresses', token)).body.data[0].pincode).toBe(`${AREA} 1`);
    expect((await call('post', '/pickups/quote', token, { addressId })).status).toBe(200);
  });
});

describe('The bill', () => {
  test('is made at the counter with VAT on top', async () => {
    const res = await request(app).post(`${API}/admin/pos/create-order`).set('Authorization', `Bearer ${owner}`).set('X-Location-Id', store.id).send({
      customerName: 'Aisha', customerPhone: `+971 ${PHONE}`, locationId: store.id, garments: [{ itemId: item.id, name: item.name, price: 40, sequence: 1 }, { itemId: item.id, name: item.name, price: 40, sequence: 2 }],
      discount: 0, paymentMethod: 'cod', paymentMethodDetail: 'Cash', paymentStatus: 'paid', expectedDeliveryDate: DAY,
    });
    expect(res.status).toBe(201);
    const booking = await Booking.findByPk(res.body.data.booking.id);
    expect([booking.customerPhone, Number(booking.gstAmount), Number(booking.total)]).toEqual([PHONE, 4, 84]);
    expect(booking.userId).toBeTruthy(); // the account with this number
  });
  test('the counter finds the customer by any way of writing the number', async () => {
    for (const search of [PHONE, `0${PHONE}`, `+971 ${PHONE}`]) {
      const res = await call('get', `/admin/pos/customers?search=${encodeURIComponent(search)}`, owner);
      expect(JSON.stringify(res.body)).toContain(PHONE);
    }
  });
  test('the invoice says VAT and TRN, in English and Arabic', async () => {
    const booking = await Booking.findOne({ where: { locationId: store.id } });
    invoice = (await call('get', `/admin/bookings/${booking.id}/invoice?lang=ar`, owner)).body.data;
    expect(new URL(invoice.url).searchParams.get('lang')).toBe('ar');
    for (const size of ['a4', '80mm']) {
      const english = (await open(invoice.url, { size, lang: 'en' })).text;
      expect(english).toContain('VAT 5%');
      expect(english).toContain(TRN);
      expect(english).toContain('TRN');
      expect(english).toContain(`+971 ${PHONE.slice(0, 2)} ${PHONE.slice(2, 5)} ${PHONE.slice(5)}`);
      expect(english).toContain('Shop 4, Al Quoz, Dubai');
      expect(english).toContain('AED');
      expect(english).not.toMatch(/GST|SAC<|₹|\bINR\b/);
      const arabic = (await open(invoice.url, { size })).text;
      expect(arabic).toContain('dir="rtl"');
      expect(arabic).toContain('فاتورة ضريبية');
      expect(arabic).toContain('ضريبة القيمة المضافة 5%');
      if (size === 'a4') expect(arabic).toMatch(/مكان التوريد<\/td><td>دبي</);
      expect(arabic).toContain('رقم التسجيل الضريبي (TRN)');
      expect(arabic).not.toMatch(/GST|₹|undefined|>(Subtotal|Grand total|Qty|Invoice)</);
    }
  });
  test('it opens in Arabic by itself, and in English when the owner chooses that', async () => {
    const booking = await Booking.findOne({ where: { locationId: store.id } });
    const plain = (await call('get', `/admin/bookings/${booking.id}/invoice`, owner)).body.data; // as the owner app and a customer ask for it
    expect(new URL(plain.url).searchParams.get('lang')).toBeNull();
    for (const size of ['a4', 'a5', '80mm', '58mm']) expect((await open(plain.url, { size })).text).toContain('dir="rtl"');
    const before = (await call('get', '/admin/invoice-settings', owner)).body.data.global || {};
    expect((await call('put', '/admin/invoice-settings', owner, { settings: { ...before, language: 'en' } })).status).toBe(200);
    try {
      expect((await open(plain.url, { size: 'a4' })).text).not.toContain('dir="rtl"');
      expect((await open(plain.url, { size: 'a4', lang: 'ar' })).text).toContain('dir="rtl"');
    } finally { await call('put', '/admin/invoice-settings', owner, { settings: { ...before, language: 'ar' } }); }
    expect((await open(plain.url, { size: 'a4' })).text).toContain('dir="rtl"');
  });
  test('the reports show VAT in one column', async () => {
    const { body } = await call('get', `/admin/reports/gst?from=${DAY}&to=${DAY}&locationId=${store.id}`, owner);
    const text = JSON.stringify(body);
    expect(text).toContain('Total VAT');
    expect(text).not.toMatch(/GST"|\bGST\b|GSTIN|₹/);
    const register = body.data.tables.find((t) => t.key === 'register');
    expect(register.columns.map((c) => c.key)).toEqual(expect.not.arrayContaining(['cgst', 'sgst', 'igst']));
    expect(register.rows[0]).toMatchObject({ tax: 4, taxable: 80, total: 84, gstin: TRN });
    expect(body.data.charts[0].series.map((s) => s.key)).toEqual(['tax']);
  });
  test('a TRN has 15 digits', async () => {
    expect((await call('put', `/admin/locations/${store.id}`, owner, { gstin: '29ABCDE1234F1Z5' })).status).toBe(422);
    expect((await call('put', `/admin/locations/${store.id}`, owner, { gstin: '100-2345-6789-0003' })).body.data.gstin).toBe(TRN);
  });
  test('the sample invoice is one of the UAE', async () => {
    const { html } = (await call('post', '/admin/invoice-settings/preview', owner, { settings: { language: 'en' } })).body.data;
    expect(html).toContain('VAT 5%');
    expect(html).not.toMatch(/GST|Bengaluru|UPI/);
  });
});

describe('SMS', () => {
  const creds = { apiKey: 'k', baseUrl: 'https://abc123.api.infobip.com/', senderId: 'FreshWash', messageTemplate: '' };
  const reply = (status, body) => jest.spyOn(global, 'fetch').mockResolvedValue({ status, json: async () => body });
  afterEach(() => global.fetch.mockRestore?.());

  test('YourBulkSMS is Indian: only Twilio and Infobip are offered', async () => {
    expect(integrations.PAID_SMS).toBe('infobip');
    expect(['twilio', 'infobip', 'bulksms'].map(integrations.notForCountry)).toEqual([false, false, true]);
    expect(integrations.envBulkSms()).toBeNull();
  });
  test('the number goes out with +971', async () => {
    expect(toE164('501234567')).toBe('+971501234567');
    const fetch = reply(200, { messages: [{ messageId: 'm1', status: { groupId: 1, groupName: 'PENDING' } }] });
    await expect(infobip.sendOtp(creds, '+971501234567', '4821')).resolves.toMatchObject({ messageId: 'm1' });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('https://abc123.api.infobip.com/sms/3/messages');
    expect(JSON.parse(options.body).messages[0]).toEqual({ sender: 'FreshWash', destinations: [{ to: '971501234567' }], content: { text: 'Your verification code is 4821' } });
  });
  test('a refused message is an error', async () => {
    reply(200, { messages: [{ status: { groupId: 5, groupName: 'REJECTED', description: 'No route' } }] });
    await expect(infobip.sendOtp(creds, '+971501234567', '4821')).rejects.toMatchObject({ statusCode: 502, providerDetail: expect.stringContaining('REJECTED') });
    reply(401, { errorCode: 'E401', description: 'Unauthorized' });
    await expect(infobip.sendOtp(creds, '+971501234567', '4821')).rejects.toMatchObject({ providerDetail: expect.stringContaining('Unauthorized') });
  });
  test('the key only goes to Infobip', async () => {
    const fetch = reply(200, {});
    for (const baseUrl of ['evil.com', 'abc.api.infobip.com.evil.com', 'evil.com/abc.api.infobip.com', 'http://abc.api.infobip.com']) {
      await expect(infobip.sendOtp({ ...creds, baseUrl }, '+971501234567', '4821')).rejects.toMatchObject({ statusCode: 503 });
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});

test('every word of the printed invoice has its Arabic', () => {
  const { ARABIC_WORDS } = require('../../src/config/invoice-arabic');
  const source = require('fs').readFileSync(require.resolve('../../src/services/print.service'), 'utf8');
  const used = [...source.matchAll(/\bt\('([^']+)'\)/g)].map((m) => m[1]);
  expect(used.length).toBeGreaterThan(40);
  expect(used.filter((w) => !ARABIC_WORDS[w])).toEqual([]);
  expect(print.SIZES).toHaveLength(4);
});
