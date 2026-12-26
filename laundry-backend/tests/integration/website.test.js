/**
 * Our own website: pages with drafts, settings, the trial sign-up by email code, and the Super Admin side.
 * Runs on the database in .env (or DB_NAME); everything it makes is deleted afterwards.
 *
 *   npx jest tests/integration/website.test.js --runInBand
 */
process.env.WEBSITE_ENABLED = '1';
process.env.WEBSITE_URL = 'https://ncleanpos.test';
process.env.WEBSITE_TRIALS = '1'; // closed on our own server; the accounts it made still work
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User } = require('../../src/models');
const { WebsitePage, WebsiteSettings, WebsiteAccount, WebsiteDeletion, WebsiteDemo, WebsitePending } = require('../../src/models/website.model');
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
    const u = await User.create({ name: `Site ${role}`, phone: `9${crypto.randomInt(100000000, 999999999)}`, email: `site-${role}-${RUN}@test.local`, role, isVerified: true, password: `$2a$12$${'x'.repeat(53)}` });
    users.push(u.id); tokens[role] = generateToken({ id: u.id, role });
  }
});
afterAll(async () => {
  await WebsitePage.destroy({ where: {} }); await WebsiteSettings.destroy({ where: {} });
  await WebsitePage.bulkCreate(savedPages); await WebsiteSettings.bulkCreate(savedSettings);
  const { Op } = require('sequelize');
  await WebsiteAccount.destroy({ where: { email: { [Op.like]: `site-${RUN}-%` } } });
  await WebsitePending.destroy({ where: { email: { [Op.like]: `site-${RUN}-%` } } });
  await WebsiteDemo.destroy({ where: { laundry: { [Op.like]: `%${RUN}%` } } });
  await WebsiteDeletion.destroy({ where: { laundry: { [Op.like]: `%${RUN}%` } } });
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
    expect(data.settings.uae.trialHref).toBe('/uae/demo');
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
      expect((await boss('get', '')).body.data).toEqual({ enabled: false, centralSms: false });
      expect((await boss('get', '/accounts')).status).toBe(404);
      expect((await request(app).get(`${API}/site`)).status).toBe(404);
      expect((await request(app).post(`${API}/signup`).send(form('off'))).status).toBe(404);
    } finally { process.env.WEBSITE_ENABLED = '1'; }
  });
});

describe('From the free trial to a demo', () => {
  test('texts of ours change, a changed one stays and is listed, and the old addresses lead to the form', async () => {
    const pages = await WebsitePage.findAll({ raw: true }); const settings = await WebsiteSettings.findAll({ raw: true });
    try {
      // The website as it was before
      const { TEXTS } = require('../../scripts/website-content/trial-to-demo');
      expect(new Set(TEXTS.map(([a]) => a)).size).toBe(TEXTS.length);
      await WebsitePage.destroy({ where: { path: ['/demo', '/uae/demo'] } });
      const signup = (heading) => ({ title: 'Sign up, Global', seo: { title: 'Start your free trial | NClean' }, blocks: [{ type: 'signup', heading, text: 'No credit card needed.' }] });
      const { cleanDoc } = require('../../src/config/website-blocks');
      await WebsitePage.create({ path: '/signup', site: 'global', kind: 'page', locked: true, translationKey: 'signup', draft: cleanDoc('page', signup('Start your 7-day free trial')), live: cleanDoc('page', signup('Start your 7-day free trial')) });
      await WebsitePage.create({ path: '/uae/signup', site: 'uae', kind: 'page', locked: true, translationKey: 'signup', draft: cleanDoc('page', signup('My own free trial words')), live: cleanDoc('page', signup('Start your 7-day free trial')) });
      const s = await website.readSettings(); s.global.trialLabel = 'Start free trial'; s.global.trialHref = '/signup'; await website.saveSettings(s);

      const { changed, left } = await website.trialToDemo();
      expect(changed.sort()).toEqual(['/demo', '/uae/demo', 'menus and settings']);
      expect(left).toEqual([['/uae/demo', 'My own free trial words']]);
      expect((await website.readSettings()).global).toMatchObject({ trialLabel: 'See the demo', trialHref: '/demo' });
      expect((await request(app).get(`${API}/page?path=/signup`)).body.data).toEqual({ redirect: '/demo' });
      const page = (await request(app).get(`${API}/page?path=/demo`)).body.data;
      expect(page).toMatchObject({ key: 'demo', doc: { seo: { title: 'See the demo | NClean' }, blocks: [{ type: 'demo', heading: 'See the demo', doneTitle: 'Thank you. We will call you.' }] } });
      expect((await website.trialToDemo()).changed).toEqual([]);
      // The first wording for the demo is brought up to date as well
      const later = await website.readSettings(); later.global.trialLabel = 'Book a demo'; await website.saveSettings(later);
      expect((await website.trialToDemo()).changed).toEqual(['menus and settings']);
      expect((await website.readSettings()).global.trialLabel).toBe('See the demo');
      // The Company Code became the Store Code; the login pages say so in all three languages
      const { toDemo } = require('../../scripts/website-content/trial-to-demo');
      const { PAGES } = require('../../scripts/website-content/pages');
      const now = PAGES.filter((p) => /\/login$/.test(p.path)).map((p) => p.doc.seo.description);
      expect(now).toHaveLength(3);
      const before = now.map((text) => text.replace('Store Code', 'Company Code').replace('رمز المتجر', 'رمز الشركة'));
      before.forEach((text, i) => expect(text).not.toBe(now[i]));
      expect(toDemo(before)).toEqual(now);
      expect(await website.addMissing()).toEqual([]); // nothing twice
    } finally {
      await WebsitePage.destroy({ where: {} }); await WebsiteSettings.destroy({ where: {} });
      await WebsitePage.bulkCreate(pages); await WebsiteSettings.bulkCreate(settings);
    }
  });
});

