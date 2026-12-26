const crypto = require('crypto');
const { sequelize } = require('../config/db');
const env = require('../config/env');
const { WebsitePage, WebsiteSettings } = require('../models/website.model');
const { SITES, cleanDoc, cleanSettings } = require('../config/website-blocks');

/**
 * The pages of our website. An edit changes the page's draft; visitors see it once it is published. The website
 * (websites/) reads the published pages from here, so a change shows there within seconds, without a new build.
 */
const enabled = () => process.env.WEBSITE_ENABLED === '1';
const siteUrl = () => (process.env.WEBSITE_URL || 'https://ncleanpos.com').replace(/\/+$/, '');
const problem = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// Addresses the website itself answers
const RESERVED = /^\/(api|uploads|assets|images|dashboard|reset-password|robots\.txt|sitemap\.xml)(\/|$)/;
const BLOG = { global: '/blog/', uae: '/uae/blog/', 'uae-ar': '/uae/ar/blog/' };

const cleanPath = (value, kind, site) => {
  let path = String(value || '').trim().toLowerCase();
  if (kind === 'post' && !path.includes('/')) path = BLOG[site] + path;
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/+$/, '') || '/';
  if (path.length > 200 || !/^\/([a-z0-9]+(-[a-z0-9]+)*(\/|$))*$/.test(path)) throw problem(422, 'The address can hold small letters, digits and -, e.g. /laundry-pos');
  if (RESERVED.test(path)) throw problem(422, `${path} is used by the website itself. Choose another address.`);
  if (kind === 'post' && !(path.startsWith(BLOG[site]) && !path.slice(BLOG[site].length).includes('/'))) throw problem(422, `An article's address starts with ${BLOG[site]}`);
  return path;
};

// ===== For the website =====

/** A hidden block is left out altogether: it must not be found in the page's source either */
const shown = (doc) => ({ ...doc, blocks: doc.blocks.filter((b) => !b.hidden) });
const words = (doc) => JSON.stringify(doc.blocks).replace(/"[a-zA-Z]+":/g, ' ').split(/\s+/).length;
/** What lists, the sitemap and the language links need of a page; its blocks are not in it */
const summary = (p, doc = p.live) => ({
  path: p.path, site: p.site, kind: p.kind, key: p.translationKey, title: doc.title, noindex: doc.seo.noindex,
  ...(p.kind === 'post' && { category: doc.category, excerpt: doc.excerpt, cover: doc.cover, art: doc.art, tone: doc.tone, author: doc.author }),
  publishedAt: p.publishedAt, updatedAt: p.liveAt,
});
const ORDER = [['sort_order', 'ASC'], ['published_at', 'DESC'], ['path', 'ASC']];

const readSettings = async () => cleanSettings((await WebsiteSettings.findByPk(1, { raw: true }))?.data || {});

/** Everything that every page needs: the menus, the contacts and the list of published pages */
const getSite = async () => {
  const [settings, pages] = await Promise.all([readSettings(), WebsitePage.findAll({ order: ORDER })]);
  const live = pages.filter((p) => p.live);
  return { url: siteUrl(), sites: SITES, settings, pages: live.map((p) => summary(p)), moved: Object.fromEntries(live.flatMap((p) => p.oldPaths.map((old) => [old, p.path]))) };
};

const signPreview = (id, until) => crypto.createHmac('sha256', env.JWT_SECRET).update(`website-preview.${id}.${until}`).digest('base64url');
const previewToken = (id) => { const until = Date.now() + 60 * 60 * 1000; return `${id}.${until}.${signPreview(id, until)}`; };
const readPreview = (token) => {
  const [id, until, sign] = String(token).split('.');
  if (!/^[0-9a-f-]{36}$/.test(id || '') || !(Number(until) > Date.now())) return null;
  const right = Buffer.from(signPreview(id, until)); const given = Buffer.from(String(sign || ''));
  return right.length === given.length && crypto.timingSafeEqual(right, given) ? id : null;
};

/** A published page by its address ({ redirect } when it has moved), or a draft with a preview token from the Super Admin */
const getPage = async (rawPath, preview) => {
  if (preview) {
    const id = readPreview(preview);
    const page = id && await WebsitePage.findByPk(id);
    if (!page) throw problem(404, 'This preview has ended. Open it again from the Super Admin.');
    return { ...summary(page, page.draft), minutes: Math.max(1, Math.round(words(page.draft) / 200)), doc: shown(page.draft), preview: true };
  }
  const path = String(rawPath || '/').slice(0, 200);
  const page = await WebsitePage.findOne({ where: { path } });
  if (page?.live) return { ...summary(page), minutes: Math.max(1, Math.round(words(page.live) / 200)), doc: shown(page.live) };
  const moved = (await WebsitePage.findAll({ where: sequelize.literal(`old_paths @> ${sequelize.escape(JSON.stringify([path]))}::jsonb`) })).find((p) => p.live);
  if (moved) return { redirect: moved.path };
  throw problem(404, 'Page not found');
};

