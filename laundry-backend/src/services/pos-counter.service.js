const { sequelize } = require('../config/db');
const GstSettings = require('../models/gst-settings.model');
const { IN_INDIA } = require('../config/store-country');
const { DIGITS, searchDigits } = require('../utils/phone');
const { Location } = require('../models/location.model');
const { Service, ServiceItemPrice } = require('../models/billing.model');
const { getEffectiveSettings } = require('./invoice-settings.service');

/**
 * What the billing page needs about a store besides its catalogue: GST, round-off, the tag format and the active
 * services with their own item prices. An item without a service price uses the store's price
 * (GET /categories/:id/items?locationId=), like defaultPrice in garment.service. null when there is no such store.
 */
const counterConfig = async (locationId) => {
  const location = await Location.findByPk(locationId, { attributes: ['id', 'name', 'code'] });
  if (!location) return null;
  const [gst, settings, services] = await Promise.all([
    GstSettings.findOne(),
    getEffectiveSettings(location.id),
    Service.findAll({ where: { isActive: true }, attributes: ['id', 'name', 'nameAr', 'code', 'icon', 'isDefault'], order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
  ]);
  const rows = services.length
    ? await ServiceItemPrice.findAll({ where: { serviceId: services.map(s => s.id) }, attributes: ['serviceId', 'itemId', 'price', 'isAvailable'], raw: true })
    : [];
  const prices = new Map(services.map(s => [s.id, {}]));
  for (const r of rows) prices.get(r.serviceId)[r.itemId] = { price: Number(r.price), isAvailable: r.isAvailable && r.price !== null, ...(r.isAvailable && r.price === null && { notSet: true }) }; // an app that doesn't know notSet doesn't offer it
  const { brand, format, labelSize } = settings.tag;
  return {
    location: { id: location.id, name: location.name, code: location.code },
    gst: { enabled: Boolean(gst?.isEnabled), rate: Number(gst?.gstRate) || 0, type: gst?.gstType === 'inclusive' ? 'inclusive' : 'exclusive' },
    roundOff: Boolean(settings.roundOff),
    tag: { brand, format, labelSize },
    services: services.map(s => ({ id: s.id, name: s.name, ...(s.nameAr && { nameAr: s.nameAr }), code: s.code, icon: s.icon, isDefault: s.isDefault, prices: prices.get(s.id) })),
  };
};

const LIMIT = 8;
const PHONE10 = (column) => `RIGHT(regexp_replace(${column}, '\\D', '', 'g'), ${DIGITS})`;

/**
 * Customers by name or phone for the counter: registered customers, and past walk-ins (store orders without an
 * account) of the store the request is for. One row per phone; an account wins over a walk-in with its number.
 * Only role 'customer' is looked up: staff, partners and the owner are nobody's customers here.
 * orders / lastOrderAt count the orders of the store scope (all stores for the owner on All stores).
 */
const findCustomers = async (search, locationId) => {
  const query = String(search ?? '').replace(/\u0000/g, '').trim().slice(0, 80);
  if (query.length < 3) return [];
  // "+91 98765 43210" and "98765-43210" are the same number; anything with letters is a name
  const typed = /^[+\d\s().-]+$/.test(query) ? (IN_INDIA ? query.replace(/^\+91/, '').replace(/\D/g, '').slice(-10) : searchDigits(query)) : '';
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  const run = (sql, replacements) => sequelize.query(sql, { replacements: { like, digits: typed, phoneLike: `%${typed}%`, locationId, limit: LIMIT, ...replacements }, type: sequelize.QueryTypes.SELECT });
  const inStore = locationId ? 'AND b.location_id = :locationId' : '';
  const matches = (name, phone) => `(${name} ILIKE :like${typed.length >= 3 ? ` OR ${phone} LIKE :phoneLike` : ''})`;

  const walkIns = await run(`
    WITH visits AS (
      SELECT ${PHONE10('b.customer_phone')} COLLATE "C" AS phone, b.customer_name AS name, b.created_at -- "C": digits sort much faster without language rules
      FROM bookings b WHERE b.order_type = 'offline' AND b.user_id IS NULL ${inStore}
    ), people AS (
      SELECT phone, (ARRAY_AGG(name ORDER BY created_at DESC))[1] AS name, COUNT(*) AS orders, MAX(created_at) AS last_order
      FROM visits WHERE phone <> '' GROUP BY phone
    )
    SELECT p.phone, p.name, p.orders, p.last_order,
      (SELECT u.id FROM users u WHERE CAST(u.role AS text) = 'customer' AND ${PHONE10('u.phone')} = p.phone LIMIT 1) AS user_id
    FROM people p WHERE ${matches('p.name', 'p.phone')}
    ORDER BY (p.phone = :digits) DESC, p.last_order DESC LIMIT :limit`);

  // The accounts that match, and those behind a walk-in's number (whatever name they registered with)
  const behind = walkIns.map(w => w.user_id).filter(Boolean);
  const accounts = await run(`
    WITH found AS (
      SELECT u.id, u.name, ${PHONE10('u.phone')} AS phone FROM users u
      WHERE CAST(u.role AS text) = 'customer' AND u.deleted_at IS NULL AND (${matches('u.name', PHONE10('u.phone'))}${query.includes('@') ? ' OR u.email ILIKE :like' : ''}${behind.length ? ' OR u.id IN (:behind)' : ''})
    )
    SELECT f.id, f.name, f.phone, COALESCE(s.orders, 0) AS orders, s.last_order
    FROM found f LEFT JOIN (
      SELECT b.user_id, COUNT(*) AS orders, MAX(b.created_at) AS last_order
      FROM bookings b WHERE b.user_id IN (SELECT id FROM found) ${inStore} GROUP BY b.user_id
    ) s ON s.user_id = f.id
    ORDER BY (f.phone = :digits) DESC, ${behind.length ? '(f.id IN (:behind)) DESC, ' : ''}s.last_order DESC NULLS LAST, f.name LIMIT :limit`, { behind });

  const known = new Set(accounts.map(a => a.phone));
  const row = (source) => (r) => ({
    source, userId: source === 'app' ? r.id : null, name: r.name || '', phone: r.phone, orders: Number(r.orders), lastOrderAt: r.last_order || null,
  });
  return [
    ...accounts.map(row('app')),
    ...walkIns.filter(w => !w.user_id && !known.has(w.phone)).map(row('walkin')),
  ].sort((a, b) => (b.phone === typed) - (a.phone === typed) || new Date(b.lastOrderAt || 0) - new Date(a.lastOrderAt || 0))
    .slice(0, LIMIT);
};

module.exports = { counterConfig, findCustomers };
