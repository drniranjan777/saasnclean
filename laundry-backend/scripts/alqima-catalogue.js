/**
 * The catalogue of one store, Al Qima Laundry (مصبغة القمة), Ras Al Khaimah: 3 services, 14 items with pictures
 * and their prices (blank until the owner enters them in the panel, Services → Prices), no VAT and no other charge.
 *
 *   DB_NAME=nclean_store_alqima … UPLOADS_DIR=<the store's uploads> ICONS_DIR=<our shared-icons> node scripts/alqima-catalogue.js
 *
 * Refuses every other database. Safe to run again: the names, prices and charges are applied once,
 * a price the owner entered before that stays, and nothing the owner changes afterwards is touched. Old services and items are switched off, not deleted.
 */
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { sequelize } = require('../src/config/db');
const { Category, Item } = require('../src/models/category.model');
const { Service, ServiceItemPrice } = require('../src/models/billing.model');
const GstSettings = require('../src/models/gst-settings.model');
const { DeliveryChargeRule, AdminAuditLog } = require('../src/models/pickup.model');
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
// name, Arabic name, picture, prices in the order of SERVICES: null = not set yet, NA = the service isn't offered for it.
// Shirt, Trousers and T-shirt were in the catalogue already: the same rows, so their past orders stay with them
const NA = 'NA';
const ITEMS = [
  [id(101), 'Kandura', 'كندورة', 'kandura-1798256711593-f9e869bd.webp', [2, null, 4]],
  [id(102), 'Ghutra', 'غترة', 'ghutra-1798256744680-1b6ceae1.webp', [2, null, 4]],
  [id(103), 'Izar (Waist Wrap)', 'إزار', 'izar-waist-wrap-1798256777766-58ecf6a7.webp', [2, null, 3]],
  [id(104), 'Large Blanket', 'بطانية كبيرة', 'large-blanket-1798260546237-a091d4af.webp', [NA, null, 20]], // was Blanket
  [id(113), 'Medium Blanket', 'بطانية متوسطة', 'medium-blanket-1798260565113-a5c41d7b.webp', [NA, null, 15]],
  [id(114), 'Small Blanket', 'بطانية صغيرة', 'small-blanket-1798260582305-c5203eed.webp', [NA, null, 10]],
  [id(105), 'Military Uniform', 'زي عسكري', 'military-uniform-1798256913682-7e2e65fc.webp', [4, null, 8]],
  [id(106), 'Abaya', 'عباية', 'abaya-1798256935758-b60fc57f.webp', [5, null, 8]],
  [id(107), 'Sheila', 'شيلة', 'sheila-1798256960182-eca8edd1.webp', [2, null, 4]],
  [id(108), 'Makhwar', 'مخور', 'makhwar-1798256980536-95ebae70.webp', [5, null, 8]],
  ['91f7dbbd-2a5c-4bd3-8584-c4b26afbbc50', 'Shirt', 'قميص', 'shirt-1798257001382-d36cd91b.webp', [2, null, 4]],
  ['2641ee38-b0c8-4fe9-9843-8ded91266461', 'Trousers', 'بنطلون', 'trousers-1798257022651-98c61f1d.webp', [2, null, 4]],
  ['04794a21-1f84-49e0-8418-59c9f2cd02a4', 'T-Shirt (L)', 'تي شيرت', 't-shirt-1798257045509-913d6108.webp', [2, null, 4]], // was T-shirt
  [id(112), 'Suit', 'بدلة', 'suit-1798257063728-3e2f0f7f.webp', [2, null, 4]],
];
const PRICED = 'alqima-catalogue-priced'; // in the audit log: the names, prices and charges below were applied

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
  const pricing = !await AdminAuditLog.findOne({ where: { action: PRICED }, transaction });
  const done = { services: 0, newItems: 0, prices: 0, kept: [] };
  if (first && !await Category.findByPk(CLOTHES, { transaction })) stop('the category for clothes is not there any more');
  copyPictures();

  if (first) { // the old ones go off once: what the owner switches on again later stays on
    await Service.update({ isActive: false, isDefault: false, sortOrder: sequelize.literal('COALESCE(sort_order, 0) + 100') }, { where: {}, transaction }); // listed after the new ones
    await Item.update({ isActive: false }, { where: {}, transaction });
    await Category.update({ isActive: false }, { where: {}, transaction });
    await Category.update({ isActive: true }, { where: { id: CLOTHES }, transaction });
  }
  for (const [at, [serviceId, code, name, nameAr, icon]] of SERVICES.entries()) {
    const [, created] = await Service.findOrCreate({ where: { id: serviceId }, defaults: { code, name, nameAr, icon, isDefault: serviceId === DEFAULT, isActive: true, sortOrder: at + 1 }, transaction });
    done.services += created ? 1 : 0;
  }
  if (pricing) {
    const all = await Item.findAll({ transaction });
    for (const [at, [itemId, name, nameAr, file, prices]] of ITEMS.entries()) {
      const values = { categoryId: CLOTHES, subCategoryId: null, name, nameAr, imageUrl: `/uploads/shared-icons/${file}`, servicePricesOnly: true, isActive: true, sortOrder: at + 1 };
      // The store's own row: ours, else one the owner added under the same name
      const same = all.filter((i) => i.id !== itemId && i.name.trim().toLowerCase() === name.toLowerCase());
      let item = all.find((i) => i.id === itemId);
      if ((item && same.some((i) => i.isActive)) || same.length > 1) stop(`the store has more than one ${name}`);
      item = item || same[0];
      if (item) await item.update(values, { transaction });
      else { item = await Item.create({ id: itemId, ...values, price: 0 }, { transaction }); done.newItems += 1; }
      for (const [n, [serviceId, , service]] of SERVICES.entries()) {
        const wanted = { price: prices[n] === NA ? null : prices[n], isAvailable: prices[n] !== NA };
        const [row, created] = await ServiceItemPrice.findOrCreate({ where: { serviceId, itemId: item.id }, defaults: wanted, transaction });
        if (!created && row.price !== null) { // the owner was first
          if (Number(row.price) !== wanted.price) done.kept.push(`${name}, ${service}: ${row.price}`);
        } else {
          if (!created) await row.update(wanted, { transaction });
          done.prices += wanted.price === null ? 0 : 1;
        }
      }
    }
    // No VAT and no other charge
    await GstSettings.update({ isEnabled: false, gstRate: 0 }, { where: {}, transaction });
    await DeliveryChargeRule.update({ deliveryCharge: 0, pickupCharge: 0 }, { where: {}, transaction });
    const settings = (await getRows(null, transaction)).global?.settings || {};
    await saveSettings(null, { ...settings, invoiceTitle: 'Invoice', show: { ...(settings.show || {}), itemPictures: true } }, null, transaction);
    await AdminAuditLog.create({ action: PRICED, entity: 'catalogue', after: done }, { transaction });
  }
  const count = (where) => ServiceItemPrice.count({ where, transaction });
  return {
    db, first, pricing, done,
    now: {
      services: await Service.count({ where: { isActive: true }, transaction }), items: await Item.count({ where: { isActive: true }, transaction }),
      set: await count({ price: { [Op.ne]: null } }), blank: await count({ price: null, isAvailable: true }), notOffered: await count({ isAvailable: false }),
    },
  };
});

main().then((r) => console.log(JSON.stringify(r))).catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => sequelize.close());
