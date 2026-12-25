const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

/**
 * Every store here has a database, secrets and a picture folder of its own, served by the same backend.
 * Trials and demos run only while somebody uses them. A client's store, made in the Super Admin, has `client: true` in
 * its store.json: it always runs, never ends by itself, and nothing here ever deletes its data.
 */
const DEMO = 'DEMO'; // the store we show to laundries: made again at every reset, and it never ends
// What visitors of the website see after their email code: one for each country, only to look at (server.js), and made
// again every few hours so its orders are of today. Whoever is in it then needs a new code.
const LOOK = { IN: 'DEMOIN', AE: 'DEMOAE' };
const CODE = /^(T[A-Z0-9]{8}|DEMO(IN|AE)?)$/;
const CLIENT = { test: (code) => /^[A-Z0-9]{3,20}$/.test(code) && !/^(T[A-Z0-9]{8}|DEMO.*)$/.test(code) }; // never the same as a trial's or a demo's
const isDemo = (code) => /^DEMO(IN|AE)?$/.test(code);
const lookOnly = (code) => Object.values(LOOK).includes(code);
const OLD_MS = 6 * 60 * 60 * 1000;
const KEPT_MS = 7 * 24 * 60 * 60 * 1000; // after the end the store is locked by itself; a week later it no longer opens
const problem = (status, message) => Object.assign(new Error(message), { status });
// What a child process needs from this one. Never the whole environment: it holds our token.
const SYSTEM = ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'LANG'];
const base = () => Object.fromEntries(SYSTEM.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));

