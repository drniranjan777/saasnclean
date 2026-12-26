/**
 * Starting data for a new store: pickup times and GST switched off. A client's catalogue starts empty: the owner adds the own
 * categories and items. Only a trial or the demo store (TRIAL_STORE=1) gets a small sample. A list that already has something is left alone.
 * Used by scripts/new-client.js.  (database/seeds is for development: it adds test customers and orders.)
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { randomUUID: uuid } = require('crypto');
const { sequelize } = require('../src/config/db');
const { TAX } = require('../src/config/store-country');

const SLOTS = [['08:00', '10:00', '08:00 AM - 10:00 AM'], ['10:00', '12:00', '10:00 AM - 12:00 PM'], ['12:00', '14:00', '12:00 PM - 02:00 PM'], ['18:00', '21:00', '06:00 PM - 09:00 PM']];
const CATALOGUE = [
  { name: 'Garment', slug: 'garment', icon: 'shirt', groups: [
    { name: 'Woman', slug: 'woman', color: '#E8A87C', items: [["Women's Shirt", 40], ["Women's T-shirt", 40], ["Women's Trousers", 50], ['Skirt', 45], ['Dress', 100], ["Women's Blazer", 120]] },
    { name: 'Man', slug: 'man', color: '#E27D60', items: [['Shirt', 40], ['T-shirt', 40], ['Trousers', 50], ['Blazer', 120]] },
    { name: 'Kids', slug: 'kids', color: '#85CDCA', items: [['Kids Shirt', 30], ['Kids Trousers', 30]] },
  ] },
  { name: 'Bedsheets', slug: 'bedsheets', icon: 'bed', items: [['Bedsheet', 250], ['Pillow Cover', 30]] },
  { name: 'Curtains', slug: 'curtains', icon: 'curtain', items: [['Window Curtain', 150], ['Door Curtain', 200]] },
];

const main = () => sequelize.transaction(async (transaction) => {
  const qi = sequelize.getQueryInterface();
  const now = new Date();
  const row = (values, i) => ({ id: uuid(), ...values, sort_order: i + 1, is_active: true, created_at: now, updated_at: now });
  const empty = async (table) => (await sequelize.query(`SELECT 1 FROM ${table} LIMIT 1`, { transaction }))[0].length === 0;

  if (await empty('time_slots')) {
    await qi.bulkInsert('time_slots', SLOTS.map(([start_time, end_time, label], i) => row({ start_time, end_time, label, max_bookings: 20 }, i)), { transaction });
  }
  // GST stays off until the owner puts in the GSTIN and switches it on (the table's own default is on, at 18%)
  if (await empty('gst_settings')) {
    await qi.bulkInsert('gst_settings', [{ id: uuid(), is_enabled: false, ...(TAX.split ? {} : { gst_rate: TAX.rate, hsn_code: null }), created_at: now, updated_at: now }], { transaction });
  }
  if (process.env.TRIAL_STORE === '1' && await empty('categories') && await empty('items')) {
    const items = [];
    for (const [i, { groups = [], items: own = [], ...c }] of CATALOGUE.entries()) {
      const category = row(c, i);
      await qi.bulkInsert('categories', [category], { transaction });
      own.forEach(([name, price], n) => items.push(row({ category_id: category.id, sub_category_id: null, name, price }, n)));
      for (const [g, { items: list, ...s }] of groups.entries()) {
        const group = row({ category_id: category.id, ...s }, g);
        await qi.bulkInsert('sub_categories', [group], { transaction });
        list.forEach(([name, price], n) => items.push(row({ category_id: category.id, sub_category_id: group.id, name, price }, n)));
      }
    }
    await qi.bulkInsert('items', items, { transaction });
  }
});

main().then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
