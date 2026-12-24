/**
 * Our own website: pages with drafts, settings, the trial sign-up by email code, and the Super Admin side.
 * Runs on the database in .env (or DB_NAME); everything it makes is deleted afterwards.
 *
 *   npx jest tests/integration/website.test.js --runInBand
 */
process.env.WEBSITE_ENABLED = '1';
process.env.WEBSITE_URL = 'https://ncleanpos.test';
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User } = require('../../src/models');
const { WebsitePage, WebsiteSettings, WebsiteAccount, WebsitePending } = require('../../src/models/website.model');
const mail = require('../../src/services/website-mail.service');
const website = require('../../src/services/website.service');

jest.setTimeout(60000);
const RUN = crypto.randomBytes(3).toString('hex');
const API = '/api/v1/website';
const ADMIN = '/api/v1/superadmin/website';
const users = [];
const tokens = {};
const codes = {};
let savedPages; let savedSettings;

const as = (role, method, path, body) => request(app)[method](ADMIN + path).set('Authorization', `Bearer ${tokens[role]}`).send(body);
const boss = (method, path, body) => as('superadmin', method, path, body);
const email = (n) => `site-${RUN}-${n}@test.local`;
const form = (n, more) => ({ name: 'Omar Khalid', laundry: 'Fresh Wash', country: 'AE', region: 'Dubai', phone: '050 123 4567', email: email(n), password: 'Trial-pass-1', terms: true, ...more });
const cookieOf = (res) => res.headers['set-cookie'][0].split(';')[0];
const signUp = async (n, more) => {
  const res = await request(app).post(`${API}/signup`).send(form(n, more));
  expect(res.status).toBe(201);
  const done = await request(app).post(`${API}/verify`).send({ id: res.body.data.id, code: codes[email(n)] });
  expect(done.status).toBe(200);
  return cookieOf(done);
};

beforeAll(async () => {
  jest.spyOn(mail, 'sendCode').mockImplementation(async ({ to, code }) => { codes[to] = code; });
  savedPages = await WebsitePage.findAll({ raw: true }); savedSettings = await WebsiteSettings.findAll({ raw: true });
  await WebsitePage.destroy({ where: {} }); await WebsiteSettings.destroy({ where: {} });
  for (const role of ['superadmin', 'admin']) {
    const u = await User.create({ name: `Site ${role}`, phone: `9${crypto.randomInt(100000000, 999999999)}`, email: `site-${role}-${RUN}@test.local`, role, isVerified: true });
    users.push(u.id); tokens[role] = generateToken({ id: u.id, role });
  }
});
afterAll(async () => {
  await WebsitePage.destroy({ where: {} }); await WebsiteSettings.destroy({ where: {} });
  await WebsitePage.bulkCreate(savedPages); await WebsiteSettings.bulkCreate(savedSettings);
  const { Op } = require('sequelize');
  await WebsiteAccount.destroy({ where: { email: { [Op.like]: `site-${RUN}-%` } } });
  await WebsitePending.destroy({ where: { email: { [Op.like]: `site-${RUN}-%` } } });
  await User.destroy({ where: { id: users } });
  await sequelize.close();
});