// ===== For the Super Admin =====

const adminView = (p, full) => ({
  id: p.id, path: p.path, site: p.site, kind: p.kind, translationKey: p.translationKey || '', locked: p.locked, sortOrder: p.sortOrder, version: p.version,
  title: p.draft.title, published: !!p.live, changed: !!p.live && JSON.stringify(p.live) !== JSON.stringify(p.draft), publishedAt: p.publishedAt, liveAt: p.liveAt, updatedAt: p.updated_at,
  category: p.draft.category || '', ...(full && { draft: p.draft, previewPath: `${p.path}?preview=${previewToken(p.id)}` }),
});
const listPages = async () => (await WebsitePage.findAll({ order: [['kind', 'ASC'], ['site', 'ASC'], ...ORDER] })).map((p) => adminView(p));
const find = async (id, t) => {
  const page = /^[0-9a-f-]{36}$/i.test(id) && await WebsitePage.findByPk(id, t && { transaction: t, lock: t.LOCK.UPDATE });
  if (!page) throw problem(404, 'Page not found');
  return page;
};
/** Of each site, one block of each type as it is used now: a new block starts from it, not from empty boxes */
const samples = async () => {
  const out = Object.fromEntries(Object.keys(SITES).map((k) => [k, {}]));
  (await WebsitePage.findAll({ order: ORDER })).filter((p) => p.live && p.kind === 'page').forEach((p) => p.live.blocks.forEach((b) => { out[p.site][b.type] ??= { ...b, anchor: '', hidden: false }; }));
  return out;
};
const readPage = async (id) => adminView(await find(id), true);

const cleanKey = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 80) || null;
const cleanOrder = (v) => Math.min(9999, Math.max(-9999, Math.round(Number(v)) || 0));
const free = async (path, id, t) => {
  const other = await WebsitePage.findOne({ where: { path }, transaction: t });
  if (other && other.id !== id) throw problem(409, `${path} is already used by another page`);
};

const createPage = async ({ kind = 'page', site = 'global', path, translationKey, copyFrom, title }) => {
  if (!['page', 'post'].includes(kind) || !Object.hasOwn(SITES, site)) throw problem(422, 'Choose a page or an article, and its site');
  const source = copyFrom ? await find(copyFrom) : null;
  const doc = cleanDoc(kind, { ...(source?.draft || { blocks: kind === 'post' ? [{ type: 'sections', items: [{ heading: '', body: '' }] }] : [] }), title: title || source?.draft.title });
  if (!source) doc.seo.title = `${doc.title} | NClean`.slice(0, 120);
  const at = cleanPath(path, kind, site);
  await free(at);
  const page = await WebsitePage.create({ path: at, site, kind, translationKey: cleanKey(translationKey), draft: doc });
  return adminView(page, true);
};

/** Saves the draft. `version` is the one the editor was opened with: two people never overwrite each other unseen. */
const savePage = (id, body) => sequelize.transaction(async (t) => {
  const page = await find(id, t);
  if (Number(body.version) !== page.version) throw problem(409, 'Someone else changed this page after you opened it. Reload it, then make your change again.');
  const draft = cleanDoc(page.kind, body.draft);
  if (!page.locked && body.path !== undefined) {
    const path = cleanPath(body.path, page.kind, page.site);
    if (path !== page.path) {
      await free(path, page.id, t);
      // Links and search results with the old address keep working
      if (page.live) page.oldPaths = [...page.oldPaths.filter((p) => p !== path), page.path];
      page.path = path;
    }
  }
  if (body.translationKey !== undefined) page.translationKey = cleanKey(body.translationKey);
  if (body.sortOrder !== undefined) page.sortOrder = cleanOrder(body.sortOrder);
  page.draft = draft;
  page.version += 1;
  await page.save({ transaction: t });
  return adminView(page, true);
});

const publishPage = (id) => sequelize.transaction(async (t) => {
  const page = await find(id, t);
  if (page.draft.blocks.every((b) => b.hidden)) throw problem(422, 'Add a block before publishing');
  const now = new Date();
  Object.assign(page, { live: page.draft, liveAt: now, publishedAt: page.publishedAt || now, version: page.version + 1 });
  await page.save({ transaction: t });
  return adminView(page, true);
});
const unpublishPage = (id) => sequelize.transaction(async (t) => {
  const page = await find(id, t);
  if (page.locked) throw problem(422, 'The website needs this page: it can be changed, not taken off');
  page.live = null; page.version += 1;
  await page.save({ transaction: t });
  return adminView(page, true);
});
/** Drops the changes that were not published */
const discardDraft = (id) => sequelize.transaction(async (t) => {
  const page = await find(id, t);
  if (!page.live) throw problem(422, 'This page has never been published');
  page.draft = page.live; page.version += 1;
  await page.save({ transaction: t });
  return adminView(page, true);
});
const deletePage = async (id) => {
  const page = await find(id);
  if (page.locked) throw problem(422, 'The website needs this page: it can be changed, not deleted');
  await page.destroy();
  return page.path;
};

