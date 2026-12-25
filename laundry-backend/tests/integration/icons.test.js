/**
 * Uploaded icons of items and categories: a store's own, and ours that every store can choose. This process plays both a
 * store and our own server. Runs on the database in .env (or DB_NAME); pictures go to a temporary folder.
 *
 *   npx jest tests/integration/icons.test.js --runInBand
 */
const fs = require('fs'); const os = require('os'); const path = require('path');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
Object.assign(process.env, { WEBSITE_ENABLED: '1', TRIALS_TOKEN: 'jest-trials-token', NCLEAN_SMS_URL: 'https://ours.test/api/v1', UPLOADS_DIR: DIR });
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User } = require('../../src/models');
const { Category, Item } = require('../../src/models/category.model');
const { IntegrationSetting } = require('../../src/models/billing.model');
const icons = require('../../src/services/icon.service');
const { tokenFor } = require('../../src/services/store-sms.service');

jest.setTimeout(60000);
const MINE = '/api/v1/admin/icons'; const OURS = '/api/v1/superadmin/website/icons'; const RUN = crypto.randomBytes(3).toString('hex');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const url = (bytes = PNG, type = 'png') => `data:image/${type};base64,${bytes.toString('base64')}`;
const realFetch = global.fetch; const users = []; const tokens = {}; let category; let saved; let ask;
const call = (method, at, role, body) => request(app)[method](at).set('Authorization', `Bearer ${tokens[role]}`).send(body);
const beStore = () => { Object.assign(process.env, { NCLEAN_SMS_CODE: 'FRESHWASH', NCLEAN_SMS_TOKEN: tokenFor('FRESHWASH') }); icons.forget(); };
const beOurs = () => { delete process.env.NCLEAN_SMS_CODE; delete process.env.NCLEAN_SMS_TOKEN; icons.forget(); };
const at = (p) => path.join(DIR, p.replace('/uploads/', ''));

beforeAll(async () => {
  saved = await IntegrationSetting.findOne({ where: { provider: 'shared_icons' }, raw: true }); await IntegrationSetting.destroy({ where: { provider: 'shared_icons' } });
  for (const role of ['admin', 'manager', 'superadmin']) { const u = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, isVerified: true, role, name: `Icon ${role}` }); users.push(u.id); tokens[role] = generateToken({ id: u.id, role }); }
  category = await Category.create({ name: `Icons ${RUN}`, slug: `icons-${RUN}`, icon: 'shirt' });
});
beforeEach(() => { beOurs(); global.fetch = jest.fn(async (u, o) => ask(new URL(u).pathname, o)); });
afterAll(async () => {
  global.fetch = realFetch; beOurs(); fs.rmSync(DIR, { recursive: true, force: true });
  await Item.destroy({ where: { categoryId: category.id } }); await category.destroy();
  await IntegrationSetting.destroy({ where: { provider: 'shared_icons' } }); if (saved) await IntegrationSetting.create(saved);
  await User.destroy({ where: { id: users } }); await sequelize.close();
});

test('the owner uploads an icon; what is no picture is refused', async () => {
  expect((await call('post', MINE, 'manager', { image: url() })).status).toBe(403);
  for (const image of [undefined, 'x', url(Buffer.from('<svg onload="x">')), url(PNG, 'jpeg'), url(PNG, 'svg+xml'), url(Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]))]) expect((await call('post', MINE, 'admin', { image, name: 'a' })).status).toBe(422);
  const { status, body } = await call('post', MINE, 'admin', { image: url(), name: '../../My Süit.PNG' });
  expect(status).toBe(201); expect(body.data.image).toMatch(/^\/uploads\/icons\/my-s-it-\d{13}-[0-9a-f]{8}\.png$/);
  const picture = await request(app).get(body.data.image); expect(picture.status).toBe(200); expect(picture.headers['content-type']).toBe('image/png');
  expect((await call('get', MINE, 'admin')).body.data.own).toEqual([body.data]);
});

