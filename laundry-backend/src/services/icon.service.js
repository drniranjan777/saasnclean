const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const logger = require('../utils/logger');
const website = require('./website.service');
const storeSms = require('./store-sms.service');
const { sequelize } = require('../config/db');
const { Category, Item } = require('../models/category.model');
const { IntegrationSetting } = require('../models/billing.model');
const { saveDataUrlImage, uploadedFilePath, UPLOADS_DIR } = require('./upload.service');

/**
 * Pictures as icons of items and categories (their image_url). A store uploads its own; ours, for every store, are added in
 * our Super Admin → Website → Icons and kept on NClean's server. A store copies ours into its own uploads the first time it
 * lists them, so an icon in use never depends on our server, nor on the icon still being offered.
 */
const OWN = 'icons'; const SHARED = 'shared-icons'; // folders in uploads
const FILE = /^[a-z0-9][a-z0-9-]{0,90}\.(png|jpg|webp)$/;
const MAX_BYTES = 2 * 1024 * 1024; // the panel and the app send 512 × 512
const MAX_SHARED = 300;
const problem = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const publicPath = (folder, file) => `/uploads/${folder}/${file}`;

/** What the bytes are, whatever the sender calls them */
const typeOf = (b) => (b.length > 12 && b.subarray(1, 4).toString('latin1') === 'PNG' ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpeg' : b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : null);
const saveIcon = async (dataUrl, folder, name) => {
  const [, said, data] = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || '')) || [];
  if (!said) throw problem(422, 'The icon must be a PNG, JPG or WebP picture');
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > MAX_BYTES) throw problem(422, 'The icon is too large (2 MB at most)');
  if (typeOf(bytes) !== said) throw problem(422, 'This file is not a picture that can be used. Use PNG, JPG or WebP.');
  const slug = String(name || '').toLowerCase().replace(/\.[a-z]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'icon';
  return saveDataUrlImage(dataUrl, folder, slug);
};

// ===== The store's own =====

const listOwn = async () => {
  const at = (n) => Number(/-(\d{13})-/.exec(n)?.[1]) || 0; // the time is in the name
  const names = (await fs.readdir(path.join(UPLOADS_DIR, OWN)).catch(() => [])).filter((n) => FILE.test(n));
  return names.sort((a, b) => at(b) - at(a)).slice(0, 200).map((file) => ({ id: file, image: publicPath(OWN, file) }));
};
const addOwn = async ({ image, name } = {}) => { const saved = await saveIcon(image, OWN, name); return { id: path.basename(saved), image: saved }; };
const removeOwn = async (file) => {
  if (!FILE.test(String(file))) throw problem(404, 'Icon not found');
  const where = { imageUrl: publicPath(OWN, file) };
  const [items, categories] = await Promise.all([Item.count({ where }), Category.count({ where })]);
  if (items + categories) throw problem(409, 'This icon is in use. Choose another icon there first.');
  await fs.unlink(uploadedFilePath(where.imageUrl)).catch(() => { throw problem(404, 'Icon not found'); });
};

// ===== Ours, on our own server =====

const LIST = 'shared_icons'; // a row of integration_settings, without secrets
const readList = async (options) => (await IntegrationSetting.findOne({ where: { provider: LIST }, ...options }))?.config?.icons || [];
const change = (fn, actorId) => sequelize.transaction(async (transaction) => {
  await IntegrationSetting.findOrCreate({ where: { provider: LIST }, defaults: { provider: LIST, config: { icons: [] } }, transaction });
  const row = await IntegrationSetting.findOne({ where: { provider: LIST }, lock: transaction.LOCK.UPDATE, transaction });
  const icons = fn(row.config?.icons || []);
  await row.update({ config: { icons }, updatedBy: actorId }, { transaction });
});
const label = (name) => {
  const text = String(name || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 40) throw problem(422, 'Give the icon a name of up to 40 letters');
  return text;
};
const view = ({ id, name }) => ({ id, name, image: publicPath(SHARED, id) });
const listShared = async () => (await readList()).map(view);
const addShared = async ({ image, name } = {}, actorId) => {
  const text = label(name);
  if ((await readList()).length >= MAX_SHARED) throw problem(409, `There can be ${MAX_SHARED} icons at most. Delete one first.`);
  const icon = { id: path.basename(await saveIcon(image, SHARED, text)), name: text };
  await change((icons) => [icon, ...icons], actorId);
  return view(icon);
};
const known = (icons, id) => { if (!icons.some((i) => i.id === id)) throw problem(404, 'Icon not found'); };
const renameShared = async (id, name, actorId) => { const text = label(name); await change((icons) => { known(icons, id); return icons.map((i) => (i.id === id ? { ...i, name: text } : i)); }, actorId); return view({ id, name: text }); };
/** No longer offered. The picture itself stays: this server's own store may be using it. */
const removeShared = (id, actorId) => change((icons) => { known(icons, id); return icons.filter((i) => i.id !== id); }, actorId);