describe('Pages', () => {
  test('the first pages are put in once, and an edited one is never touched again', async () => {
    const added = await website.addMissing();
    expect(added).toEqual(expect.arrayContaining(['/', '/uae', '/uae/ar', '/blog/choose-laundry-software', 'menus and settings']));
    expect(await website.addMissing()).toEqual([]);
  });

  test('the website gets its menus, plans and the list of pages, without their blocks', async () => {
    const { data } = (await request(app).get(`${API}/site`)).body;
    expect(data.url).toBe('https://ncleanpos.test');
    expect(data.settings.uae.trialHref).toBe('/uae/signup');
    expect(data.countries.AE.dial).toBe('971');
    const post = data.pages.find((p) => p.path === '/blog/choose-laundry-software');
    expect(post).toMatchObject({ kind: 'post', category: 'Running a shop', noindex: false });
    expect(post.blocks).toBeUndefined();
    expect(data.pages.find((p) => p.path === '/login').noindex).toBe(true);
  });

  test('a change is a draft until it is published; the preview shows it before', async () => {
    const home = (await boss('get', '/pages')).body.data.find((p) => p.path === '/');
    const page = (await boss('get', `/pages/${home.id}`)).body.data;
    const draft = structuredClone(page.draft);
    draft.blocks[0].heading = 'A new heading';
    const saved = await boss('put', `/pages/${page.id}`, { version: page.version, draft });
    expect(saved.body.data).toMatchObject({ changed: true, published: true });
    const heading = async (q) => (await request(app).get(`${API}/page`).query(q)).body.data.doc.blocks[0].heading;
    expect(await heading({ path: '/' })).toBe('Laundry management software for shops worldwide');
    const token = new URL(saved.body.data.previewPath, 'https://x').searchParams.get('preview');
    expect(await heading({ path: '/', preview: token })).toBe('A new heading');
    expect((await request(app).get(`${API}/page`).query({ path: '/', preview: `${token}x` })).status).toBe(404);
    // An editor left open since before that save is refused
    expect((await boss('put', `/pages/${page.id}`, { version: page.version, draft })).status).toBe(409);
    expect((await boss('post', `/pages/${page.id}/publish`)).body.data.changed).toBe(false);
    expect(await heading({ path: '/' })).toBe('A new heading');
  });

  test('pages the website needs stay; a new page is made, moved, taken off and deleted', async () => {
    const home = (await boss('get', '/pages')).body.data.find((p) => p.path === '/');
    expect((await boss('delete', `/pages/${home.id}`)).status).toBe(422);
    expect((await boss('post', `/pages/${home.id}/unpublish`)).status).toBe(422);

    const made = (await boss('post', '/pages', { kind: 'page', site: 'uae', path: `/uae/abu-dhabi-${RUN}`, title: 'Abu Dhabi' })).body.data;
    expect(made.published).toBe(false);
    expect((await request(app).get(`${API}/page`).query({ path: made.path })).status).toBe(404);
    expect((await boss('post', `/pages/${made.id}/publish`)).status).toBe(422); // empty
    const draft = { ...made.draft, blocks: [{ type: 'cta', heading: 'Hello', primaryHref: '/uae/signup', extra: 'x' }] };
    let page = (await boss('put', `/pages/${made.id}`, { version: made.version, draft })).body.data;
    expect(page.draft.blocks[0].extra).toBeUndefined();
    page = (await boss('post', `/pages/${made.id}/publish`)).body.data;
    page = (await boss('put', `/pages/${made.id}`, { version: page.version, draft, path: `/uae/abu-dhabi-laundry-${RUN}` })).body.data;
    // The old address leads to the new one
    expect((await request(app).get(`${API}/page`).query({ path: made.path })).body.data).toEqual({ redirect: page.path });
    expect((await boss('post', '/pages', { path: page.path, title: 'Twice' })).status).toBe(409);
    expect((await boss('post', `/pages/${made.id}/unpublish`)).body.data.published).toBe(false);
    expect((await boss('delete', `/pages/${made.id}`)).status).toBe(200);
  });

  test('the editor gets an example of each block, and a hidden block never leaves the server', async () => {
    const all = (await boss('get', '')).body.data.samples;
    expect(Object.keys(all).sort()).toEqual(['global', 'uae', 'uae-ar']);
    for (const [type, block] of Object.entries(all.global)) expect(block).toMatchObject({ type, anchor: '', hidden: false });
    const live = (await request(app).get(`${API}/page?path=/`)).body.data.doc.blocks;
    const { body } = await boss('get', '/pages'); const home = (body.data.pages || body.data).find((p) => p.path === '/');
    const page = (await boss('get', `/pages/${home.id}`)).body.data;
    const blocks = page.draft.blocks.map((b, i) => (i ? b : { ...b, hidden: true }));
    expect((await boss('put', `/pages/${home.id}`, { ...page, draft: { ...page.draft, blocks } })).status).toBe(200);
    expect((await boss('post', `/pages/${home.id}/publish`)).status).toBe(200);
    expect((await request(app).get(`${API}/page?path=/`)).body.data.doc.blocks).toHaveLength(live.length - 1);
  });

  test('unsafe links, unknown blocks and addresses of the website itself are refused', async () => {
    const page = (await boss('post', '/pages', { path: `/safe-${RUN}`, title: 'Safe' })).body.data;
    const put = (blocks) => boss('put', `/pages/${page.id}`, { version: page.version, draft: { ...page.draft, blocks } });
    for (const href of ['javascript:alert(1)', '//evil.example', 'data:text/html,x']) expect((await put([{ type: 'cta', primaryHref: href }])).status).toBe(422);
    expect((await put([{ type: 'imageText', image: '/uploads/../.env' }])).status).toBe(422);
    expect((await put([{ type: 'constructor' }])).status).toBe(422);
    for (const path of ['/dashboard', '/api/x', '/a b', '/sitemap.xml']) expect((await boss('post', '/pages', { path, title: 'X' })).status).toBe(422);
    await boss('delete', `/pages/${page.id}`);
  });

  test('only the Super Admin gets in, and nothing is there on a client\'s server', async () => {
    expect((await request(app).get(ADMIN)).status).toBe(401);
    expect((await as('admin', 'get', '/pages')).status).toBe(403);
    process.env.WEBSITE_ENABLED = '';
    try {
      expect((await boss('get', '')).body.data).toEqual({ enabled: false });
      expect((await boss('get', '/accounts')).status).toBe(404);
      expect((await request(app).get(`${API}/site`)).status).toBe(404);
      expect((await request(app).post(`${API}/signup`).send(form('off'))).status).toBe(404);
    } finally { process.env.WEBSITE_ENABLED = '1'; }
  });
});

