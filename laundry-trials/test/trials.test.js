const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { load } = require('../config');
const { createStores } = require('../stores');
const createServer = require('../server');

/** Without a database: what is refused, what reaches a store, and who may ask for what */
const backend = path.join(__dirname, '..', '..', 'laundry-backend');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trials-'));
const copy = path.join(dir, 'backend'); fs.mkdirSync(copy); fs.writeFileSync(path.join(copy, 'server.js'), '');
const env = { BACKEND_DIR: copy, STORES_URL: 'https://stores.test/x', TRIALS_TOKEN: 'k'.repeat(40), DB_USER: 'u', DB_PASSWORD: 'p', DATA_DIR: path.join(dir, 'stores') };
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('a backend folder with a .env is a real store: refused', () => {
  assert.equal(load(env).storesUrl, 'https://stores.test'); assert.equal(load(env).publicUrl, 'https://stores.test'); assert.equal(load({ ...env, PUBLIC_URL: 'http://localhost:5070/' }).publicUrl, 'http://localhost:5070');
  fs.writeFileSync(path.join(copy, '.env'), 'DB_NAME=real'); assert.throws(() => load(env), /belongs to a real store/); fs.rmSync(path.join(copy, '.env'));
  assert.throws(() => load({ ...env, TRIALS_TOKEN: 'short' }), /32 characters/); assert.throws(() => load({ ...env, DB_PASSWORD: '' }), /DB_PASSWORD/);
});

const config = { ...load(env), need: require('module').createRequire(path.join(backend, 'package.json')) };
const put = (code, more) => { fs.mkdirSync(path.join(config.data, code), { recursive: true }); fs.writeFileSync(path.join(config.data, code, 'store.json'), JSON.stringify({ name: `Shop ${code}`, ready: true, active: true, endsAt: new Date(Date.now() + 1e8).toISOString(), secrets: { JWT_SECRET: 's' }, ...more })); };

test('only a ready, active and not long ended trial opens; nothing outside its folder is read', async () => {
  const s = createStores(config); test.after(() => s.close());
  put('TAAAAAAAA'); put('TBBBBBBBB', { active: false }); put('TCCCCCCCC', { ready: false }); put('TDDDDDDDD', { endsAt: '2020-01-01T00:00:00Z' });
  assert.deepEqual(s.lookup('TAAAAAAAA'), { code: 'TAAAAAAAA', name: 'Shop TAAAAAAAA', apiUrl: 'https://stores.test/trials/TAAAAAAAA/api/v1' });
  for (const c of ['TBBBBBBBB', 'TCCCCCCCC', 'TZZZZZZZZ', '../TAAAAAAAA', 'NCLEAN', 'DEMO', 'DEMOIN', 'DEMOXX']) assert.equal(s.lookup(c), null);
  await assert.rejects(s.reach('TBBBBBBBB'), { status: 403 }); await assert.rejects(s.reach('TCCCCCCCC'), { status: 404 }); await assert.rejects(s.reach('TDDDDDDDD'), { status: 403 });
  await assert.rejects(s.open('../../etc', {}), { status: 422 }); for (const c of ['DEMO', 'DEMOIN', 'DEMOAE']) await assert.rejects(s.open(c, {}), { status: 422 }, 'a sign-up never gets a demo store');
});

test('the demo store: its sign-in is told, it has no end and only our two countries', async () => {
  const s = createStores(config); test.after(() => s.close());
  assert.deepEqual(await s.demo('state'), { code: 'DEMO', making: false, failed: false, made: false });
  await assert.rejects(s.demo('open'), { status: 404 }); await assert.rejects(s.demo('reset', 'US'), { status: 422 }); await assert.rejects(s.demo('drop'), { status: 422 }); await assert.rejects(s.demo('visit', 'constructor'), { status: 422 });
  put('DEMO', { country: 'AE', madeAt: 'then', endsAt: '2999-01-01T00:00:00.000Z', login: { id: 'x', email: 'demo@x.test', password: 'p' } });
  assert.deepEqual(await s.demo('state'), { code: 'DEMO', making: false, failed: false, made: true, country: 'AE', madeAt: 'then', email: 'demo@x.test', password: 'p' });
  assert.equal(s.lookup('DEMO').apiUrl, 'https://stores.test/trials/DEMO/api/v1');
});