const createStores = (config) => {
  const { Client } = config.need('pg'); const jwt = config.need('jsonwebtoken');
  const running = new Map(); // code → { child, port, ready, used, busy }
  const working = new Map(); // code → a store being made
  const template = `${config.prefix}template`;
  const dbOf = (code) => (CLIENT.test(code) ? config.realPrefix : config.prefix) + code.toLowerCase();
  const dirOf = (code) => path.join(config.data, code);
  const read = (code) => { try { return CODE.test(code) || CLIENT.test(code) ? JSON.parse(fs.readFileSync(path.join(dirOf(code), 'store.json'), 'utf8')) : null; } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  const write = (code, store) => {
    const file = path.join(dirOf(code), 'store.json');
    fs.mkdirSync(path.join(dirOf(code), 'uploads'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${file}.new`, JSON.stringify(store, null, 2), { mode: 0o600 }); fs.renameSync(`${file}.new`, file);
  };
  const folders = (kind) => (fs.existsSync(config.data) ? fs.readdirSync(config.data).filter((c) => kind.test(c)) : []);
  const list = () => folders(CODE);
  const clients = () => folders(CLIENT);

  const query = async (database, text, values) => {
    const c = new Client({ ...config.db, database });
    await c.connect();
    try { return await c.query(text, values); } finally { await c.end(); }
  };
  // Login codes go out through our own SMS: the store asks our server (the backend's store-sms.service.js), with a token for its own code only
  const smsOf = (code) => ({
    NCLEAN_SMS_CODE: code, NCLEAN_SMS_TOKEN: crypto.createHmac('sha256', config.token).update(`store-sms:${code}`).digest('hex'),
    ...(config.smsUrl ? { NCLEAN_SMS_URL: config.smsUrl } : { NCLEAN_DIRECTORY_URL: config.directoryUrl }),
  });
  const addressOf = (code) => `${config.publicUrl}/${CLIENT.test(code) ? 'store' : 'trials'}/${code}`;
  const envOf = (code, store) => ({
    ...base(), NODE_ENV: 'production', HOST: '127.0.0.1', TRUST_PROXY: '1', ...(store.client ? { CLIENT_STORE: '1' } : { TRIAL_STORE: '1' }), ...(isDemo(code) && { DEMO_STORE: '1' }), CORS_ORIGIN: config.storesUrl, PUBLIC_BASE_URL: addressOf(code),
    DB_HOST: config.db.host, DB_PORT: String(config.db.port), DB_USER: config.db.user, DB_PASSWORD: config.db.password, DB_NAME: dbOf(code), DB_POOL_MAX: store.client ? '5' : '3',
    ...store.secrets, UPLOADS_DIR: path.join(dirOf(code), 'uploads'), APP_NAME: store.name, TAG_BRAND: store.client ? code.slice(0, 3) : 'TRY', ...(store.client && { APP_TAGLINE: 'Laundry, picked up and delivered' }), STORE_COUNTRY: store.country, SUPPORT_PHONE: store.phone, SUPPORT_EMAIL: store.email, ...(!isDemo(code) && smsOf(code)),
  });
  const run = (args, env, cwd) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let said = ''; const hear = (d) => { said = (said + d).slice(-2000); };
    child.stdout.on('data', hear); child.stderr.on('data', hear); child.on('error', reject);
    child.on('exit', (status) => (status === 0 ? resolve(said) : reject(new Error(`${path.basename(args[0])} failed: ${said.trim()}`))));
  });

  // ===== Making a store =====

  /** The empty store every trial is copied from, and every trial's tables, brought up to the backend's version */
  const prepare = async (log = () => {}) => {
    const cli = path.join(path.dirname(config.need.resolve('sequelize-cli/package.json')), 'lib', 'sequelize');
    const migrate = (database) => run([cli, 'db:migrate'], { ...base(), NODE_ENV: 'production', DB_HOST: config.db.host, DB_PORT: String(config.db.port), DB_USER: config.db.user, DB_PASSWORD: config.db.password, DB_NAME: database }, config.backend);
    if (!(await query('postgres', 'SELECT 1 FROM pg_database WHERE datname = $1', [template])).rowCount) await query('postgres', `CREATE DATABASE "${template}"`);
    await migrate(template); log('New stores: ready');
    for (const code of [...list(), ...clients()]) if (read(code)?.ready) { await migrate(dbOf(code)); log(`${code}: up to date`); }
  };

  /** The connections of a store that was just stopped may need a moment to end */
  const drop = async (database) => {
    for (let i = 0; ; i += 1) {
      try { return await query('postgres', `DROP DATABASE IF EXISTS "${database}"`); } catch (e) { if (e.code !== '55006' || i > 50) throw e; } // 55006: in use
      await new Promise((ok) => { setTimeout(ok, 100); });
    }
  };

  let queue = Promise.resolve(); // one at a time: a database can't be copied while it is in use
  const make = (code, owner) => {
    const work = queue.then(async () => {
      const old = read(code);
      if (!old && !isDemo(code) && list().length >= config.maxStores) throw problem(503, 'No more trial stores can be opened today');
      const hex = (n) => crypto.randomBytes(n).toString('hex');
      if (isDemo(code)) { await stopped(code); fs.rmSync(path.join(dirOf(code), 'uploads'), { recursive: true, force: true }); }
      const store = {
        name: owner.laundry, country: owner.country, phone: owner.phone, email: owner.email, endsAt: owner.endsAt, active: true, ready: false,
        secrets: { JWT_SECRET: hex(48), JWT_REFRESH_SECRET: hex(48), SETTINGS_ENCRYPTION_KEY: hex(32) }, madeAt: new Date().toISOString(),
        ...(isDemo(code) && { secrets: owner.secrets, login: owner.login }),
      };
      write(code, store);
      await drop(dbOf(code)); // left from a try that failed before the store was ever opened, or the demo store before its reset
      await query('postgres', `CREATE DATABASE "${dbOf(code)}" TEMPLATE "${template}"`);
      const env = envOf(code, store);
      await run([path.join(config.backend, 'scripts', 'starter-data.js')], env, dirOf(code));
      await run([path.join(config.backend, 'scripts', 'trial-store.js')], { ...env, TRIAL_OWNER: JSON.stringify(owner) }, dirOf(code));
      if (isDemo(code)) await run([path.join(config.backend, 'scripts', 'demo-data.js')], env, dirOf(code));
      store.ready = true; write(code, store);
      return store;
    });
    queue = work.catch(() => {});
    return work;
  };

  /**
   * A client's store. `owner`: { name, email, phone, passwordHash }, `boss`: our Super Admin's { email, passwordHash }.
   * Goes on after the answer: ask for the list until its state is no longer 'making'. A try that failed can be made again.
   */
  const create = async (code, { laundry, country, region, owner, boss, phone, email, allowed }) => {
    if (!CLIENT.test(code)) throw problem(422, 'Choose another Company Code: 3 to 20 letters and digits, not starting with DEMO, and not T with 8 more');
    const free = () => { if (working.has(code) || read(code)?.ready) throw problem(409, `The Company Code ${code} is already used`); };
    free();
    // The list of the Company Code service comes first at sign-in, so a code in it would lead to that store
    const known = await fetch(`${config.directoryUrl}/clients/${code}`, { signal: AbortSignal.timeout(8000) }).then((r) => r.status, () => 0);
    if (known === 200 || known === 403) throw problem(409, `The Company Code ${code} is already used`);
    if (known !== 404) throw problem(503, 'The Company Codes could not be checked. Please try again in a minute.');
    // A database without our note about it may hold someone's data: never touched
    if (!read(code) && (await query('postgres', 'SELECT 1 FROM pg_database WHERE datname = $1', [dbOf(code)])).rowCount) throw problem(409, `There is already a database for ${code}. Choose another Company Code.`);
    free();
    const hex = (n) => crypto.randomBytes(n).toString('hex');
    const store = {
      client: true, name: laundry, country, phone, email, owner: { name: owner.name, email: owner.email, phone: owner.phone }, active: true, ready: false,
      secrets: { JWT_SECRET: hex(48), JWT_REFRESH_SECRET: hex(48), SETTINGS_ENCRYPTION_KEY: hex(32) }, madeAt: new Date().toISOString(),
    };
    write(code, store);
    const work = queue.then(async () => {
      await drop(dbOf(code)); // only from a try that failed: no ready store gets here
      await query('postgres', `CREATE DATABASE "${dbOf(code)}" TEMPLATE "${template}"`);
      const env = envOf(code, store);
      await run([path.join(config.backend, 'scripts', 'starter-data.js')], env, dirOf(code));
      await run([path.join(config.backend, 'scripts', 'trial-store.js')], { ...env, TRIAL_OWNER: JSON.stringify({ ...owner, laundry, country, region, boss, allowed }) }, dirOf(code));
      store.ready = true; write(code, store);
    }).finally(() => working.delete(code));
    queue = work.catch(() => {});
    working.set(code, work);
    work.then(() => start(code, store), (e) => { write(code, { ...store, error: String(e.message).slice(0, 400) }); throw e; }).catch((e) => console.error(`${code}: ${e.message}`));
    return { code };
  };

  // ===== Running it =====

  const freePort = () => new Promise((resolve, reject) => { const s = net.createServer().once('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
  const stop = (code) => { const r = running.get(code); if (!r) return; running.delete(code); r.child?.kill(); };
  const stopped = (code) => new Promise((ok) => { const child = running.get(code)?.child; stop(code); if (!child || child.exitCode !== null || child.signalCode) ok(); else child.once('exit', ok); });
  const start = (code, store) => {
    const awake = running.get(code);
    if (awake) return awake.ready;
    if (!store.client && !isDemo(code) && [...running.keys()].filter((c) => CODE.test(c)).length >= config.maxRunning) { // a client's and a demo store always find room
      const [oldest] = [...running].filter(([c, r]) => CODE.test(c) && !isDemo(c) && !r.busy && Date.now() - r.used > 60000).sort((a, b) => a[1].used - b[1].used);
      if (!oldest) return Promise.reject(problem(503, 'Many trials are open right now. Please try again in a few minutes.'));
      stop(oldest[0]);
    }
    const r = { used: Date.now(), busy: 0, child: null, port: 0 };
    running.set(code, r);
    r.ready = (async () => {
      r.port = await freePort();
      if (running.get(code) !== r) throw problem(503, 'The store was switched off'); // meanwhile
      const log = fs.openSync(path.join(dirOf(code), 'last.log'), 'w', 0o600);
      r.child = spawn(process.execPath, [`--max-old-space-size=${store.client ? 384 : 192}`, path.join(config.backend, 'server.js')], { cwd: dirOf(code), env: { ...envOf(code, store), PORT: String(r.port) }, stdio: ['ignore', 'ignore', log, 'ipc'], windowsHide: true });
      fs.closeSync(log);
      let gone = false;
      const ended = () => { gone = true; if (running.get(code) === r) running.delete(code); };
      r.child.on('exit', ended); r.child.on('error', ended);
      for (let i = 0; i < 200 && !gone; i += 1) {
        if (await fetch(`http://127.0.0.1:${r.port}/health`).then((x) => x.ok, () => false)) { r.up = true; return r; }
        await new Promise((ok) => { setTimeout(ok, 100); });
      }
      stop(code);
      throw problem(503, 'The store did not start. Please try again in a minute.');
    })();
    r.ready.catch((e) => { if (running.get(code) === r) running.delete(code); console.error(`${code}: ${e.message}`); });
    return r.ready;
  };
  const sweep = setInterval(() => { for (const [code, r] of running) if (CODE.test(code) && !r.busy && Date.now() - r.used > config.idleMs) stop(code); }, 30000);
  sweep.unref();
  let waking = false;
  /** Clients' stores always run: after a restart of the server, and after one stopped by itself. One after the other, so they don't slow each other down. */
  const keepRunning = async () => {
    if (waking) return;
    waking = true;
    try {
      for (const code of clients()) { const s = read(code); if (s?.ready && s.active && !running.has(code)) await start(code, s).catch(() => {}); } // the reason is in the log; tried again next time
    } finally { waking = false; }
  };

  // ===== For the website's backend and for visitors =====

  /** The end date and "blocked" from the website's account, put on the store */
  const setState = async (code, { endsAt, active }) => {
    const store = read(code);
    if (!store?.ready) return false;
    const next = { ...store, ...(endsAt && { endsAt }), ...(typeof active === 'boolean' && { active }) };
    if (next.endsAt !== store.endsAt) await query(dbOf(code), 'UPDATE store_account SET paid_until = $1, updated_at = NOW() WHERE id = 1 AND on_trial', [next.endsAt]);
    write(code, next);
    if (!next.active) stop(code);
    return true;
  };
  const pass = (store, use = 'trial-login') => jwt.sign({ use, jti: crypto.randomUUID() }, `${store.secrets.JWT_SECRET}.${use}`, { algorithm: 'HS256', expiresIn: 180 });
  /** Makes the store the first time, wakes it, and gives a pass that signs its owner in once */
  const open = async (code, owner) => {
    if (!CODE.test(code) || isDemo(code)) throw problem(422, 'Not a trial code');
    if (!read(code)?.ready) {
      if (!working.has(code)) working.set(code, make(code, owner).finally(() => working.delete(code)));
      await working.get(code);
    } else await setState(code, { endsAt: owner.endsAt, active: true });
    const store = read(code);
    await start(code, store);
    return { ticket: pass(store) };
  };
  const reach = async (code) => {
    const store = read(code);
    if (isDemo(code) && working.has(code)) throw problem(503, 'The demo store is being made ready. Please try again in a minute.');
    if (store?.client) {
      if (!store.ready) throw problem(503, 'The store is being made ready. Please try again in a minute.');
      if (!store.active) throw problem(403, 'This store is switched off. Please contact support.');
      return start(code, store);
    }
    if (!store?.ready) throw problem(404, 'This trial store was not found');
    if (!store.active) throw problem(403, 'This trial is switched off. Please contact support.');
    if (Date.now() > Date.parse(store.endsAt) + KEPT_MS) throw problem(403, 'This trial has ended. Your data is kept: choose a plan on ncleanpos.com to go on.');
    return start(code, store);
  };
  const lookup = (code) => {
    const s = read(code);
    if (s?.client && !s.ready && working.has(code)) throw problem(409, 'This store is being made ready. Please try again in a minute.');
    if (s?.client && s.ready && !s.active) throw problem(403, 'This company\'s account is switched off. Please contact support.');
    return s?.ready && s.active ? { code, name: s.name, apiUrl: `${addressOf(code)}/api/v1` } : null;
  };

  // ===== Clients' stores, for the Super Admin =====

  const clientState = (code) => {
    const s = read(code);
    return { code, name: s.name, country: s.country, owner: s.owner, madeAt: s.madeAt, apiUrl: `${addressOf(code)}/api/v1`, state: working.has(code) ? 'making' : !s.ready ? 'failed' : !s.active ? 'off' : running.get(code)?.up ? 'on' : 'starting', ...(!s.ready && !working.has(code) && { error: s.error || 'The service was stopped while the store was being made.' }) };
  };
  const clientStore = (code) => { const s = CLIENT.test(code) ? read(code) : null; if (!s?.ready || working.has(code)) throw problem(404, 'Store not found'); return s; };
  /** Subscription, stores and WhatsApp of one store, straight from its database, so also of one that is switched off. Null: can't be read. */
  const accountOf = async (code) => {
    try {
      const { rows: [r] } = await query(dbOf(code), `SELECT country, billing, on_trial AS "onTrial", period, paid_until AS "paidUntil", max_locations AS "maxLocations",
        (SELECT COUNT(*)::int FROM locations WHERE is_active) AS used,
        (SELECT COUNT(*)::int FROM auth_audit_logs WHERE action = 'whatsapp_open' AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS whatsapp
        FROM store_account WHERE id = 1`);
      return r || null;
    } catch (e) { console.error(`${code}: ${e.message}`); return null; }
  };
  /** What one store's owner paid or tried to pay us, straight from its database. Null: can't be read. */
  const paymentsOf = async (code) => {
    try {
      return (await query(dbOf(code), `SELECT id, period, amount, tax, currency, source, status, environment, note, created_at, gateway_payment_id AS "gatewayPaymentId",
        period_from AS "periodFrom", period_to AS "periodTo", paid_at AS "paidAt" FROM store_plan_payments ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 300`)).rows;
    } catch (e) { console.error(`${code}: ${e.message}`); return null; }
  };
  /** A request to a store's own Super Admin, signed in with a pass. Only the paths the Super Admin's backend sends (its CHANGES). */
  const MAY = /^\/store-account\/(months|limit|end-date)$/;
  const inStore = async (code, s, { method, path: at, values }) => {
    if (!['POST', 'PUT'].includes(method) || !MAY.test(String(at))) throw problem(422, 'Unknown request');
    if (!s.active) throw problem(409, 'This store is switched off. Switch it on first.');
    const { port } = await start(code, s);
    const ask = async (how, to, body, token) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/superadmin${to}`, { method: how, signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) }).catch(() => null);
      const answer = await res?.json().catch(() => null);
      if (!res?.ok) throw problem([409, 422].includes(res?.status) ? res.status : 503, answer?.message || 'The store did not answer. Please try again.');
      return answer.data;
    };
    const { token } = await ask('POST', '/pass/login', { ticket: pass(s, 'superadmin-login') });
    await ask(method, at, values, token);
    return { code };
  };
  const client = async (what, { code, ...body } = {}) => {
    const each = async (fn) => Object.fromEntries(await Promise.all(clients().filter((c) => read(c)?.ready && !working.has(c)).map(async (c) => [c, await fn(c)])));
    if (what === 'accounts') return each(accountOf);
    if (what === 'payments') return { stores: await each(async (c) => ({ name: read(c).name, country: read(c).country, payments: await paymentsOf(c) })) };
    if (what === 'create') return create(String(code || ''), body);
    if (what === 'list') return { stores: clients().filter((c) => read(c)).map(clientState).sort((a, b) => b.madeAt.localeCompare(a.madeAt)), freeMb: Math.round(os.freemem() / 1048576) };
    const s = clientStore(code);
    if (what === 'account') return inStore(code, s, body);
    if (what === 'open') { if (!s.active) throw problem(409, 'This store is switched off. Switch it on first.'); await start(code, s); return { ticket: pass(s, 'superadmin-login') }; }
    if (what === 'switch') {
      write(code, { ...s, active: body.active === true });
      if (body.active === true) keepRunning(); else await stopped(code);
      return clientState(code);
    }
    if (what === 'password') { // the owner is the store's first admin, also after a change of email
      const { rows: [row] } = await query(dbOf(code), "UPDATE users SET password = $1, updated_at = NOW() WHERE id = (SELECT id FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1) RETURNING email", [body.passwordHash]);
      if (!row) throw problem(404, 'This store has no owner');
      return { ...clientState(code), email: row.email };
    }
    throw problem(422, 'Unknown request');
  };

  // ===== The demo store =====

  let failed = false; // the last try to make DEMO
  const day = (country) => Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: country === 'AE' ? 'Asia/Dubai' : 'Asia/Kolkata' }));
  const demoState = () => {
    const s = read(DEMO); const made = !!s?.ready;
    return { code: DEMO, making: working.has(DEMO), failed, made, ...(made && { country: s.country, madeAt: s.madeAt, email: s.login.email, password: s.login.password }) };
  };
  const makeDemo = (code, country, old) => {
    if (working.has(code)) return working.get(code);
    const hex = (n) => crypto.randomBytes(n).toString('hex');
    const login = old?.login || { id: crypto.randomUUID(), email: 'demo@ncleanpos.com', password: `Demo-${hex(5)}` };
    const work = config.need('bcryptjs').hash(login.password, 11).then((passwordHash) => make(code, {
      id: login.id, name: 'Demo Owner', laundry: 'NClean Demo Laundry', country, region: country === 'AE' ? 'Dubai' : 'Bengaluru', phone: country === 'AE' ? '+971500000010' : '9000000010', email: login.email,
      passwordHash, endsAt: '2999-01-01T00:00:00.000Z', login, secrets: old?.secrets || { JWT_SECRET: hex(48), JWT_REFRESH_SECRET: hex(48), SETTINGS_ENCRYPTION_KEY: hex(32) },
    })).finally(() => working.delete(code)); // before anyone who waits for it goes on
    working.set(code, work);
    work.catch((e) => console.error(`${code}: ${e.message}`));
    return work;
  };
  const known = (country) => { if (!Object.hasOwn(LOOK, country)) throw problem(422, 'The demo store is for India or the UAE'); };
  /** Makes our own one anew. Its password, secrets and owner stay, so a phone that is signed in stays signed in. */
  const resetDemo = (country) => {
    known(country);
    if (!working.has(DEMO)) { failed = false; makeDemo(DEMO, country, read(DEMO)).catch(() => { failed = true; }); }
    return demoState();
  };
  /** A visitor of the website, let in. `making`: ask again in some seconds; no request waits that long. */
  const visit = async (country) => {
    known(country); const code = LOOK[country];
    if (working.has(code) || !read(code)?.ready) { makeDemo(code, country).catch(() => {}); return { making: true }; }
    await reach(code);
    return { code, ticket: pass(read(code)) };
  };
  /** Keeps the visitors' stores ready and of today, so nobody waits. Never while someone is in one, nor at night, when new orders would look odd. */
  const freshen = async () => {
    for (const [country, code] of Object.entries(LOOK)) {
      const s = read(code); const hour = day(country);
      const old = !s?.ready || (Date.now() - Date.parse(s.madeAt) > OLD_MS && hour >= 10 && hour < 22);
      if (old && !running.has(code)) await makeDemo(code, country).catch(() => {}); // tried again next time; the reason is in the log
    }
  };
  const demo = async (what, country) => {
    if (what === 'reset') return resetDemo(country);
    if (what === 'state') return demoState();
    if (what === 'visit') return visit(country);
    if (what !== 'open') throw problem(422, 'Unknown request');
    await reach(DEMO);
    return { ticket: pass(read(DEMO)) };
  };
  const close = () => { clearInterval(sweep); [...running.keys()].forEach(stop); };

  return { prepare, freshen, keepRunning, client, demo, open, setState, reach, lookup, list, read, stop, close, running };
};

module.exports = { createStores, CODE, CLIENT, lookOnly };