describe('Demo requests', () => {
  const phone = `98${crypto.randomInt(10000000, 99999999)}`;
  const fields = (n, more) => ({ name: 'Asha Rao', laundry: `Fresh ${RUN}`, country: 'IN', city: 'Pune', phone, email: email(n), stores: '2-3', orders: '20-50', starts: 'now', ...more });
  // Each visitor from an address of their own, or the tests run into the limits for one
  const post = (path, body, from = `203.0.113.${crypto.randomInt(1, 250)}`) => request(app).post(API + path).set('X-Forwarded-For', from).send(body);
  const ask = (n, more) => post('/demo', fields(n, more));
  const confirm = async (n, more) => { const res = await ask(n, more); expect(res.status).toBe(201); return (await post('/demo/verify', { id: res.body.data.id, code: codes[email(n)] })).body.data.key; };
  const list = async (query = {}) => (await boss('get', `/demos?${new URLSearchParams({ search: RUN, ...query })}`)).body.data;

  test('only a confirmed email comes into the list; the same person again stays one line', async () => {
    const tell = jest.spyOn(mail, 'tellUs').mockResolvedValue();
    const res = await ask('d1');
    expect(res.status).toBe(201); expect(res.body.data).toEqual({ id: expect.any(String), email: email('d1') });
    expect((await list()).demos).toEqual([]);
    const code = codes[email('d1')]; const wrong = code === '000000' ? '111111' : '000000';
    expect((await post('/demo/verify', { id: res.body.data.id, code: wrong })).status).toBe(422);
    expect((await post('/verify', { id: res.body.data.id, code })).status).toBe(410); // not good for a trial
    expect((await list()).demos).toEqual([]);
    expect((await post('/demo/verify', { id: res.body.data.id, code })).body.data.key).toBeTruthy();
    expect((await post('/demo/verify', { id: res.body.data.id, code })).status).toBe(410); // once
    await confirm('d1', { city: 'Mumbai' });
    await confirm('d2', { laundry: `Late ${RUN}`, country: 'AE', region: 'Dubai', city: '', phone: '050 765 4321', starts: 'later', language: 'ar' });
    const { demos, counts } = await list({ status: 'new' });
    expect(demos.map((d) => [d.laundry, d.city, d.phone.slice(0, 3), d.email, d.startsText, d.opens])).toEqual([[`Fresh ${RUN}`, 'Mumbai', '+91', email('d1'), 'Wants to start this month', 0], [`Late ${RUN}`, 'Dubai', '+97', email('d2'), 'Only looking for now', 0]]); // the soonest first
    expect(counts).toEqual({ new: 2, called: 0, demo: 0, won: 0, lost: 0 });
    await new Promise((r) => { setTimeout(r, 100); });
    expect(tell).toHaveBeenCalledTimes(2); expect(tell.mock.calls[0][1]).toBe(`Demo request: Fresh ${RUN}`); expect(tell.mock.calls[0][2]).toContain(email('d1')); tell.mockRestore();
  });

  test('five wrong codes end it, and a robot gets no email', async () => {
    const { id } = (await ask('d3')).body.data; const code = codes[email('d3')]; const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) expect((await post('/demo/verify', { id, code: wrong })).status).toBe(422);
    expect((await post('/demo/verify', { id, code })).status).toBe(410);
    const robot = await ask('robot', { website: 'http://spam.test' });
    expect(robot.status).toBe(201); expect(robot.body.data.id).toBeTruthy(); expect(codes[email('robot')]).toBeUndefined();
  });

  test.each([['name', { name: ' ' }], ['laundry', { laundry: '' }], ['city', { city: '' }], ['empty phone', { phone: '' }], ['phone', { phone: '12' }], ['email', { email: 'x@y' }], ['empty email', { email: '' }], ['country', { country: 'constructor' }], ['Emirate', { country: 'AE', phone: '0501234567' }], ['stores', { stores: 'toString' }], ['orders', { orders: '' }], ['starts', { starts: null }]])(
    'a wrong %s is refused', async (_, more) => { expect((await ask('bad', more)).status).toBe(422); expect(codes[email('bad')]).toBeUndefined(); },
  );

  test('the demo opens only with the key from the code; the UAE sees its own store', async () => {
    process.env.TRIALS_URL = 'http://trials.test'; process.env.TRIALS_TOKEN = 'token'; const realFetch = global.fetch;
    try {
      global.fetch = jest.fn(async (url, { body }) => ({ ok: true, status: 200, json: async () => ({ data: { code: JSON.parse(body).country === 'AE' ? 'DEMOAE' : 'DEMOIN', ticket: 'pass' } }) }));
      for (const key of [undefined, 'x', tokens.superadmin]) expect((await post('/demo/open', { key })).status).toBe(401);
      expect(global.fetch).not.toHaveBeenCalled();
      const key = await confirm('d1');
      global.fetch.mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => ({ data: { making: true } }) }));
      expect((await post('/demo/open', { key })).body.data).toEqual({ making: true }); // not counted as opened
      expect((await post('/demo/open', { key })).body.data.url).toMatch(/\/login\?code=DEMOIN&lang=en#ticket=pass$/);
      await post('/demo/open', { key });
      expect((await post('/demo/open', { key: await confirm('d2', { laundry: `Late ${RUN}`, country: 'AE', region: 'Dubai', phone: '0507654321', language: 'ar' }) })).body.data.url).toMatch(/code=DEMOAE&lang=ar#ticket=pass$/);
      expect((await list({ search: email('d1') })).demos[0]).toMatchObject({ opens: 2, openedAt: expect.any(String) });
      // Another country sees India's
      await post('/demo/open', { key: await confirm('d4', { laundry: `Kenya ${RUN}`, country: 'KE', city: 'Nairobi', phone: '712345678' }) });
      expect(JSON.parse(global.fetch.mock.calls.at(-1)[1].body)).toEqual({ do: 'visit', country: 'IN' });
      await boss('delete', `/demos/${(await list({ search: 'Kenya' })).demos[0].id}`);
      expect((await boss('patch', `/demos/${(await list({ search: email('d2') })).demos[0].id}`, { status: 'lost' })).status).toBe(200);
      await confirm('d2', { laundry: `Late ${RUN}` }); expect((await list({ search: email('d2') })).demos[0].status).toBe('new'); // back again
    } finally { global.fetch = realFetch; delete process.env.TRIALS_URL; delete process.env.TRIALS_TOKEN; }
  });

  test('our team moves it along, notes and deletes it; nobody else sees it', async () => {
    const [d] = (await list({ status: 'new' })).demos;
    expect((await as('admin', 'get', '/demos')).status).toBe(403);
    expect((await boss('patch', `/demos/${d.id}`, { status: 'sold' })).status).toBe(422);
    const called = (await boss('patch', `/demos/${d.id}`, { status: 'called', note: 'Friday 4 pm' })).body.data;
    expect(called).toMatchObject({ status: 'called', note: 'Friday 4 pm' });
    expect((await list()).counts).toMatchObject({ new: 1, called: 1 });
    expect((await list({ status: 'called' })).demos).toHaveLength(1);
    expect((await boss('delete', `/demos/${d.id}`)).status).toBe(200);
    expect((await boss('patch', `/demos/${d.id}`, { note: 'x' })).status).toBe(404);
  });

  test('the demo store is opened and reset from the Super Admin only', async () => {
    expect((await boss('get', '/demo-store')).body.data).toEqual({ ready: false });
    expect((await boss('post', '/demo-store/open')).status).toBe(404);
    process.env.TRIALS_URL = 'http://trials.test'; process.env.TRIALS_TOKEN = 'token'; const realFetch = global.fetch;
    try {
      global.fetch = jest.fn(async (url, { body }) => ({ ok: true, status: 200, json: async () => ({ data: JSON.parse(body).do === 'open' ? { ticket: 'pass' } : { made: true, making: JSON.parse(body).do === 'reset' } }) }));
      expect((await as('admin', 'post', '/demo-store/reset', { country: 'AE' })).status).toBe(403); expect(global.fetch).not.toHaveBeenCalled();
      expect((await boss('post', '/demo-store/open')).body.data.url).toMatch(/\/login\?code=DEMO#ticket=pass$/);
      expect((await boss('post', '/demo-store/reset', { country: 'US' })).status).toBe(422);
      expect((await boss('post', '/demo-store/reset', { country: 'AE' })).body.data).toEqual({ ready: true, made: true, making: true });
      expect(JSON.parse(global.fetch.mock.calls.at(-1)[1].body)).toEqual({ do: 'reset', country: 'AE' });
    } finally { global.fetch = realFetch; delete process.env.TRIALS_URL; delete process.env.TRIALS_TOKEN; }
  });

  test('a real store is made from the Super Admin; the password is told once and only its hash goes on', async () => {
    const bcrypt = require('bcryptjs');
    const form1 = { code: 'freshwash', laundry: 'Fresh Wash', country: 'IN', city: 'Pune', name: 'Asha Rao', email: 'Owner@Fresh.test', phone: '98765 43210' };
    expect((await boss('get', '/stores')).body.data).toEqual({ ready: false });
    expect((await boss('post', '/stores', form1)).status).toBe(404);
    process.env.TRIALS_URL = 'http://trials.test'; process.env.TRIALS_TOKEN = 'token'; const realFetch = global.fetch;
    const answer = (status, body) => { global.fetch = jest.fn(async () => ({ ok: status < 400, status, json: async () => body })); };
    const sent = () => JSON.parse(global.fetch.mock.calls.at(-1)[1].body);
    try {
      answer(200, { data: {} });
      for (const [method, at, body] of [['get', '/stores'], ['post', '/stores', form1], ['patch', '/stores/FRESHWASH', { active: false }], ['post', '/stores/FRESHWASH/password']]) expect((await as('admin', method, at, body)).status).toBe(403);
      for (const wrong of [{ code: 'A-B' }, { code: 'DEMOX' }, { code: 'TAAAAAAAA' }, { laundry: '' }, { country: 'KE' }, { country: 'constructor' }, { city: '' }, { name: '' }, { email: 'x' }, { phone: '12' }, { supportPhone: '12' }, { supportEmail: 'x' }, { country: 'AE', phone: '0501234567' }]) expect((await boss('post', '/stores', { ...form1, ...wrong })).status).toBe(422);
      const me = (await request(app).get('/api/v1/superadmin/me').set('Authorization', `Bearer ${tokens.superadmin}`)).body.data; expect((await boss('post', '/stores', { ...form1, email: (me.user || me).email })).status).toBe(422);
      expect(global.fetch).not.toHaveBeenCalled();

      const [d] = (await list()).demos;
      const made = await boss('post', '/stores', { ...form1, demoId: d.id });
      expect(made.status).toBe(202); expect(made.body.data).toEqual({ code: 'FRESHWASH', email: 'owner@fresh.test', password: expect.stringMatching(/^[a-z2-9]{4}(-[a-z2-9]{4}){2}$/) });
      expect(sent()).toMatchObject({ do: 'create', code: 'FRESHWASH', laundry: 'Fresh Wash', country: 'IN', region: 'Pune', phone: '+919876543210', email: 'owner@fresh.test', owner: { name: 'Asha Rao', phone: '+919876543210' } });
      expect(JSON.stringify(sent())).not.toContain(made.body.data.password); expect(await bcrypt.compare(made.body.data.password, sent().owner.passwordHash)).toBe(true); expect(sent().boss.passwordHash).toMatch(/^\$2/);
      expect((await list({ status: 'won' })).demos.map((x) => x.id)).toEqual([d.id]);

      answer(409, { message: 'The Store Code FRESHWASH is already used' });
      const taken = await boss('post', '/stores', form1); expect(taken.status).toBe(409); expect(taken.body.message).toMatch(/already used/);
      answer(403, { message: 'x' }); expect((await boss('post', '/stores', form1)).status).toBe(503); // a 401 or 403 would sign the Super Admin out
      answer(200, { data: { email: 'owner@fresh.test' } });
      answer(200, { data: { ticket: 'pass' } }); expect((await as('admin', 'post', '/stores/FRESHWASH/open')).status).toBe(403); expect((await boss('post', '/stores/freshwash/open')).body.data).toEqual({ code: 'FRESHWASH', ticket: 'pass' }); expect(sent()).toEqual({ do: 'open', code: 'FRESHWASH' });
      answer(200, { data: { email: 'owner@fresh.test' } });
      const again = (await boss('post', '/stores/FRESHWASH/password')).body.data; expect(await bcrypt.compare(again.password, sent().passwordHash)).toBe(true); expect(again.password).not.toBe(made.body.data.password);
      expect((await boss('patch', '/stores/FRESHWASH', { active: 'no' })).status).toBe(422); expect((await boss('patch', '/stores/FRESHWASH', { active: false })).status).toBe(200); expect(sent()).toEqual({ do: 'switch', code: 'FRESHWASH', active: false });
    } finally { global.fetch = realFetch; delete process.env.TRIALS_URL; delete process.env.TRIALS_TOKEN; }
  });

  test('our server sends the login codes of every store, each with its own token and limit', async () => {
    const { AuthAuditLog, IntegrationSetting } = require('../../src/models/billing.model');
    const integrations = require('../../src/services/integration.service'); const { tokenFor } = require('../../src/services/store-sms.service');
    const code = `S${RUN.toUpperCase()}`; const realFetch = global.fetch; process.env.TRIALS_TOKEN = 'our-token';
    const ask = (what, body, token = tokenFor(code)) => request(app).post(`/api/v1/store-sms/${what}`).set('Authorization', `Bearer ${token}`).send({ code, country: 'IN', phone: '9876543210', otp: '4321', ...body });
    const set = (path, body, method = 'put') => request(app)[method](`/api/v1/superadmin${path}`).set('Authorization', `Bearer ${tokens.superadmin}`).send(body);
    const kept = await IntegrationSetting.findAll({ where: { provider: ['otp', 'twilio', 'infobip'] }, raw: true });
    await IntegrationSetting.destroy({ where: { provider: ['otp', 'twilio', 'infobip'] } });
    try {
      for (const bad of ['', 'x', tokenFor('OTHER')]) expect((await ask('send', {}, bad)).status).toBe(401);
      delete process.env.TRIALS_TOKEN; expect((await ask('send', {}, 'x')).status).toBe(401); process.env.TRIALS_TOKEN = 'our-token';
      for (const wrong of [{ country: 'XX' }, { country: 'constructor' }, { phone: '123' }, { country: 'AE' }, { otp: 'abcd' }]) expect((await ask('send', wrong)).status).toBe(422);
      expect((await ask('send')).body.data).toEqual({ provider: 'console' }); // no provider while developing: the log

      // Both countries' providers are set up here, whatever our own country is
      const view = (await set('/integrations', undefined, 'get')).body.data; expect(view.smsProviders).toEqual(['twilio', 'bulksms', 'infobip']); expect(view.infobip).toBeTruthy(); expect(view.bulksms).toBeTruthy();
      const info = { config: { baseUrl: 'abc123.api.infobip.com', senderId: 'NClean', testPhone: '+971 50 123 4567' }, secrets: { apiKey: 'k' } };
      expect((await set('/integrations/infobip', { environments: { test: info } })).status).toBe(200);
      global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ messages: [{ messageId: '1', status: { groupId: 1 } }] }) }));
      expect((await set('/integrations/infobip/test', { environment: 'test', action: 'send' }, 'post')).status).toBe(200);
      expect(JSON.parse(global.fetch.mock.calls[0][1].body).messages[0].destinations).toEqual([{ to: '971501234567' }]);
      await set('/integrations/infobip', { environments: { test: { config: { testPhone: '9876543210' } } } }); expect((await set('/integrations/infobip/test', { environment: 'test', action: 'send' }, 'post')).status).toBe(422);

      // Twilio for all countries
      const twilio = { config: { accountSid: 'AC1', verifyServiceSid: 'VA1' }, secrets: { authToken: 't' } };
      expect((await set('/integrations/twilio', { enabled: true, environment: 'test', environments: { test: twilio } })).status).toBe(200);
      global.fetch = jest.fn(async (url) => ({ ok: true, status: 200, json: async () => ({ status: String(url).endsWith('Check') ? 'approved' : 'pending' }) }));
      expect((await ask('send', { country: 'AE', phone: '501234567' })).body.data).toEqual({ provider: 'twilio', checks: true });
      expect(global.fetch.mock.calls[0][1].body).toContain('To=%2B971501234567');
      expect((await ask('check')).body.data).toEqual({ ok: true });
      const otp = (await set('/otp-settings', undefined, 'get')).body.data; expect(otp.providers).toEqual({ IN: 'twilio', abroad: 'twilio' }); expect(otp.stores).toContainEqual({ code, day: 1, month: 1 });

      // One store at its limit; the others go on
      expect((await set('/otp-settings', { limits: { hourly: 1, daily: null } })).status).toBe(200);
      expect((await ask('send')).status).toBe(503);
      const other = `${code}2`; expect((await ask('send', { code: other }, tokenFor(other))).status).toBe(200);
      await set('/otp-settings', { limits: { hourly: 0, daily: null } });
      global.fetch = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })); const no = await ask('send'); expect(no.status).toBe(502); expect(no.body.message).not.toMatch(/AC1/);
      expect(integrations.smsFor('IN').provider).toBe('twilio');
    } finally {
      global.fetch = realFetch; delete process.env.TRIALS_TOKEN;
      await IntegrationSetting.destroy({ where: { provider: ['otp', 'twilio', 'infobip'] } }); await IntegrationSetting.bulkCreate(kept); await integrations.applyRuntimeConfig();
      await AuthAuditLog.destroy({ where: { ip: [`store:${code}`, `store:${code}2`] } });
    }
  });

  test('free trials are closed on our server', async () => {
    delete process.env.WEBSITE_TRIALS;
    try { expect((await request(app).post(`${API}/signup`).send(form('closed'))).status).toBe(410); } finally { process.env.WEBSITE_TRIALS = '1'; }
  });
});

