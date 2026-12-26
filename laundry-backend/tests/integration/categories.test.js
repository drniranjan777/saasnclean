/**
 * The owner's own categories: made with a name alone, with or without sub-categories, and always deletable.
 * Runs on the database in .env (or DB_NAME); removes what it adds.
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User } = require('../../src/models');
const { Category, SubCategory, Item } = require('../../src/models/category.model');
const { Location } = require('../../src/models/location.model');
const { Booking } = require('../../src/models/booking.model');

jest.setTimeout(60000);
const API = '/api/v1'; const RUN = crypto.randomBytes(3).toString('hex'); const NAME = `Garments ${RUN}`;
let owner; let token; let store; const made = [];
const call = (method, at, body) => request(app)[method](API + at).set('Authorization', `Bearer ${token}`).send(body);
const listed = async (id) => (await call('get', '/categories')).body.data.find((c) => c.id === id);
const itemsOf = async (id, sub) => (await call('get', `/categories/${id}/items${sub ? `?subCategoryId=${sub}` : ''}`)).body.data.items.map((i) => i.name).sort();
const add = async (at, body) => { const r = await call('post', at, body); expect(r.status).toBe(201); if (at === '/admin/categories') made.push(r.body.data.id); return r.body.data; };

beforeAll(async () => {
  owner = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, isVerified: true, role: 'admin', name: 'Category owner' }); token = generateToken({ id: owner.id, role: 'admin' });
  store = await Location.create({ name: `Cat ${RUN}`, code: `C${RUN}`, invoicePrefix: `C${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive: true });
});
afterAll(async () => {
  const ids = (await Booking.findAll({ where: { locationId: store.id }, attributes: ['id'] })).map((b) => b.id);
  if (ids.length) {
    for (const t of ['payment_transactions', 'invoices', 'garments', 'booking_items']) await sequelize.query(`DELETE FROM ${t} WHERE booking_id IN (:ids)`, { replacements: { ids } }).catch(() => {});
    await Booking.destroy({ where: { id: ids } }).catch(() => {});
  }
  await Item.destroy({ where: { categoryId: made } }).catch(() => {}); await Category.destroy({ where: { id: made } }).catch(() => {});
  await store.destroy().catch(() => {}); await owner.destroy().catch(() => {}); await sequelize.close();
});

test('a category needs only a name; the same name again is refused; other alphabets work', async () => {
  const c = await add('/admin/categories', { name: NAME }); expect(c.slug).toBe(NAME.toLowerCase().replace(' ', '-'));
  const again = await call('post', '/admin/categories', { name: NAME }); expect([again.status, again.body.message]).toEqual([409, 'There is already a category with this name']);
  for (const name of ['', '   ', undefined]) expect((await call('post', '/admin/categories', { name })).status).toBe(422);
  await add('/admin/categories', { name: `ملابس ${RUN}` });
  const edited = await call('put', `/admin/categories/${c.id}`, { name: `${NAME}!`, icon: 'shirt' }); expect(edited.body.data).toMatchObject({ name: `${NAME}!`, slug: c.slug });
  await call('put', `/admin/categories/${c.id}`, { name: NAME });
});

test('items work with a category alone and with a sub-category; deleting the sub-category keeps its items', async () => {
  const categoryId = made[0];
  await add('/admin/items', { categoryId, name: 'Shirt', price: 40 });
  expect(await itemsOf(categoryId)).toEqual(['Shirt']);
  const sub = await add('/admin/subcategories', { categoryId, name: 'Woman' });
  await add('/admin/items', { categoryId, subCategoryId: sub.id, name: 'Dress', price: 100 });
  expect(await itemsOf(categoryId)).toEqual(['Dress', 'Shirt']); expect(await itemsOf(categoryId, sub.id)).toEqual(['Dress']);
  expect((await call('put', `/admin/subcategories/${sub.id}`, { name: 'Women' })).body.data).toMatchObject({ name: 'Women', slug: 'woman' });
  expect((await call('delete', `/admin/subcategories/${sub.id}`)).status).toBe(200);
  expect(await SubCategory.findByPk(sub.id)).toBeNull(); expect(await itemsOf(categoryId)).toEqual(['Dress', 'Shirt']);
});

test('a category in an order is deleted from every list, the order stays, and its name can be used again', async () => {
  const categoryId = made[0]; const item = await Item.findOne({ where: { categoryId, name: 'Shirt' } });
  const bill = await call('post', '/admin/pos/create-order', { customerName: 'Asha', customerPhone: '9876501234', locationId: store.id, garments: [{ itemId: item.id, name: 'Shirt', price: 40, sequence: 1 }], discount: 0, paymentMethod: 'cod', paymentMethodDetail: 'Cash', paymentStatus: 'paid' });
  expect(bill.status).toBe(201);
  const used = (await sequelize.query('SELECT 1 FROM booking_items WHERE item_id = $1', { bind: [item.id] }))[0].length; expect(used).toBeGreaterThan(0);
  expect((await call('delete', `/admin/items/${item.id}`)).status).toBe(200); expect(await itemsOf(categoryId)).toEqual(['Dress']);
  expect((await call('delete', `/admin/categories/${categoryId}`)).status).toBe(200);
  expect(await listed(categoryId)).toBeUndefined(); expect(await itemsOf(categoryId)).toEqual([]);
  expect((await sequelize.query('SELECT 1 FROM booking_items WHERE item_id = $1', { bind: [item.id] }))[0]).toHaveLength(used);
  const next = await add('/admin/categories', { name: NAME }); expect(await listed(next.id)).toBeTruthy();
  expect((await call('delete', `/admin/categories/${next.id}`)).status).toBe(200); expect(await Category.findByPk(next.id)).toBeNull(); // in no order: really gone
});

test('all items in one list, each with its category; items priced per service; an item moves to another category', async () => {
  const one = await add('/admin/categories', { name: `One ${RUN}` }); const two = await add('/admin/categories', { name: `Two ${RUN}` });
  const shirt = await add('/admin/items', { categoryId: two.id, name: `Shirt ${RUN}`, price: 5 });
  expect((await call('post', '/admin/items', { categoryId: two.id, name: `Izar ${RUN}` })).status).toBe(422);
  const izar = await add('/admin/items', { categoryId: two.id, name: `Izar ${RUN}`, servicePricesOnly: true });
  const all = async (as) => { const r = await request(app).get(`${API}/categories/all/items?limit=100&search=${RUN}`).set(as ? { Authorization: `Bearer ${token}` } : {}); expect(r.status).toBe(200); return r.body.data.items.map((x) => [x.name, x.category.name]).sort(); };
  expect(await all(true)).toEqual([[izar.name, two.name], [shirt.name, two.name]]);
  expect(await all(false)).toEqual([[shirt.name, two.name]]); // customers can't order one without a price of its own
  expect((await call('put', `/admin/items/${izar.id}`, { name: `Lungi ${RUN}`, categoryId: one.id, price: 0 })).status).toBe(200);
  expect(await all(true)).toEqual([[`Lungi ${RUN}`, one.name], [shirt.name, two.name]]);
  expect((await call('put', `/admin/items/${izar.id}`, { categoryId: crypto.randomUUID() })).status).toBe(404);
  expect((await Item.findByPk(izar.id)).servicePricesOnly).toBe(true);
});
