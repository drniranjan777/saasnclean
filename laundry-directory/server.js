const http = require('http');
const { normalizeCode, validCode, readClients } = require('./store');

const PORT = Number(process.env.PORT) || 5050;
const HOST = process.env.HOST || '127.0.0.1'; // behind nginx; set 0.0.0.0 only to test from a phone on the same Wi-Fi
// Lookups per visitor per minute, so nobody can run through codes to list the clients
const LIMIT = 30;
const PROXIED = process.env.TRUST_PROXY === '1'; // nginx in front adds the visitor's address as the last X-Forwarded-For

let hits = new Map();
setInterval(() => { hits = new Map(); }, 60 * 1000).unref();

const visitor = (req) => {
  const forwarded = PROXIED && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return forwarded || req.socket.remoteAddress;
};

const send = (res, status, body) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    // Public data (a name and an address), read by the panel in the browser
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(body));
};
const fail = (res, status, message) => send(res, status, { success: false, message });

// Stores made in the Super Admin, the demo stores and earlier free trials are kept by laundry-trials on this machine, not in the list. Empty: none.
const findTrial = async (code) => {
  const trials = (process.env.TRIALS_URL || '').replace(/\/+$/, '');
  if (!trials || !validCode(code)) return null;
  try {
    const res = await fetch(`${trials}/clients/${code}`, { signal: AbortSignal.timeout(5000) });
    if (res.status === 403) return { off: true };
    if (res.status === 404) return null;
    if (res.status === 409) return { making: true };
    if (res.ok) return (await res.json()).data;
    throw new Error(`answer ${res.status}`);
  } catch (e) { console.error('Could not ask for a store:', e.message); return { down: true }; }
};

const server = http.createServer(async (req, res) => {
  const path = (req.url || '').split('?')[0];
  if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
  if (path === '/health') return send(res, 200, { status: 'OK' });

  const match = /^\/clients\/([^/]+)$/.exec(path);
  if (!match) return fail(res, 404, 'Not found');

  const who = visitor(req);
  const count = (hits.get(who) || 0) + 1;
  hits.set(who, count);
  if (count > LIMIT) return fail(res, 429, 'Too many tries. Please wait a minute and try again.');

  let code = '';
  try { code = normalizeCode(decodeURIComponent(match[1])); } catch { /* a broken %-code: no such client */ }
  let clients;
  try {
    clients = readClients();
  } catch (e) {
    console.error('Could not read the clients:', e.message);
    return fail(res, 503, 'Sign-in is not available right now. Please try again in a few minutes.');
  }
  const client = validCode(code) && Object.hasOwn(clients, code) ? clients[code] : null;
  const trial = client ? null : await findTrial(code);
  if (trial?.down) return fail(res, 503, 'Sign-in is not available right now. Please try again in a few minutes.');
  if (trial?.making) return fail(res, 503, 'This store is being made ready. Please try again in a minute.');
  if (client?.active === false || trial?.off) return fail(res, 403, 'This company\'s account is switched off. Please contact support.');
  if (trial) return send(res, 200, { success: true, data: { code, name: trial.name, apiUrl: trial.apiUrl } });
  if (!client) return fail(res, 404, 'Company Code not found. Please check it and try again.');
  return send(res, 200, { success: true, data: { code, name: client.name, apiUrl: client.apiUrl } });
});

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log(`Company directory on http://${HOST}:${PORT}`));
}

module.exports = server;