describe('Account deletion', () => {
  const fields = (more) => ({ app: 'NClean (customer app)', what: 'account', name: 'Asha Rao', laundry: `Fresh ${RUN}`, country: 'IN', phone: '98765 43210', ...more });
  const ask = (more) => request(app).post(`${API}/delete-account`).set('X-Forwarded-For', `198.51.100.${crypto.randomInt(1, 250)}`).send(fields(more));
  const list = async (query = {}) => (await boss('get', `/deletions?${new URLSearchParams({ search: RUN, ...query })}`)).body.data;

  test('the page is there, stays, and an older website gets it with a link in its footers', async () => {
    const at = '/delete-account'; const { data } = (await request(app).get(`${API}/page?path=${at}`)).body;
    expect(data.doc.blocks[0].type).toBe('deleteAccount'); expect(data.noindex).toBe(false);
    const { id } = (await boss('get', '/pages')).body.data.find((p) => p.path === at);
    expect((await boss('delete', `/pages/${id}`)).status).toBe(422);
    const row = await WebsiteSettings.findByPk(1); const before = row.data;
    const old = JSON.parse(JSON.stringify(before)); for (const s of ['global', 'uae', 'uae-ar']) old[s].legal = old[s].legal.filter((l) => l.href !== at);
    old.uae.name = 'My own name'; await row.update({ data: old }); await WebsitePage.destroy({ where: { path: at } });
    expect(await website.addMissing()).toEqual([at, 'link in the footer']);
    const now = await website.readSettings();
    for (const s of ['global', 'uae', 'uae-ar']) expect(now[s].legal.filter((l) => l.href === at)).toHaveLength(1);
    expect(now.uae.name).toBe('My own name');
    expect(await website.addMissing()).toEqual([]);
    await WebsiteSettings.update({ data: before }, { where: { id: 1 } });
  });

  test('a request comes into the list once; a robot\'s does not', async () => {
    const tell = jest.spyOn(mail, 'tellUs').mockResolvedValue();
    const { status, body } = await ask(); expect(status).toBe(201);
    expect((await ask({ email: 'a@b.test' })).body.data.id).toBe(body.data.id); // sent twice
    expect((await ask({ website: 'http://spam.test', phone: '9876543211' })).status).toBe(201);
    const { requests, counts } = await list({ status: 'new' });
    expect(requests).toHaveLength(1); expect(counts).toEqual({ new: 1, checking: 0, done: 0, refused: 0 });
    expect(requests[0]).toMatchObject({ phone: '+919876543210', email: 'a@b.test', whatText: 'The account and its data', countryName: 'India' });
    expect(Math.round((new Date(requests[0].dueAt) - new Date(requests[0].askedAt)) / 86400000)).toBe(30);
    await new Promise((r) => { setTimeout(r, 100); }); expect(tell).toHaveBeenCalledTimes(1); tell.mockRestore();
  });

  test.each([['app', { app: '' }], ['name', { name: ' ' }], ['laundry', { laundry: '' }], ['phone', { phone: '12' }], ['email', { email: 'x@y' }], ['country', { country: 'constructor' }], ['choice', { what: 'toString' }], ['missing detail', { what: 'data' }]])(
    'a wrong %s is refused', async (_, more) => { expect((await ask({ phone: '9876500000', ...more })).status).toBe(422); },
  );

  test('our team works through it; a later form can\'t change one being checked; nobody else sees it', async () => {
    const [d] = (await list()).requests;
    expect((await as('admin', 'get', '/deletions')).status).toBe(403); expect((await request(app).get(`${ADMIN}/deletions`)).status).toBe(401);
    expect((await boss('patch', `/deletions/${d.id}`, { status: 'gone' })).status).toBe(422);
    expect((await boss('patch', `/deletions/${d.id}`, { status: 'checking', note: 'Called' })).body.data).toMatchObject({ status: 'checking', note: 'Called' });
    await ask({ name: 'Someone else' }); expect((await list()).requests).toMatchObject([{ name: 'Asha Rao', status: 'checking' }]);
    expect((await boss('patch', `/deletions/${d.id}`, { status: 'done' })).body.data.dueAt).toBeNull();
    await ask({ what: 'data', details: 'My photo' }); expect((await list()).counts).toMatchObject({ new: 1, done: 1 });
    expect((await boss('delete', `/deletions/${d.id}`)).status).toBe(200);
    expect((await boss('patch', `/deletions/${d.id}`, { note: 'x' })).status).toBe(404);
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

  test('the Super Admin sees sign-ups, gives the Store Code, adds days and switches one off', async () => {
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
