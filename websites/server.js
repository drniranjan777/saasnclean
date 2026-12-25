/**
 * The website's own small server. It asks the backend for the pages kept in the Super Admin, and sends each page as
 * finished HTML with its own title, description and links, so Google and shared links see everything without JavaScript.
 *
 *   npm run dev                     while working on it
 *   npm run build && npm start      live
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createContent } from './server/content.js';
import { oldAddress, robots, sitemap } from './server/seo-files.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(dir, '.env')); } catch { /* no .env: the values below */ }
const live = process.argv.includes('--production');
const PORT = Number(process.env.PORT) || 5180;
const API = new URL(process.env.API_URL || 'http://127.0.0.1:5002');
const content = createContent({ api: API.origin, store: process.env.CONTENT_STORE === 'none' ? '' : path.join(dir, '.cache', 'content.json') }); // none: in the tests

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // nginx on this machine

app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' });
  if (live) res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
  next();
});

// ===== The backend, through this address: sign-up, log in, and the pictures added in the Super Admin =====

const toBackend = (req, res) => {
  // The session cookie works only from our own pages
  const origin = req.headers.origin;
  if (origin && !['GET', 'HEAD'].includes(req.method)) {
    let host = ''; try { host = new URL(origin).host; } catch { /* "null" */ }
    if (host !== req.headers.host) return res.status(403).json({ success: false, message: 'Not allowed from another website' });
  }
  const headers = { accept: 'application/json', 'x-forwarded-for': String(req.ip).replace(/^::ffff:/, ''), 'x-forwarded-proto': req.protocol };
  for (const h of ['content-type', 'content-length', 'cookie', 'user-agent', 'if-none-match', 'if-modified-since', 'range']) if (req.headers[h]) headers[h] = req.headers[h];
  const ask = (API.protocol === 'https:' ? https : http).request(new URL(req.originalUrl, API), { method: req.method, headers, timeout: 30000 }, (answer) => {
    const keep = { ...answer.headers };
    for (const h of ['connection', 'keep-alive', 'transfer-encoding', 'content-security-policy', 'access-control-allow-origin', 'x-powered-by']) delete keep[h];
    res.writeHead(answer.statusCode, keep);
    answer.pipe(res);
  });
  ask.on('timeout', () => ask.destroy(new Error('timeout')));
  ask.on('error', () => { if (!res.headersSent) res.status(502).json({ success: false, message: 'The service can’t be reached right now. Please try again in a minute.' }); else res.destroy(); });
  res.on('close', () => ask.destroy());
  req.pipe(ask);
  return undefined;
};
app.use((req, res, next) => (/^\/(api\/v1\/website|uploads)\//.test(req.path) ? toBackend(req, res) : next()));
app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'Not found' }));

app.get('/robots.txt', async (req, res) => { const site = await content.site().catch(() => null); res.type('text').send(robots(site)); });
app.get('/sitemap.xml', async (req, res, next) => { try { res.type('application/xml').send(sitemap(await content.site())); } catch (e) { next(e); } });

// ===== Pages =====

let vite; let builtTemplate; let builtRender;
if (live) {
  const client = path.join(dir, 'dist', 'client');
  builtTemplate = fs.readFileSync(path.join(client, 'index.html'), 'utf8');
  builtRender = (await import('./dist/server/entry-server.js')).render;
  app.use('/assets', express.static(path.join(client, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(client, { index: false, maxAge: '1d' }));
} else {
  vite = await (await import('vite')).createServer({ root: dir, server: { middlewareMode: true, hmr: { port: PORT + 1000 } }, appType: 'custom' });
  app.use(vite.middlewares);
}

const page = async (req, res) => {
  const old = oldAddress(req.path);
  if (old) return res.redirect(301, old + req.url.slice(req.path.length));
  if (req.path !== '/' && req.path.endsWith('/')) return res.redirect(301, req.path.replace(/\/+$/, '').replace(/^\/{2,}/, '/') + req.url.slice(req.path.length) || '/');
  const site = await content.site();
  if (site.moved[req.path]) return res.redirect(301, site.moved[req.path]);
  const preview = typeof req.query.preview === 'string' ? req.query.preview : '';
  const data = { site, path: req.path, year: new Date().getFullYear(), page: null };
  if (preview) data.page = await content.preview(preview);
  else if (site.pages.some((p) => p.path === req.path)) data.page = await content.page(req.path);

  // Log in opens the store panel, the same page for every store (the browser does the same for a click inside the website)
  const login = !preview && !('account' in req.query || 'out' in req.query) && data.page?.doc?.blocks.some((b) => b.type === 'login' && !b.hidden) && site.settings.contact.storePanel;
  if (login) return res.set('Cache-Control', 'no-store').redirect(302, `${login.replace(/\/+$/, '')}/login${site.sites[data.page.site]?.lang === 'ar' ? '?lang=ar' : ''}`);

  const template = live ? builtTemplate : await vite.transformIndexHtml(req.originalUrl, fs.readFileSync(path.join(dir, 'index.html'), 'utf8'));
  const render = live ? builtRender : (await vite.ssrLoadModule('/src/entry-server.jsx')).render;
  const out = render(data, req.originalUrl);
  const fill = { lang: out.lang, dir: out.dir, head: out.head, app: out.html, data: `<script type="application/json" id="page-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>` };
  res.status(out.status).set('Cache-Control', 'no-cache');
  if (preview) res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
  return res.type('html').send(template.replace(/<!--(lang|dir|head|app|data)-->/g, (_, k) => fill[k]));
};
app.get('*', (req, res, next) => page(req, res).catch(next));

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (vite) vite.ssrFixStacktrace(err);
  const status = err.status === 404 ? 404 : (err.status || err.statusCode) === 400 ? 400 : 503;
  if (status === 503) console.error(`[website] ${req.path}: ${live ? err.message : err.stack}`);
  if (res.headersSent) return res.destroy();
  return res.status(status).set('Retry-After', '60').type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>NClean</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#e8f4fb;color:#0d2a52;font:18px/1.5 'Segoe UI',Tahoma,sans-serif;text-align:center"><main style="padding:24px"><img src="/images/nclean-logo.png" alt="NClean" width="200"><h1 style="font-size:28px;color:#072c5a">${status === 404 ? (req.query.preview ? 'This preview has ended' : 'This page isn’t here') : 'We will be right back'}</h1><p>${status === 404 ? (req.query.preview ? 'Open it again from the Super Admin.' : 'It may have moved.') : 'Please try again in a minute.'}</p></main></body></html>`);
});

const server = app.listen(PORT, () => console.log(`NClean website on http://localhost:${PORT}  (backend: ${API.origin}${live ? '' : ', development'})`));
const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
