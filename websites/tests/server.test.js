import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { doc, site } from './fixture.js';

/** The built website against a small stand-in for the backend */
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'); const PORT = 5391; const at = `http://127.0.0.1:${PORT}`;
let backend; let child; let last;
before(async () => {
  for (const args of [['build', '--outDir', 'dist/client'], ['build', '--ssr', 'src/entry-server.jsx', '--outDir', 'dist/server']]) execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), ...args], { cwd: root, stdio: 'pipe' });
  const s = site();
  backend = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'); const send = (status, data) => { r.writeHead(status, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ success: status < 400, message: 'm', data })); };
    if (u.pathname.endsWith('/site')) return send(200, s);
    if (u.pathname.endsWith('/page')) { const p = u.searchParams.get('preview'); if (p) return p === 'good' ? send(200, { ...s.pages[3], doc: doc({ title: 'Draft' }), preview: true }) : send(404); const f = s.pages.find((x) => x.path === u.searchParams.get('path')); return f ? send(200, { ...f, minutes: 1, doc: f.key === 'login' ? doc({ blocks: [{ type: 'login', heading: 'Log in to NClean', text: 'Hello' }] }) : doc() }) : send(404); }
    last = { method: q.method, headers: q.headers }; return send(200, { ok: true });
  });
  await new Promise((ok) => { backend.listen(0, '127.0.0.1', ok); });
  child = spawn(process.execPath, ['server.js', '--production'], { cwd: root, env: { ...process.env, PORT: String(PORT), API_URL: `http://127.0.0.1:${backend.address().port}`, CONTENT_STORE: 'none' }, stdio: 'pipe' });
  for (let i = 0; i < 80; i += 1) { if (await fetch(`${at}/robots.txt`).then((r) => r.ok, () => false)) return; await new Promise((ok) => { setTimeout(ok, 100); }); }
  throw new Error('the website did not start');
});
after(() => { child?.kill(); backend?.close(); });
const get = (p, o) => fetch(at + p, { redirect: 'manual', ...o });

test('a page is finished HTML with its own head', async () => {
  const r = await get('/uae/ar'); const html = await r.text(); assert.equal(r.status, 200);
  assert.match(html, /<html lang="ar" dir="rtl"/); assert.match(html, /<title>Laundry software \| NClean<\/title>/); assert.match(html, /<strong>there<\/strong>/); assert.ok(!html.includes('Say "hi" <b>'));
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/); assert.equal((html.match(/<\/script>/g) || []).length, (html.match(/<script/g) || []).length);
});
test('missing, moved and old addresses', async () => {
  assert.equal((await get('/nope')).status, 404); assert.equal((await get('/assets/none.js')).status, 404);
  for (const [from, to] of [['/uae.html', '/uae'], ['/signup.html', '/demo'], ['/old-pos', '/pos'], ['/uae/', '/uae'], ['/uae/?a=1', '/uae?a=1']]) { const r = await get(from); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), to); }
  assert.ok(!/^\/\//.test((await get('//evil.test/')).headers.get('location') || ''));
});
test('Log in opens the store panel, the same page for every store; earlier trial accounts keep their own', async () => {
  const to = async (p) => { const r = await get(p); return [r.status, r.headers.get('location')]; };
  assert.deepEqual(await to('/login'), [302, 'https://stores.ncleanpos.com/login']); assert.deepEqual(await to('/uae/ar/login'), [302, 'https://stores.ncleanpos.com/login?lang=ar']);
  for (const p of ['/login?account=1', '/login?out=1']) { const r = await get(p); assert.equal(r.status, 200); assert.match(await r.text(), /li-email/); }
});
test('a preview is shown to its link only, never kept or indexed', async () => {
  const r = await get('/pos?preview=good'); assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  const bad = await get('/pos?preview=bad'); assert.equal(bad.status, 404); assert.match(await bad.text(), /This preview has ended/);
});
test('only the website part of the backend, and only from our own pages', async () => {
  const post = (origin, p = '/api/v1/website/login') => get(p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin && { origin }) }, body: '{}' });
  assert.equal((await post(at)).status, 200); assert.equal(last.headers['x-forwarded-for'], '127.0.0.1'); assert.equal((await post('https://evil.test')).status, 403); assert.equal((await post(at, '/api/v1/admin/login')).status, 404);
});
