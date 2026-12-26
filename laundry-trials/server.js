const http = require('http');
const crypto = require('crypto');
const { createStores, CODE, CLIENT, lookOnly } = require('./stores');

/**
 *   /open, /state, /demo, /stores   only our website's backend, with the token
 *   /clients/<CODE>          the Store Code service asks here for a store's address
 *   /trials/<CODE>/…         a trial or demo store
 *   /store/<CODE>/…          a client's store; nginx lets the internet reach only these two
 */
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const same = (a, b) => { const h = (s) => crypto.createHash('sha256').update(String(s)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const bodyOf = async (req) => { let t = ''; for await (const d of req) { t += d; if (t.length > 20000) throw Object.assign(new Error('Too long'), { status: 413 }); } return JSON.parse(t || '{}'); };

// In a visitors' demo store only these may be sent: the pass that signs in, a bill's preview and its print link. Nothing is saved.
const HARMLESS = /^\/api\/v1\/admin\/(trial-login|invoice-settings\/preview|invoices\/[\w-]+\/link)$/;
const onlyLooking = (method, address) => ['GET', 'HEAD', 'OPTIONS'].includes(method) || (method === 'POST' && HARMLESS.test(address.split('?')[0]));

const createServer = (config, stores = createStores(config)) => {
  const toStore = async (req, res, code, rest) => {
    const origin = { 'Access-Control-Allow-Origin': config.storesUrl, Vary: 'Origin' }; // so the panel can read an error too
    if (lookOnly(code) && !onlyLooking(req.method, rest)) {
      Object.entries(origin).forEach(([k, v]) => res.setHeader(k, v)); req.resume();
      return json(res, 403, { success: false, message: 'This demo is for looking around, so nothing is saved. We will call you and show you the rest.' });
    }
    let store;
    try { store = await stores.reach(code); } catch (e) { Object.entries(origin).forEach(([k, v]) => res.setHeader(k, v)); throw e; }
    store.used = Date.now(); store.busy += 1;
    let done = false; const end = () => { if (!done) { done = true; store.busy -= 1; store.used = Date.now(); } };
    const ask = http.request({ host: '127.0.0.1', port: store.port, path: rest, method: req.method, headers: req.headers, timeout: 60000 }, (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
    ask.on('timeout', () => ask.destroy(new Error('timeout')));
    ask.on('error', () => { if (res.headersSent) return res.destroy(); Object.entries(origin).forEach(([k, v]) => res.setHeader(k, v)); return json(res, 502, { success: false, message: 'The store did not answer. Please try again.' }); });
    res.on('close', () => { end(); ask.destroy(); });
    req.pipe(ask);
  };
  const handle = async (req, res) => {
    const [at] = req.url.split('?'); let m;
    if (at === '/health') return json(res, 200, { status: 'OK', awake: stores.running.size, stores: stores.list().length });
    if ((m = /^\/(trials|store)\/([A-Z0-9]+)(\/(?:api\/v1|uploads|invoice)\/.*)$/.exec(req.url)) && (m[1] === 'store' ? CLIENT : CODE).test(m[2])) return toStore(req, res, m[2], m[3]);
    if (req.method === 'GET' && (m = /^\/clients\/([A-Z0-9]+)$/.exec(at))) { const found = stores.lookup(m[1]); return found ? json(res, 200, { success: true, data: found }) : json(res, 404, { success: false, message: 'Store Code not found. Please check it and try again.' }); }
    if (req.method === 'POST' && ['/open', '/state', '/demo', '/stores'].includes(at)) {
      if (!same(req.headers.authorization, `Bearer ${config.token}`)) return json(res, 401, { success: false, message: 'Not allowed' });
      const { code, ...body } = await bodyOf(req);
      if (at === '/stores') { const { do: what, ...more } = body; return json(res, 200, { success: true, data: await stores.client(what, { code, ...more }) }); }
      if (at === '/demo') return json(res, 200, { success: true, data: await stores.demo(body.do, body.country) });
      return json(res, 200, { success: true, data: at === '/open' ? await stores.open(code, body) : { done: await stores.setState(code, body) } });
    }
    return json(res, 404, { success: false, message: 'Not found' });
  };
  const server = http.createServer((req, res) => handle(req, res).catch((e) => {
    if (!e.status) console.error(e.message);
    if (res.headersSent) res.destroy(); else json(res, e.status || 500, { success: false, message: e.status ? e.message : 'The store could not be opened. Please try again.' });
  }));
  server.requestTimeout = 0;
  return { server, stores };
};

if (require.main === module) {
  const config = require('./config').fromFile();
  const { server, stores } = createServer(config);
  server.listen(config.port, '127.0.0.1', () => console.log(`Trial stores on http://127.0.0.1:${config.port}`));
  const freshen = () => stores.freshen().catch((e) => console.error(e.message));
  const keepRunning = () => stores.keepRunning().catch((e) => console.error(e.message));
  keepRunning(); setInterval(keepRunning, 15000);
  setTimeout(freshen, 5000); setInterval(freshen, 10 * 60000);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stores.close(); process.exit(0); });
}

module.exports = createServer;
