const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-'));
process.env.CLIENTS_FILE = path.join(dir, 'clients.json');
const server = require('../server');
const client = require('../client');

let base;
const look = async (code) => {
  const res = await fetch(`${base}/clients/${code}`);
  return { status: res.status, body: await res.json() };
};

before(async () => {
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true }); });

test('a code not in the list is asked from the stores service; one in the list comes first', async () => {
  const seen = [];
  const trials = require('node:http').createServer((q, r) => { seen.push(q.url); const ok = ['/clients/TAAAAAAAA', '/clients/DEMO', '/clients/DEMOAE'].includes(q.url); r.statusCode = ok ? 200 : { '/clients/CLOSED': 403, '/clients/BROKEN': 500 }[q.url] || 404; r.end(JSON.stringify({ data: { name: 'Try Wash', apiUrl: 'https://stores.example.com/trials/TAAAAAAAA/api/v1', secret: 'x' } })); });
  await new Promise((done) => { trials.listen(0, '127.0.0.1', done); });
  try {
    assert.equal((await look('TAAAAAAAA')).status, 404);
    process.env.TRIALS_URL = `http://127.0.0.1:${trials.address().port}/`;
    assert.equal((await look('demo')).body.data.code, 'DEMO'); assert.equal((await look('DEMOAE')).body.data.code, 'DEMOAE'); assert.equal((await look('DEMOXX')).status, 404);
    assert.deepEqual((await look('taaaaaaaa')).body.data, { code: 'TAAAAAAAA', name: 'Try Wash', apiUrl: 'https://stores.example.com/trials/TAAAAAAAA/api/v1' });
    assert.equal((await look('TBBBBBBBB')).status, 404); assert.equal((await look('NOTRIAL')).status, 404);
    client(['add', 'TCCCCCCCC', 'Real', 'https://real.example.com/api/v1']); assert.equal((await look('TCCCCCCCC')).body.data.name, 'Real');
    assert.equal((await look('CLOSED')).status, 403); assert.equal((await look('BROKEN')).status, 503); assert.equal((await look('A-B')).status, 404);
    assert.deepEqual(seen, ['/clients/DEMO', '/clients/DEMOAE', '/clients/DEMOXX', '/clients/TAAAAAAAA', '/clients/TBBBBBBBB', '/clients/NOTRIAL', '/clients/CLOSED', '/clients/BROKEN']);
  } finally { delete process.env.TRIALS_URL; trials.closeAllConnections(); trials.close(); }
});

test('a code finds its own server, however it is typed', async () => {
  client(['add', 'alpha', 'Alpha Laundry', 'https://alpha.example.com/api/v1/']);
  client(['add', 'BETA', 'Beta Wash', 'https://beta.example.com/api/v1']);
  assert.deepEqual((await look('%20Alpha%20')).body.data, { code: 'ALPHA', name: 'Alpha Laundry', apiUrl: 'https://alpha.example.com/api/v1' });
  assert.equal((await look('beta')).body.data.apiUrl, 'https://beta.example.com/api/v1');
});

test('unknown and odd codes are not found', async () => {
  for (const c of ['GAMMA', '__proto__', 'constructor', 'toString', '%E0%A4%A', 'a%2Fb']) assert.equal((await look(c)).status, 404, c);
  assert.equal((await fetch(`${base}/clients`)).status, 404); // no list of clients
});

test('a switched-off client is refused until it is on again', async () => {
  client(['disable', 'beta']);
  assert.equal((await look('BETA')).status, 403);
  client(['enable', 'beta']);
  assert.equal((await look('BETA')).status, 200);
});

test('wrong entries are refused', () => {
  const bad = (...a) => assert.throws(() => client(['add', ...a]));
  bad('ALPHA', 'Again', 'https://x.example.com/api/v1');
  bad('TWIN', 'Same server', 'https://alpha.example.com/api/v1');
  bad('HTTP', 'No https', 'http://x.example.com/api/v1');
  bad('PATH', 'No path', 'https://x.example.com');
  bad('A-B', 'Bad code', 'https://x.example.com/api/v1');
  bad('NONAME', '', 'https://x.example.com/api/v1');
  assert.throws(() => client(['set-url', 'BETA', 'https://alpha.example.com/api/v1']));
});

test('a damaged list answers 503, and too many tries 429', async () => {
  const good = fs.readFileSync(process.env.CLIENTS_FILE);
  fs.writeFileSync(process.env.CLIENTS_FILE, '{');
  assert.equal((await look('ALPHA')).status, 503);
  fs.writeFileSync(process.env.CLIENTS_FILE, good);
  let last;
  for (let i = 0; i < 31; i++) last = await look('ALPHA');
  assert.equal(last.status, 429);
});