test('an item keeps its picture until another icon is chosen, and an icon in use is not deleted', async () => {
  const icon = (await call('post', MINE, 'admin', { image: url(), name: 'suit' })).body.data;
  const made = await call('post', '/api/v1/admin/items', 'admin', { categoryId: category.id, name: 'Suit', price: 100, icon: 'shirt', imageUrl: icon.image });
  expect(made.body.data).toMatchObject({ icon: 'shirt', imageUrl: icon.image }); const item = `/api/v1/admin/items/${made.body.data.id}`;
  const save = async (body) => { const r = await call('put', item, 'admin', body); return r.status === 200 ? r.body.data.imageUrl : r.status; };
  expect(await save({ price: 120, icon: 'shirt' })).toBe(icon.image); // an older app, which knows no pictures
  expect((await call('delete', `${MINE}/${icon.id}`, 'admin')).status).toBe(409);
  for (const imageUrl of ['javascript:alert(1)', '/uploads/../.env', '/etc/passwd', 'x'.repeat(300), { a: 1 }]) expect(await save({ imageUrl })).toBe(422);
  expect((await call('get', `/api/v1/categories/${category.id}/items`, 'admin')).body.data.items[0].imageUrl).toBe(icon.image);
  expect(await save({ icon: 'saree' })).toBeNull(); // an older app chose another icon
  expect(await save({ imageUrl: icon.image })).toBe(icon.image); expect(await save({ icon: 'saree', imageUrl: null })).toBeNull();
  const cat = (body) => call('put', `/api/v1/admin/categories/${category.id}`, 'admin', { name: category.name, slug: category.slug, ...body });
  expect((await cat({ imageUrl: icon.image })).body.data.imageUrl).toBe(icon.image); expect((await call('delete', `${MINE}/${icon.id}`, 'admin')).status).toBe(409);
  expect((await cat({ imageUrl: '' })).body.data.imageUrl).toBeNull();
  expect((await call('delete', `${MINE}/${icon.id}`, 'admin')).status).toBe(200); expect(fs.existsSync(at(icon.image))).toBe(false);
  for (const id of [icon.id, '..%2f..%2f.env', 'x']) expect((await call('delete', `${MINE}/${id}`, 'admin')).status).toBe(404);
});

test('our Super Admin adds icons for every store', async () => {
  expect((await call('post', OURS, 'admin', { image: url(), name: 'x' })).status).toBe(403);
  for (const name of ['', ' ', 'x'.repeat(41)]) expect((await call('post', OURS, 'superadmin', { image: url(), name })).status).toBe(422);
  const a = (await call('post', OURS, 'superadmin', { image: url(), name: 'School  uniform' })).body.data; const b = (await call('post', OURS, 'superadmin', { image: url(), name: 'كندورة' })).body.data;
  expect(a).toEqual({ id: expect.stringMatching(/^school-uniform-/), name: 'School uniform', image: `/uploads/shared-icons/${a.id}` }); expect(b.id).toMatch(/^icon-/);
  expect((await call('put', `${OURS}/${b.id}`, 'superadmin', { name: 'Kandura' })).body.data.name).toBe('Kandura'); expect((await call('put', `${OURS}/none.png`, 'superadmin', { name: 'x' })).status).toBe(404);
  expect((await call('get', MINE, 'admin')).body.data.shared.map((i) => i.name)).toEqual(['Kandura', 'School uniform']); // this server's own store
  expect((await call('delete', `${OURS}/${b.id}`, 'superadmin')).status).toBe(200); expect(fs.existsSync(at(b.image))).toBe(true); // one that uses it keeps it
  expect((await call('get', OURS, 'superadmin')).body.data).toEqual([a]);
  // Only a store's own token opens it
  const store = (what, token, body) => request(app).post(`/api/v1/store-icons/${what}`).set('Authorization', `Bearer ${token}`).send({ code: 'FRESHWASH', ...body });
  expect((await store('list', 'wrong')).status).toBe(401); expect((await store('list', tokenFor('FRESHWASH'))).body.data).toEqual([a]);
  expect((await store('file', tokenFor('FRESHWASH'), { id: a.id })).body.data).toEqual({ data: PNG.toString('base64') });
  for (const id of [b.id, '../../.env', undefined]) expect((await store('file', tokenFor('FRESHWASH'), { id })).status).toBe(404);
});

test('a store copies our icons once, and works without our server', async () => {
  beStore(); const asked = []; const id = `coat-${RUN}.png`; let list = [{ id, name: 'Coat' }, { id: '../evil.png', name: 'x' }, { id: 'broken.png', name: 'Broken' }]; let up = true;
  ask = async (p, o) => {
    if (!up) throw new Error('down');
    expect(o.headers.Authorization).toBe(`Bearer ${tokenFor('FRESHWASH')}`); const body = JSON.parse(o.body); asked.push(p.split('/').pop() + (body.id || ''));
    const data = p.endsWith('/list') ? list : { data: (body.id === id ? PNG : Buffer.from('<html>')).toString('base64') };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const shared = async () => (await call('get', MINE, 'admin')).body.data.shared;
  const [one, two] = await Promise.all([shared(), shared()]);
  expect(one).toEqual([{ id, name: 'Coat', image: `/uploads/shared-icons/${id}` }]); expect(two).toEqual(one);
  expect(asked.sort()).toEqual(['filebroken.png', `file${id}`, 'list']); expect(fs.readFileSync(at(one[0].image)).equals(PNG)).toBe(true); expect(fs.existsSync(path.join(DIR, 'evil.png'))).toBe(false);
  list = [list[0]]; icons.forget(); asked.length = 0; expect(await shared()).toEqual(one); expect(asked).toEqual(['list']); // already here
  up = false; expect(await shared()).toEqual(one); icons.forget();
  const { status, body } = await call('get', MINE, 'admin'); expect(status).toBe(200); expect(body.data.shared).toEqual([]);
  up = true; icons.forget(); expect(await shared()).toEqual(one);
});