test('visitors reach the store only; making stores needs the token', async (t) => {
  const seen = []; const shop = http.createServer((q, r) => { seen.push([q.method, q.url, q.headers['x-forwarded-for']]); r.end('{"ok":true}'); }); await new Promise((ok) => { shop.listen(0, '127.0.0.1', ok); });
  const store = { port: shop.address().port, busy: 0, used: 0 }; const asked = [];
  const stores = { client: async (what, b) => ({ what, ...b }), running: new Map(), list: () => [], lookup: (c) => (c === 'TAAAAAAAA' ? { code: c } : null), open: async (code, b) => { asked.push([code, b]); return { ticket: 't' }; }, setState: async () => true, reach: async (c) => { if (!['TAAAAAAAA', 'DEMOIN', 'DEMO', 'FRESHWASH'].includes(c)) throw Object.assign(new Error('gone'), { status: 404 }); return store; } };
  const { server } = createServer(config, stores); await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => { shop.close(); server.close(); shop.closeAllConnections(); server.closeAllConnections(); });
  const at = `http://127.0.0.1:${server.address().port}`; const status = async (p, o) => (await fetch(at + p, o)).status;
  assert.equal(await status('/trials/TAAAAAAAA/api/v1/admin/orders?x=1', { method: 'POST', body: 'a', headers: { 'x-forwarded-for': '9.9.9.9' } }), 200);
  assert.deepEqual(seen[0], ['POST', '/api/v1/admin/orders?x=1', '9.9.9.9']);
  for (let i = 0; i < 20 && store.busy; i += 1) await new Promise((ok) => { setTimeout(ok, 10); });
  assert.equal(store.busy, 0, 'or the store never sleeps');
  // A visitor's demo is only looked at; our own one works like any store
  const p = '/api/v1/admin'; const before = seen.length;
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const no = await fetch(`${at}/trials/DEMOIN${p}/items/1`, { method, body: method === 'DELETE' ? undefined : 'x' });
    assert.equal(no.status, 403); assert.equal(no.headers.get('access-control-allow-origin'), 'https://stores.test'); assert.match((await no.json()).message, /nothing is saved/);
  }
  for (const no of ['login', 'pos/create-order', 'trial-login/x', 'x?y=/api/v1/admin/trial-login', 'items/../trial-login%2f..%2fitems']) assert.equal(await status(`/trials/DEMOIN${p}/${no}`, { method: 'POST', body: 'x' }), 403, no);
  assert.equal(seen.length, before);
  assert.equal(await status(`/trials/DEMOIN${p}/bookings?page=1`), 200); assert.equal(await status(`/trials/DEMOIN${p}/trial-login`, { method: 'POST', body: '{}' }), 200);
  assert.equal(await status(`/trials/DEMO${p}/items/1`, { method: 'POST', body: 'x' }), 200);
  const lost = await fetch(`${at}/trials/TZZZZZZZZ/api/v1/x`); assert.equal(lost.status, 404); assert.equal(lost.headers.get('access-control-allow-origin'), 'https://stores.test');
  assert.equal(await status('/trials/TAAAAAAAA/health'), 404); assert.equal(await status('/clients/TAAAAAAAA'), 200); assert.equal(await status('/clients/TZZZZZZZZ'), 404);
  const open = (authorization) => status('/open', { method: 'POST', headers: { ...(authorization && { authorization }) }, body: '{"code":"TAAAAAAAA","laundry":"x"}' });
  assert.equal(await status('/store/FRESHWASH/api/v1/x', { method: 'DELETE' }), 200, 'a client changes its own store'); assert.equal(await status('/store/FRESHWASH/invoice/0013-k7m2p9xq'), 200, 'the invoice link sent to customers'); assert.equal(await status('/store/FRESHWASH/other/x'), 404); assert.equal(await status('/trials/FRESHWASH/api/v1/x'), 404); assert.equal(await status('/store/TAAAAAAAA/api/v1/x'), 404); assert.equal(await status('/store/DEMOIN/api/v1/x', { method: 'POST' }), 404, 'no way round look-only');
  assert.equal(await status('/stores', { method: 'POST', body: '{"do":"list"}' }), 401);
  assert.deepEqual((await (await fetch(`${at}/stores`, { method: 'POST', headers: { authorization: `Bearer ${config.token}` }, body: '{"do":"switch","code":"FRESHWASH","active":false}' })).json()).data, { what: 'switch', code: 'FRESHWASH', active: false });
  assert.equal(await status('/demo', { method: 'POST', body: '{"do":"state"}' }), 401);
  assert.equal(await open(), 401); assert.equal(await open('Bearer wrong'), 401); assert.equal(asked.length, 0); assert.equal(await open(`Bearer ${config.token}`), 200); assert.deepEqual(asked, [['TAAAAAAAA', { laundry: 'x' }]]);
});