describe('Trial accounts', () => {
  test('sign up, verify, and the workspace is kept', async () => {
    const res = await request(app).post(`${API}/signup`).send(form('a'));
    expect(res.body.data.email).toBe(email('a'));
    expect(JSON.stringify(res.body)).not.toContain(codes[email('a')]);
    expect(await WebsiteAccount.count({ where: { email: email('a') } })).toBe(0); // not before the code
    const done = await request(app).post(`${API}/verify`).send({ id: res.body.data.id, code: codes[email('a')] });
    expect(done.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
    expect(done.headers['set-cookie'][0]).toMatch(/Secure/i);
    expect(done.body.data).toMatchObject({ phone: '+971501234567', region: 'Dubai', trial: { daysLeft: 7, ended: false } });
    expect(JSON.stringify(done.body)).not.toMatch(/\$2[aby]\$/);
    const cookie = cookieOf(done);
    const workspace = { prices: [{ name: 'Shirt', price: 6 }], partners: [], orders: [{ id: 'NC-1001', customer: 'Sara', items: [{ name: 'Shirt', qty: 2, price: 6 }], stage: 9 }], junk: 1 };
    await request(app).put(`${API}/me/workspace`).set('Cookie', cookie).send(workspace);
    const me = (await request(app).get(`${API}/me`).set('Cookie', cookie)).body.data;
    expect(me.workspace.orders[0]).toMatchObject({ id: 'NC-1001', stage: 4 });
    expect(me.workspace.junk).toBeUndefined();
    await request(app).post(`${API}/logout`).set('Cookie', cookie);
    expect((await request(app).get(`${API}/me`).set('Cookie', cookie)).status).toBe(401);
  });

  test('a wrong code is counted: after five the right one no longer works', async () => {
    const { id } = (await request(app).post(`${API}/signup`).send(form('b'))).body.data;
    const right = codes[email('b')]; const wrong = right === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i += 1) expect((await request(app).post(`${API}/verify`).send({ id, code: wrong })).status).toBe(422);
    expect((await request(app).post(`${API}/verify`).send({ id, code: right })).status).toBe(410);
    expect((await request(app).post(`${API}/resend`).send({ id })).status).toBe(429); // just sent
  });

  test('a code opens only the sign-up it was sent for', async () => {
    const mine = (await request(app).post(`${API}/signup`).send(form('c'))).body.data;
    const myCode = codes[email('c')];
    const theirs = (await request(app).post(`${API}/signup`).send(form('c', { password: 'Someone-else-1' }))).body.data;
    if (codes[email('c')] !== myCode) expect((await request(app).post(`${API}/verify`).send({ id: theirs.id, code: myCode })).status).toBe(422);
    expect((await request(app).post(`${API}/verify`).send({ id: mine.id, code: myCode })).status).toBe(200);
    expect((await request(app).post(`${API}/login`).send({ email: email('c'), password: 'Someone-else-1' })).status).toBe(401);
  });

  test.each([
    ['phone', { phone: '12' }], ['email', { email: 'nope' }], ['password', { password: 'short' }], ['country', { country: 'ZZ' }], ['region', { region: 'Paris' }], ['terms', { terms: false }], ['laundry', { laundry: ' ' }],
  ])('a wrong %s is refused', async (_, more) => { expect((await request(app).post(`${API}/signup`).send(form('d', more))).status).toBe(422); });

  test('log in, a used email, and a new password signs the other devices out', async () => {
    const cookie = await signUp('e', { country: 'IN', region: '', phone: '98765 43210' });
    expect((await request(app).post(`${API}/signup`).send(form('e'))).status).toBe(409);
    const second = await request(app).post(`${API}/login`).send({ email: email('e').toUpperCase(), password: 'Trial-pass-1' });
    expect(second.status).toBe(200);
    expect((await request(app).post(`${API}/login`).send({ email: email('e'), password: 'wrong-pass' })).status).toBe(401);

    delete codes[email('e')];
    const ask = await request(app).post(`${API}/password/forgot`).send({ email: email('e') });
    const unknown = await request(app).post(`${API}/password/forgot`).send({ email: email('nobody') });
    expect([unknown.status, Object.keys(unknown.body.data)]).toEqual([ask.status, Object.keys(ask.body.data)]);
    for (let i = 0; i < 50 && !codes[email('e')]; i += 1) await new Promise((r) => { setTimeout(r, 40); });
    const reset = await request(app).post(`${API}/password/reset`).send({ id: ask.body.data.id, code: codes[email('e')], password: 'Another-pass-2' });
    expect(reset.status).toBe(200);
    expect((await request(app).get(`${API}/me`).set('Cookie', cookie)).status).toBe(401);
    expect((await request(app).get(`${API}/me`).set('Cookie', cookieOf(reset))).status).toBe(200);
  });

  test('a trial opens a store of its own; one that is paid for opens instead', async () => {
    const cookie = await signUp('g');
    const me = async () => (await request(app).get(`${API}/me`).set('Cookie', cookie)).body.data;
    const open = () => request(app).post(`${API}/me/store`).set('Cookie', cookie).send({});
    expect((await me()).storeOpens).toBe(false); expect((await open()).status).toBe(404); // trial stores are not set up
    expect((await request(app).post(`${API}/me/store`).send({})).status).toBe(401);

    process.env.TRIALS_URL = 'http://trials.test'; process.env.TRIALS_TOKEN = 'token'; const realFetch = global.fetch;
    const answer = (status, data) => { global.fetch = jest.fn(async () => ({ ok: status < 400, status, json: async () => ({ data }) })); };
    try {
      answer(200, { ticket: 'pass' });
      const [one, two] = await Promise.all([open(), open()]);
      expect(one.body.data.url).toMatch(/\/login\?code=T[A-HJ-NP-Z2-9]{8}&lang=\w\w#ticket=pass$/); expect(two.body.data.url).toBe(one.body.data.url);
      const [url, { headers, body }] = global.fetch.mock.calls[0]; const sent = JSON.parse(body);
      expect(url).toBe('http://trials.test/open'); expect(headers.Authorization).toBe('Bearer token'); expect(sent).toMatchObject({ code: (await me()).trialCode, country: 'AE', email: email('g') }); expect(sent.passwordHash).toMatch(/^\$2/);

      const { accounts: [row] } = (await boss('get', `/accounts?search=${sent.code}`)).body.data; expect(row.email).toBe(email('g'));
      answer(200, { done: true }); await boss('patch', `/accounts/${row.id}`, { addDays: 7 });
      expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toMatchObject({ code: sent.code, active: true });
      answer(500, null); expect((await open()).status).toBe(503);

      await WebsiteAccount.update({ trialEndsAt: new Date(Date.now() - 1000) }, { where: { id: row.id } });
      expect((await me()).storeOpens).toBe(false); expect((await open()).status).toBe(402);
      await boss('patch', `/accounts/${row.id}`, { companyCode: 'FRESHWASH' });
      expect((await open()).body.data.url).toMatch(/\/login\?code=FRESHWASH$/);
      answer(500, null); expect((await boss('patch', `/accounts/${row.id}`, { isActive: false })).status).toBe(503); expect((await request(app).get(`${API}/me`).set('Cookie', cookie)).status).toBe(401);
    } finally { global.fetch = realFetch; delete process.env.TRIALS_URL; delete process.env.TRIALS_TOKEN; }
  });

  test('the one-time pass works in a trial store only, and once', async () => {
    const jwt = require('jsonwebtoken'); const { JWT_SECRET } = require('../../src/config/env');
    const pass = (key, more) => jwt.sign({ use: 'trial-login', jti: crypto.randomUUID(), ...more }, key, { expiresIn: 180 });
    const enter = (ticket) => request(app).post('/api/v1/admin/trial-login').send({ ticket });
    const good = pass(`${JWT_SECRET}.trial-login`);
    expect((await enter(good)).status).toBe(404);
    process.env.TRIAL_STORE = '1';
    try {
      expect((await enter(pass(JWT_SECRET))).status).toBe(401); expect((await enter(tokens.admin)).status).toBe(401); expect((await enter(pass(`${JWT_SECRET}.trial-login`, { use: 'x' }))).status).toBe(401);
      const done = await enter(good); expect(done.status).toBe(200); expect(done.body.data.user.role).toBe('admin'); expect((await enter(good)).status).toBe(401);
      expect((await request(app).get('/api/v1/admin/me').set('Authorization', `Bearer ${good}`)).status).toBe(401);
    } finally { delete process.env.TRIAL_STORE; }
  });

  test('the Super Admin sees sign-ups, gives the Company Code, adds days and switches one off', async () => {
    const cookie = await signUp('f');
    const me = () => request(app).get(`${API}/me`).set('Cookie', cookie);
    await request(app).post(`${API}/me/plan`).set('Cookie', cookie).send({ period: 'yearly' });
    const { accounts: [row] } = (await boss('get', `/accounts?search=${email('f')}`)).body.data;
    expect(row).toMatchObject({ planAsked: 'yearly', countryName: 'United Arab Emirates' });
    expect(JSON.stringify(row)).not.toMatch(/\$2[aby]\$/);
    expect((await boss('patch', `/accounts/${row.id}`, { companyCode: 'a b' })).status).toBe(422);
    await boss('patch', `/accounts/${row.id}`, { companyCode: 'freshwash', note: 'Called' });
    expect((await me()).body.data.companyCode).toBe('FRESHWASH');
    expect(JSON.stringify((await me()).body)).not.toContain('Called');

    await WebsiteAccount.update({ trialEndsAt: new Date(Date.now() - 1000) }, { where: { id: row.id } });
    expect((await me()).body.data.trial.ended).toBe(true);
    expect((await request(app).put(`${API}/me/workspace`).set('Cookie', cookie).send({})).status).toBe(402);
    await boss('patch', `/accounts/${row.id}`, { addDays: 7 });
    expect((await me()).body.data.trial.daysLeft).toBe(7);
    await boss('patch', `/accounts/${row.id}`, { isActive: false });
    expect((await me()).status).toBe(401);
    expect((await request(app).post(`${API}/login`).send({ email: email('f'), password: 'Trial-pass-1' })).status).toBe(403);
  });
});