/** For a store: one picture, as the data URL it saves */
const file = async ({ id }) => {
  const icons = await readList(); known(icons, id);
  const bytes = await fs.readFile(uploadedFilePath(publicPath(SHARED, id))).catch(() => { throw problem(404, 'Icon not found'); });
  return { data: bytes.toString('base64') };
};

// ===== Ours, seen from a store =====

const ask = async (what, body, ms) => { const res = await storeSms.post(`/store-icons/${what}`, body, ms); if (!res.ok) throw new Error(`answered ${res.status}`); return (await res.json()).data; };
const copy = async (id) => {
  const to = uploadedFilePath(publicPath(SHARED, id));
  if (await fs.access(to).then(() => true, () => false)) return;
  const bytes = Buffer.from((await ask('file', { id }, 10000)).data, 'base64');
  if (!typeOf(bytes) || bytes.length > MAX_BYTES) throw new Error(`${id} is not a picture`);
  await fs.mkdir(path.dirname(to), { recursive: true });
  const part = `${to}.${crypto.randomBytes(4).toString('hex')}`; // never half a picture
  await fs.writeFile(part, bytes); await fs.rename(part, to);
};
const fetchShared = async () => {
  const icons = (await ask('list', {}, 5000)).filter((i) => FILE.test(String(i?.id))).slice(0, MAX_SHARED);
  const here = new Set(); const queue = [...icons];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let i = queue.shift(); i; i = queue.shift()) await copy(i.id).then(() => here.add(i.id)).catch((e) => logger.error(`NClean icons: ${e.message}`)); }));
  return icons.filter((i) => here.has(i.id)).map((i) => view({ id: i.id, name: String(i.name).slice(0, 40) }));
};
let last = null; let going = null; // { at, icons }
const forget = () => { last = null; going = null; };
const sharedHere = async () => {
  if (!storeSms.central()) return website.enabled() ? listShared() : [];
  if (last && Date.now() - last.at < 60000) return last.icons;
  going = going || fetchShared().then((icons) => { last = { at: Date.now(), icons }; return icons; }).finally(() => { going = null; });
  // Without an answer the store still has its own icons, and ours that it saw before
  return going.catch((e) => { logger.error(`NClean icons: ${e.message}`); return last?.icons || []; });
};

const all = async () => { const [own, shared] = await Promise.all([listOwn(), sharedHere()]); return { own, shared }; };

/** The picture of an item or category as it is saved: undefined = leave it, null = none. `now`: what it has, always fine. */
const pictureValue = (value, now) => {
  if (value === undefined || value === now) return undefined;
  if (value === null || value === '') return null;
  if (typeof value === 'string' && value.length <= 255 && !value.includes('..') && /^(https?:\/\/[^\s"'<>\\]+|\/uploads\/[\w./-]+)$/.test(value)) return value;
  throw problem(422, 'Choose the picture again');
};
/** An app from before pictures only sends the library's icon: a new one takes the picture's place */
const pictureFor = (body, row) => (body.imageUrl === undefined && body.icon && body.icon !== row.icon ? null : pictureValue(body.imageUrl, row.imageUrl));

module.exports = { all, addOwn, removeOwn, listShared, addShared, renameShared, removeShared, file, pictureValue, pictureFor, forget };
