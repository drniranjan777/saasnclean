import test from 'node:test';
import assert from 'node:assert/strict';
import { createContent } from '../server/content.js';
import { oldAddress, robots, sitemap } from '../server/seo-files.js';
import { headOf } from '../src/lib/head.js';
import { inline, parse, safeHref } from '../src/lib/rich.js';
import { doc, page, site } from './fixture.js';

const answer = (status, data) => ({ ok: status < 400, status, json: async () => ({ data, message: 'x' }) });
test('one question to the backend for many visitors, and the last copy when it is down', async () => {
  let asked = 0; let now = 1e6; let up = true; let found = true;
  const c = createContent({ api: 'http://b', store: '', now: () => now, fetchImpl: async () => { asked += 1; if (!up) throw new Error('down'); return found ? answer(200, { n: asked }) : answer(404); } });
  const all = await Promise.all([c.site(), c.site(), c.site()]); assert.equal(asked, 1); assert.deepEqual(all[2], { n: 1 });
  now += 20000; assert.deepEqual(await c.site(), { n: 2 });
  up = false; now += 20000; assert.deepEqual(await c.site(), { n: 2 }); const before = asked; await c.site(); assert.equal(asked, before, 'a server in trouble is not asked at once again');
  await assert.rejects(c.page('/never-seen')); up = true; await c.page('/a'); found = false; now += 20000; assert.equal(await c.page('/a'), null, 'a page taken off is gone');
});

test('the head of a page', () => {
  const s = site(); const head = headOf({ site: s, path: '/uae', page: { ...s.pages[1], doc: doc() } });
  const get = (k, v) => head.filter(([, a]) => a[k] === v);
  assert.equal(head[0][2], 'Laundry software | NClean'); assert.equal(get('rel', 'canonical')[0][1].href, 'https://ncleanpos.com/uae');
  assert.deepEqual(get('rel', 'alternate').map(([, a]) => a.hreflang), ['en', 'en-AE', 'ar-AE', 'x-default']);
  const json = get('type', 'application/ld+json').map(([, , t]) => { assert.ok(!t.includes('</script')); return JSON.parse(t); });
  assert.deepEqual(json.find((j) => j['@type'] === 'SoftwareApplication').offers.map((o) => o.priceCurrency), ['AED']);
  assert.equal(json.find((j) => j['@type'] === 'FAQPage').mainEntity[0].acceptedAnswer.text, 'Yes, see this');
  assert.ok(!get('name', 'google-site-verification').length); assert.equal(headOf({ site: s, path: '/', page: { ...s.pages[0], doc: doc() } }).filter(([, a]) => a.name === 'google-site-verification').length, 1);
  const seen = headOf({ site: s, path: '/uae', page: { ...s.pages[1], preview: true, doc: doc() } }); assert.match(seen.find(([, a]) => a.name === 'robots')[1].content, /^noindex/); assert.ok(!seen.some(([, a]) => a.rel === 'alternate'));
});

test('sitemap and robots', () => {
  const s = site(); const xml = sitemap(s);
  assert.equal(xml.match(/<url>/g).length, 4); assert.ok(!xml.includes('/hidden')); assert.ok(xml.includes('<loc>https://ncleanpos.com/</loc>')); assert.match(robots(s), /Sitemap: https:\/\/ncleanpos\.com\/sitemap\.xml/);
  assert.equal(sitemap({ ...s, pages: [page('/a', 'global')] }).includes('hreflang'), false);
  assert.equal(oldAddress('/uae-ar.html'), '/uae/ar'); assert.equal(oldAddress('/constructor'), null);
});

test('text of the Super Admin', () => {
  assert.deepEqual(inline('a **b** [c](/d)'), [{ text: 'a ' }, { bold: 'b' }, { text: ' ' }, { link: 'c', href: '/d' }]);
  assert.deepEqual(parse('Mail {{email}}\n\n- x\n- y\n\nWe are {{companyName}}', { email: 'a@b.c' }), [{ lines: ['Mail a@b.c'] }, { list: ['x', 'y'] }]);
  for (const bad of ['javascript:alert(1)', '//evil.test', '/\\evil.test', 'data:text/html,x']) assert.equal(safeHref(bad), '');
  for (const good of ['/a', '#b', 'https://x.test', 'mailto:a@b.c', 'tel:+971']) assert.equal(safeHref(good), good);
});