const saveSettings = async (data) => {
  const clean = cleanSettings(data);
  await WebsiteSettings.upsert({ id: 1, data: clean });
  return clean;
};

/**
 * From "free trial" to "book a demo" (scripts/website-content/trial-to-demo.js), in what is published and in the drafts.
 * The sign-up pages become the demo pages; their old addresses lead there. Returns the changed pages, and the texts of
 * ours that still speak of a trial because someone had changed them. Run again, it changes nothing.
 */
const trialToDemo = () => sequelize.transaction(async (t) => {
  const { LINKS, toDemo, stillTrial } = require('../../scripts/website-content/trial-to-demo');
  const changed = []; const left = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const settings = await WebsiteSettings.findByPk(1, { transaction: t, lock: t.LOCK.UPDATE });
  if (settings) {
    const data = cleanSettings(toDemo(settings.data));
    if (!same(data, cleanSettings(settings.data))) { settings.data = data; await settings.save({ transaction: t }); changed.push('menus and settings'); }
    stillTrial(data).forEach((text) => left.push(['menus and settings', text]));
  }
  for (const page of await WebsitePage.findAll({ order: ORDER, transaction: t, lock: t.LOCK.UPDATE })) {
    const convert = (doc) => doc && cleanDoc(page.kind, toDemo(doc));
    const draft = convert(page.draft); const live = convert(page.live);
    const path = Object.hasOwn(LINKS, page.path) && draft.blocks.some((b) => b.type === 'demo') ? LINKS[page.path] : page.path;
    if (path !== page.path) {
      await free(path, page.id, t);
      Object.assign(page, { path, oldPaths: [...page.oldPaths, page.path], translationKey: page.translationKey === 'signup' ? 'demo' : page.translationKey });
    }
    if (page.changed() || !same(draft, cleanDoc(page.kind, page.draft)) || (live && !same(live, cleanDoc(page.kind, page.live)))) {
      Object.assign(page, { draft, live, version: page.version + 1, ...(live && { liveAt: new Date() }) });
      await page.save({ transaction: t });
      changed.push(path);
    }
    new Set([...stillTrial(draft), ...stillTrial(live)]).forEach((text) => left.push([path, text]));
  }
  return { changed, left };
});

/** The first pages (scripts/website-content), only those whose address isn't there yet. Returns what was added. */
const addMissing = async () => {
  const { PAGES, SETTINGS } = require('../../scripts/website-content/pages');
  const posts = require('../../scripts/website-content/posts');
  const added = [];
  await sequelize.transaction(async (t) => {
    const [, made] = await WebsiteSettings.findOrCreate({ where: { id: 1 }, defaults: { id: 1, data: cleanSettings(SETTINGS) }, transaction: t });
    if (made) added.push('menus and settings');
    for (const [i, p] of [...PAGES, ...posts].entries()) {
      const doc = cleanDoc(p.kind, p.doc);
      // Articles a minute apart, so the order they are written in stays
      const at = new Date(Date.now() - i * 60000);
      const [, isNew] = await WebsitePage.findOrCreate({
        where: { path: p.path },
        defaults: { path: p.path, site: p.site, kind: p.kind, locked: p.locked, translationKey: p.translationKey || null, draft: doc, live: doc, publishedAt: at, liveAt: at }, transaction: t,
      });
      if (isNew) added.push(p.path);
    }
    // A page that came later gets its link in the footers of a website that is already there, once
    if (!made && added.includes('/delete-account')) {
      const settings = await WebsiteSettings.findByPk(1, { transaction: t, lock: t.LOCK.UPDATE });
      const data = cleanSettings(settings.data);
      const first = Object.keys(SITES).filter((site) => data[site].legal.length < 6 && !data[site].legal.some((l) => l.href === '/delete-account'));
      first.forEach((site) => data[site].legal.push(SETTINGS[site].legal.find((l) => l.href === '/delete-account')));
      if (first.length) { settings.data = data; await settings.save({ transaction: t }); added.push('link in the footer'); }
    }
  });
  return added;
};

module.exports = { enabled, siteUrl, problem, getSite, getPage, readSettings, saveSettings, listPages, samples, readPage, createPage, savePage, publishPage, unpublishPage, discardDraft, deletePage, addMissing, trialToDemo };
