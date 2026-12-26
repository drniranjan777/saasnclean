/**
 * The catalogue of one store, Al Qima Laundry (مصبغة القمة), Ras Al Khaimah: 3 services, 12 items with pictures, and a
 * price for every item and service, "not set" until the owner enters it in the panel (Services → Prices).
 *
 *   DB_NAME=nclean_store_alqima … UPLOADS_DIR=<the store's uploads> ICONS_DIR=<our shared-icons> node scripts/alqima-catalogue.js
 *
 * Refuses every other database. Safe to run again: it only adds what is missing, and never changes a price, a name or
 * a picture the owner has changed since. Old services and items are switched off, not deleted.
 */
const fs = require('fs');
const path = require('path');
const { sequelize } = require('../src/config/db');
const { Category, Item } = require('../src/models/category.model');
const { Service, ServiceItemPrice } = require('../src/models/billing.model');
const { getRows, saveSettings } = require('../src/services/invoice-settings.service');

const STORES = ['nclean_store_alqima', 'nclean_check_alqima']; // the store, and its copy for trying this out
const CLOTHES = 'f84dd84a-9275-4248-aa58-7b56e7dd9b7c'; // the store's own category for clothes
const id = (n) => `a1910a00-0000-4000-8000-${String(n).padStart(12, '0')}`; // the same rows every time

const SERVICES = [
  [id(1), 'IRONING_ONLY', 'Ironing Only', 'كي فقط', 'iron'],
  [id(2), 'WASHING_ONLY', 'Washing Only', 'غسيل فقط', 'washing'],
  [id(3), 'WASHING_IRONING', 'Washing + Ironing', 'غسيل وكي', 'washing'],
];
const DEFAULT = id(3);
// Shirt, Trousers and T-shirt were in the catalogue already: the same rows, so their past orders stay with them
const ITEMS = [
  [id(101), 'Kandura', 'كندورة', 'kandura-1798256711593-f9e869bd.webp'],
  [id(102), 'Ghutra', 'غترة', 'ghutra-1798256744680-1b6ceae1.webp'],
  [id(103), 'Izar (Waist Wrap)', 'إزار', 'izar-waist-wrap-1798256777766-58ecf6a7.webp'],
  [id(104), 'Blanket', 'بطانية', 'blanket-1798256866103-5b18e2f1.webp'],
  [id(105), 'Military Uniform', 'زي عسكري', 'military-uniform-1798256913682-7e2e65fc.webp'],
  [id(106), 'Abaya', 'عباية', 'abaya-1798256935758-b60fc57f.webp'],
  [id(107), 'Sheila', 'شيلة', 'sheila-1798256960182-eca8edd1.webp'],
  [id(108), 'Makhwar', 'مخور', 'makhwar-1798256980536-95ebae70.webp'],
  ['91f7dbbd-2a5c-4bd3-8584-c4b26afbbc50', 'Shirt', 'قميص', 'shirt-1798257001382-d36cd91b.webp'],
  ['2641ee38-b0c8-4fe9-9843-8ded91266461', 'Trousers', 'بنطلون', 'trousers-1798257022651-98c61f1d.webp'],
  ['04794a21-1f84-49e0-8418-59c9f2cd02a4', 'T-shirt', 'تي شيرت', 't-shirt-1798257045509-913d6108.webp'],
  [id(112), 'Suit', 'بدلة', 'suit-1798257063728-3e2f0f7f.webp'],
];

const stop = (message) => { throw new Error(`Nothing was changed: ${message}`); };

const copyPictures = () => {
  const { UPLOADS_DIR, ICONS_DIR } = process.env;
  if (!UPLOADS_DIR || !ICONS_DIR) stop('UPLOADS_DIR and ICONS_DIR are needed');
  const missing = ITEMS.map(([, , , file]) => file).filter((file) => !fs.existsSync(path.join(ICONS_DIR, file)));
  if (missing.length) stop(`pictures not found: ${missing.join(', ')}`);
  const to = path.join(UPLOADS_DIR, 'shared-icons');
  fs.mkdirSync(to, { recursive: true });
  for (const [, , , file] of ITEMS) if (!fs.existsSync(path.join(to, file))) fs.copyFileSync(path.join(ICONS_DIR, file), path.join(to, file));
};

const main = () => sequelize.transaction(async (transaction) => {
  const [[{ db }]] = await sequelize.query('SELECT current_database() AS db', { transaction });
  if (!STORES.includes(db)) stop(`this is for Al Qima Laundry only, not ${db}`);
  await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('alqima-catalogue'))", { transaction });

  const first = !await Service.findByPk(DEFAULT, { transaction });
  const added = { services: 0, items: 0, prices: 0 };
  if (first) {
    if (!await Category.findByPk(CLOTHES, { transaction })) stop('the category for clothes is not there any more');
    const ids = ITEMS.map(([itemId]) => itemId);
    const twins = (await Item.findAll({ where: { isActive: true }, transaction }))
      .filter((i) => !ids.includes(i.id) && ITEMS.some(([, name]) => name.toLowerCase() === i.name.trim().toLowerCase()));
    if (twins.length) stop(`the store already has ${twins.map((i) => i.name).join(', ')}`);
  }
  copyPictures();

  if (first) { // the old ones go off once: what the owner switches on again later stays on
    await Service.update({ isActive: false, isDefault: false, sortOrder: sequelize.literal('COALESCE(sort_order, 0) + 100') }, { where: {}, transaction }); // listed after the new ones
    await Item.update({ isActive: false }, { where: {}, transaction });
    await Category.update({ isActive: false }, { where: {}, transaction });
    await Category.update({ isActive: true }, { where: { id: CLOTHES }, transaction });
  }
  for (const [at, [serviceId, code, name, nameAr, icon]] of SERVICES.entries()) {
    const [, created] = await Service.findOrCreate({ where: { id: serviceId }, defaults: { code, name, nameAr, icon, isDefault: serviceId === DEFAULT, isActive: true, sortOrder: at + 1 }, transaction });
    added.services += created ? 1 : 0;
  }
  for (const [at, [itemId, name, nameAr, file]] of ITEMS.entries()) {
    const values = { categoryId: CLOTHES, subCategoryId: null, name, nameAr, imageUrl: `/uploads/shared-icons/${file}`, servicePricesOnly: true, isActive: true, sortOrder: at + 1 };
    const [item, created] = await Item.findOrCreate({ where: { id: itemId }, defaults: { ...values, price: 0 }, transaction });
    if (first && !created) await item.update(values, { transaction });
    added.items += created || first ? 1 : 0;
    for (const [serviceId] of SERVICES) {
      const [, made] = await ServiceItemPrice.findOrCreate({ where: { serviceId, itemId }, defaults: { price: 0, isAvailable: true, priceSet: false }, transaction });
      added.prices += made ? 1 : 0;
    }
  }
  if (first) { // the pictures on printed invoices; a switch in Invoice settings
    const { global } = await getRows(null, transaction);
    const settings = global?.settings || {};
    await saveSettings(null, { ...settings, show: { ...(settings.show || {}), itemPictures: true } }, null, transaction);
  }
  const count = { services: await Service.count({ where: { isActive: true }, transaction }), items: await Item.count({ where: { isActive: true }, transaction }), prices: await ServiceItemPrice.count({ transaction }), notSet: await ServiceItemPrice.count({ where: { priceSet: false }, transaction }) };
  return { db, first, added, now: count };
});

main().then((r) => console.log(JSON.stringify(r))).catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => sequelize.close());