test("a client's store: found while on, refused while off, and never one of the trials", async (t) => {
  let answer = 404; const directory = http.createServer((q, r) => { r.statusCode = answer; r.end('{}'); }); await new Promise((ok) => { directory.listen(0, '127.0.0.1', ok); });
  t.after(() => { directory.closeAllConnections(); directory.close(); });
  const s = createStores({ ...config, data: path.join(dir, 'clients'), directoryUrl: `http://127.0.0.1:${directory.address().port}` }); t.after(() => s.close());
  const store = (code, more) => { fs.mkdirSync(path.join(dir, 'clients', code), { recursive: true }); fs.writeFileSync(path.join(dir, 'clients', code, 'store.json'), JSON.stringify({ client: true, name: code, country: 'IN', owner: { email: 'o@x.test' }, madeAt: '2026', ready: true, active: true, secrets: { JWT_SECRET: 'hidden' }, ...more })); };
  store('FRESHWASH'); store('CLOSED', { active: false }); store('HALF', { ready: false });
  assert.deepEqual(s.lookup('FRESHWASH'), { code: 'FRESHWASH', name: 'FRESHWASH', apiUrl: 'https://stores.test/store/FRESHWASH/api/v1' });
  assert.throws(() => s.lookup('CLOSED'), { status: 403 }); assert.equal(s.lookup('HALF'), null); assert.deepEqual(s.list(), []);
  await assert.rejects(s.reach('CLOSED'), { status: 403 }); await assert.rejects(s.reach('HALF'), { status: 503 });
  await assert.rejects(s.open('FRESHWASH', {}), { status: 422 }, 'a sign-up never gets a client’s store');
  const all = await s.client('list'); assert.deepEqual(all.stores.map((x) => [x.code, x.state]).sort(), [['CLOSED', 'off'], ['FRESHWASH', 'starting'], ['HALF', 'failed']]); assert.ok(!JSON.stringify(all).includes('hidden')); assert.ok(all.freeMb > 0);
  assert.match(all.stores.find((x) => x.code === 'HALF').error, /stopped while/); await assert.rejects(s.client('open', { code: 'CLOSED' }), { status: 409 }); await assert.rejects(s.client('open', { code: 'HALF' }), { status: 404 });
  const make = (code) => s.client('create', { code, laundry: 'x', country: 'IN', owner: {}, boss: {} });
  for (const code of ['', 'AB', 'a-b', '../X', 'DEMO', 'DEMOSHOP', 'TAAAAAAAA']) await assert.rejects(make(code), { status: 422 }, code);
  await assert.rejects(make('FRESHWASH'), { status: 409 });
  for (const [status, expected] of [[200, 409], [403, 409], [503, 503]]) { answer = status; await assert.rejects(make('NCLEAN'), { status: expected }); }
  assert.ok(!fs.existsSync(path.join(dir, 'clients', 'NCLEAN')));
  for (const code of ['NCLEAN', 'HALF', '../FRESHWASH']) await assert.rejects(s.client('switch', { code, active: false }), { status: 404 });
});

test('a store sends its login codes through our server, with a token for itself alone; a demo sends none', async (t) => {
  fs.writeFileSync(path.join(copy, 'server.js'), "require('fs').writeFileSync('env.json', JSON.stringify(process.env)); require('http').createServer((q, r) => r.end('ok')).listen(process.env.PORT, '127.0.0.1');");
  const data = path.join(dir, 'sms'); const envs = {};
  const hold = (code, more) => { fs.mkdirSync(path.join(data, code), { recursive: true }); fs.writeFileSync(path.join(data, code, 'store.json'), JSON.stringify({ name: code, country: 'IN', ready: true, active: true, endsAt: '2999-01-01T00:00:00Z', secrets: { JWT_SECRET: 's' }, ...more })); };
  hold('FRESHWASH', { client: true, owner: {}, madeAt: '2026' }); hold('SPARKLE', { client: true, owner: {}, madeAt: '2026' }); hold('DEMO');
  const s = createStores({ ...config, data }); t.after(() => s.close());
  for (const code of ['FRESHWASH', 'SPARKLE', 'DEMO']) { await s.reach(code); envs[code] = JSON.parse(fs.readFileSync(path.join(data, code, 'env.json'), 'utf8')); assert.ok(!JSON.stringify(envs[code]).includes(config.token)); }
  const token = require('crypto').createHmac('sha256', config.token).update('store-sms:FRESHWASH').digest('hex');
  assert.equal(envs.FRESHWASH.NCLEAN_SMS_TOKEN, token); assert.equal(envs.FRESHWASH.NCLEAN_SMS_CODE, 'FRESHWASH'); assert.equal(envs.FRESHWASH.NCLEAN_DIRECTORY_URL, config.directoryUrl);
  assert.notEqual(envs.SPARKLE.NCLEAN_SMS_TOKEN, token); assert.equal(envs.DEMO.NCLEAN_SMS_TOKEN, undefined);
  const { ticket } = await s.client('open', { code: 'FRESHWASH' }); const pass = config.need('jsonwebtoken').verify(ticket, 's.superadmin-login'); assert.equal(pass.use, 'superadmin-login');
  assert.equal(load({ ...env, SMS_URL: 'https://ours.test/api/v1/' }).smsUrl, 'https://ours.test/api/v1');
});

test('time and stores of a client\'s store: only the known requests, and never into a trial or one that is off', async (t) => {
  const s = createStores(config); t.after(() => s.close());
  put('FRESHWASH', { client: true }); put('CLOSED', { client: true, active: false });
  const ask = (code, more) => s.client('account', { code, method: 'POST', path: '/store-account/months', values: {}, ...more });
  await assert.rejects(ask('CLOSED'), { status: 409 });
  for (const code of ['TAAAAAAAA', 'DEMO', 'NOWHERE', '../FRESHWASH']) await assert.rejects(ask(code), { status: 404 });
  for (const more of [{ path: '/store-account/off' }, { path: '/store-account/months/../off' }, { path: '/integrations' }, { path: undefined }, { method: 'DELETE' }]) await assert.rejects(ask('FRESHWASH', more), { status: 422 });
});
