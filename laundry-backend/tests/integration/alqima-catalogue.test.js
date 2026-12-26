/**
 * Items priced by the service alone, with the catalogue of Al Qima Laundry (scripts/alqima-catalogue.js): its acceptance checks.
 * Only on a copy of that store, freshly filled:
 *   DB_NAME=nclean_check_alqima STORE_COUNTRY=AE npx jest tests/integration/alqima-catalogue.test.js --runInBand
 */
process.env.PUBLIC_BASE_URL = 'https://stores.example.com/store/ALQIMA';
const request = require('supertest');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, Booking } = require('../../src/models');
const { Item } = require('../../src/models/category.model');
const { Service, Invoice } = require('../../src/models/billing.model');

jest.setTimeout(60000);
const on = process.env.DB_NAME === 'nclean_check_alqima' ? describe : describe.skip;
const API = '/api/v1';
const DAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

on('Al Qima Laundry', () => {
  let token; let store; const service = {}; const item = {}; let first; let old;
  const call = (method, path, body, t = token) => { let r = request(app)[method](API + path); if (t) r = r.set('Authorization', `Bearer ${t}`).set('X-Location-Id', store.id); return body === undefined ? r : r.send(body); };
  const setPrice = (s, i, price) => call('put', `/admin/services/${service[s]}/prices`, { prices: [{ itemId: item[i].id, price, isAvailable: true }] });
  const bill = (lines, more = {}) => call('post', '/admin/pos/create-order', {
    customerName: 'Test', customerPhone: '501234567', paymentStatus: 'paid', paymentMethod: 'cod',
    garments: lines.flatMap(([i, s, n, price]) => Array.from({ length: n }, () => ({ itemId: item[i].id, name: item[i].name, serviceId: service[s], price }))), ...more,
  });
  const invoiceOf = (res) => Invoice.findOne({ where: { bookingId: res.body.data.order?.id || res.body.data.booking?.id || res.body.data.id, status: 'issued' } });
  const report = (query = '') => call('get', `/admin/reports/services?from=${DAY}&to=${DAY}&type=offline${query}`);
  const table = (res, key) => res.body.data.tables.find((t) => t.key === key);
  const page = async (id, query = '') => { const { data } = (await call('post', `/admin/invoices/${id}/link`, {})).body; const u = new URL(data.url || data); const r = await request(app).get(`${u.pathname.replace('/store/ALQIMA', '')}${u.search}${u.search ? '&' : '?'}${query}`); expect(r.status).toBe(200); return r; };

  beforeAll(async () => {
    const owner = await User.findOne({ where: { role: 'admin', isActive: true } });
    token = generateToken({ id: owner.id, role: 'admin' });
    store = await Location.findOne({ where: { isActive: true } });
    for (const s of await Service.findAll({ where: { isActive: true } })) service[s.name] = s.id;
    for (const i of await Item.findAll({ where: { isActive: true } })) item[i.name] = i;
    old = (await Invoice.findOne({ where: { invoiceNumber: 'INV-00001' } })).toJSON();
  });
  afterAll(() => sequelize.close());

  test('3 services, 14 items with both names and a picture: 25 prices, 14 blank, 3 not offered', async () => {
    const services = (await call('get', '/admin/services')).body.data;
    expect(services.filter((s) => s.isActive).map((s) => [s.name, s.nameAr, s.pricedItems, s.notSet])).toEqual([['Ironing Only', 'كي فقط', 11, 0], ['Washing Only', 'غسيل فقط', 0, 14], ['Washing + Ironing', 'غسيل وكي', 14, 0]]);
    const prices = {};
    for (const [name, id] of Object.entries(service)) {
      const { items } = (await call('get', `/admin/services/${id}/prices`)).body.data;
      expect(items).toHaveLength(14);
      expect(items.every((i) => i.nameAr && i.imageUrl && i.servicePricesOnly)).toBe(true);
      prices[name] = items.map((i) => (i.isAvailable ? i.price : 'NA'));
      if (name === 'Washing Only') expect(items.map((i) => `${i.name}(${i.nameAr})`)).toEqual(['Kandura(كندورة)', 'Ghutra(غترة)', 'Izar (Waist Wrap)(إزار)', 'Large Blanket(بطانية كبيرة)', 'Medium Blanket(بطانية متوسطة)', 'Small Blanket(بطانية صغيرة)', 'Military Uniform(زي عسكري)', 'Abaya(عباية)', 'Sheila(شيلة)', 'Makhwar(مخور)', 'Shirt(قميص)', 'Trousers(بنطلون)', 'T-Shirt (L)(تي شيرت)', 'Suit(بدلة)']);
    }
    expect(prices).toEqual({ 'Ironing Only': [2, 2, 2, 'NA', 'NA', 'NA', 4, 5, 2, 5, 2, 2, 2, 2], 'Washing Only': Array(14).fill(null), 'Washing + Ironing': [4, 4, 3, 20, 15, 10, 8, 8, 4, 8, 4, 4, 4, 4] });
    const pictures = Object.values(item).map((i) => i.imageUrl);
    expect(new Set(pictures).size).toBe(14);
    for (const url of pictures) expect((await request(app).get(url)).headers['content-type']).toBe('image/webp');
    const [[{ blank }]] = await sequelize.query('SELECT COUNT(*)::int AS blank FROM service_item_prices WHERE price IS NULL AND is_available');
    expect(blank).toBe(14);
  });

  test('no price, or not offered: it can\'t be billed, whatever price is sent', async () => {
    const res = await bill([['Kandura', 'Washing Only', 1, 9]]);
    expect([res.status, res.body.message]).toEqual([422, 'The price of Kandura for Washing Only is not set yet']);
    const na = await bill([['Large Blanket', 'Ironing Only', 1, 9]]);
    expect([na.status, na.body.message]).toEqual([422, 'Large Blanket is not offered for Ironing Only']);
    const lines = await call('post', '/admin/pos/create-order', { customerName: 'T', customerPhone: '501234567', items: [{ itemId: item.Shirt.id, name: 'Shirt', serviceId: service['Washing Only'], quantity: 1, price: 5 }] });
    expect(lines.status).toBe(422);
    const { services } = (await call('get', '/admin/pos/config')).body.data;
    expect(services.map((s) => s.prices[item.Kandura.id])).toEqual([{ price: 2, isAvailable: true }, { price: 0, isAvailable: false, notSet: true }, { price: 4, isAvailable: true }]);
    expect(services[0].prices[item['Large Blanket'].id]).toEqual({ price: 0, isAvailable: false });
  });

  test('Kandura × 3, Abaya × 1 (Ironing Only) and Large Blanket × 1: AED 37, without VAT or any charge', async () => {
    const invoice = await invoiceOf(await bill([['Kandura', 'Washing + Ironing', 3, 4], ['Abaya', 'Ironing Only', 1, 5], ['Large Blanket', 'Washing + Ironing', 1, 20]]));
    expect(invoice.lines.map((l) => Number(l.lineTotal))).toEqual([12, 5, 20]);
    expect([Number(invoice.total), Number(invoice.taxTotal), Number(invoice.gstRate), Number(invoice.deliveryFee)]).toEqual([37, 0, 0, 0]);
    for (const size of ['a4', '80mm']) {
      const { text } = await page(invoice.id, `lang=en&size=${size}`);
      expect(text).toContain('37.00');
      expect(text).toContain('بطانية كبيرة');
      expect(text).not.toMatch(/\bVAT\b|Tax Invoice|TAX INVOICE|Taxable/i);
      expect((await page(invoice.id, `lang=ar&size=${size}`)).text).not.toContain('ضريب');
    }
    const [rule] = (await sequelize.query('SELECT delivery_charge + pickup_charge AS charge FROM delivery_charge_rules'))[0];
    expect(Number(rule.charge)).toBe(0);
  });

  test('the owner turns an N/A service on by its price; the item\'s other prices stay', async () => {
    await setPrice('Ironing Only', 'Small Blanket', 6);
    expect((await bill([['Small Blanket', 'Ironing Only', 1, 6]])).status).toBe(201);
    const { services } = (await call('get', '/admin/pos/config')).body.data;
    expect(services.map((s) => s.prices[item['Small Blanket'].id])).toEqual([{ price: 6, isAvailable: true }, { price: 0, isAvailable: false, notSet: true }, { price: 10, isAvailable: true }]);
  });

  test('the customer app neither lists nor orders them; the panel lists all 14', async () => {
    const path = `/categories/${item.Kandura.categoryId}/items?limit=100&locationId=${store.id}`;
    expect((await call('get', path)).body.data.items).toHaveLength(14);
    const anyone = await request(app).get(API + path);
    expect([anyone.body.data.items.length, anyone.body.data.total]).toEqual([0, 0]);
    const customer = await User.create({ phone: `50${Date.now() % 1e7}`, role: 'customer', name: 'C', isVerified: true });
    const res = await call('post', '/cart', { itemId: item.Kandura.id }, generateToken({ id: customer.id, role: 'customer' }));
    expect(res.status).toBe(422);
    await customer.destroy();
  });

  test('Kandura × 3 (Washing + Ironing) and Shirt × 2 (Ironing Only): the total, both pictures, both names', async () => {
    expect((await setPrice('Washing + Ironing', 'Kandura', 7.5)).status).toBe(200);
    expect((await setPrice('Ironing Only', 'Shirt', 3)).status).toBe(200);
    const res = await bill([['Kandura', 'Washing + Ironing', 3, 7.5], ['Shirt', 'Ironing Only', 2, 3]]);
    expect(res.status).toBe(201);
    first = await invoiceOf(res);
    expect(first.lines.map((l) => [l.name, l.nameAr, l.service, l.serviceAr, l.quantity, Number(l.unitPrice), Number(l.lineTotal), l.image])).toEqual([
      ['Kandura', 'كندورة', 'Washing + Ironing', 'غسيل وكي', 3, 7.5, 22.5, item.Kandura.imageUrl],
      ['Shirt', 'قميص', 'Ironing Only', 'كي فقط', 2, 3, 6, item.Shirt.imageUrl]]);
    expect(Number(first.total)).toBe(28.5);
    for (const [lang, dir] of [['en', false], ['ar', true]]) for (const size of ['a4', '80mm']) {
      const { text, headers } = await page(first.id, `lang=${lang}&size=${size}`);
      for (const part of ['Kandura', 'كندورة', 'Shirt', 'قميص', 'Washing + Ironing', 'غسيل وكي', '28.50', `src="https://stores.example.com/store/ALQIMA${item.Kandura.imageUrl}"`, `src="https://stores.example.com/store/ALQIMA${item.Shirt.imageUrl}"`]) expect(text).toContain(part);
      expect(text.includes('dir="rtl"')).toBe(dir);
      expect(headers['content-security-policy']).toContain('https:');
    }
    expect((await page(first.id)).text).toContain('dir="rtl"'); // opens in Arabic
  });

  test('the same item under two services is two lines', async () => {
    await setPrice('Washing Only', 'Kandura', 4);
    const invoice = await invoiceOf(await bill([['Kandura', 'Washing + Ironing', 1, 7.5], ['Kandura', 'Washing Only', 2, 4]]));
    expect([invoice.lines.length, Number(invoice.total)]).toEqual([2, 15.5]);
  });

  test('a new price is for new invoices only', async () => {
    await setPrice('Washing + Ironing', 'Kandura', 9);
    const next = await invoiceOf(await bill([['Kandura', 'Washing + Ironing', 1, 9]]));
    expect(Number(next.lines[0].unitPrice)).toBe(9);
    await first.reload();
    expect([Number(first.lines[0].unitPrice), Number(first.total)]).toEqual([7.5, 28.5]);
    expect(Number((await Booking.findByPk(first.bookingId)).total)).toBe(28.5);
    const before = await Invoice.findByPk(old.id);
    expect([before.lines, before.total, before.status]).toEqual([old.lines, old.total, old.status]);
    expect((await page(old.id, 'lang=en')).text).toContain('Wash &amp; Iron');
  });

  test('0.00 on purpose is a price; an emptied one is not set again', async () => {
    await setPrice('Ironing Only', 'Suit', 0);
    expect((await bill([['Suit', 'Ironing Only', 1, 0]])).status).toBe(201);
    await setPrice('Ironing Only', 'Suit', null);
    expect((await bill([['Suit', 'Ironing Only', 1, 0]])).status).toBe(422);
  });

  test('the report: totals by service, items within each, and one service picked', async () => {
    const all = await report();
    const byItem = table(all, 'byServiceItem').rows.map((r) => [r.service, r.garment, r.pieces, r.itemValue]);
    expect(byItem).toEqual(expect.arrayContaining([['Washing + Ironing', 'Kandura', 8, 51], ['Washing Only', 'Kandura', 2, 8], ['Ironing Only', 'Shirt', 2, 6]]));
    const totals = Object.fromEntries(table(all, 'byService').rows.map((r) => [r.service, r.itemValue]));
    expect(totals).toMatchObject({ 'Washing + Ironing': 71, 'Washing Only': 8, 'Ironing Only': 17 });
    expect(all.body.data.services.slice(0, 3).map((s) => s.name)).toEqual(['Ironing Only', 'Washing Only', 'Washing + Ironing']);
    const one = await report(`&service=${service['Washing Only']}`);
    expect(table(one, 'byServiceItem').rows).toEqual([{ service: 'Washing Only', garment: 'Kandura', pieces: 2, itemValue: 8 }]);
    expect(table(one, 'byService').rows).toHaveLength(1);
    expect((await report('&service=x')).status).toBe(422);
  });
});
