/**
 * Reports: small SQL and number helpers shared by every report.
 */
const { TIME_ZONE } = require('../../config/store-time');
const { sequelize } = require('../../config/db');
const { rupees } = require('../../utils/money');

/** Runs a read-only SELECT with :named replacements and returns the rows */
const select = (sql, replacements = {}) => sequelize.query(sql, {
  replacements,
  type: sequelize.QueryTypes.SELECT,
  logging: false,
});

/** Postgres numeric / bigint come back as strings and SUM of nothing as null */
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** A money figure rounded to 2 decimals */
const money = (v) => rupees(num(v));

/** A count as an integer */
const count = (v) => Math.round(num(v));

/** Percentage (0-100, 1 decimal) of part in whole; null when whole is 0 */
const pct = (part, whole) => (num(whole) > 0 ? Math.round((num(part) * 1000) / num(whole)) / 10 : null);

/** Hours with 1 decimal, or null */
const hours = (v) => (v === null || v === undefined || v === '' ? null : Math.round(num(v) * 10) / 10);

/**
 * Store, channel and period fragments for a table alias, plus their replacements.
 *   where(ctx, { alias: 'b', time: 'b.created_at', store: true, type: true })
 * returns { sql: ' AND …', params: { … } }. `time` is the timestamptz column the period applies to (skipped when
 * the report has no range); `store` filters `${alias}.location_id`; `type` filters `${alias}.order_type`.
 */
const where = (ctx, { alias = 'b', time = null, store = true, type = false } = {}) => {
  const parts = [];
  const params = {};
  if (time && ctx.range) {
    parts.push(`${time} >= :fromTs AND ${time} < :toTs`);
    params.fromTs = ctx.range.fromTs;
    params.toTs = ctx.range.toTs;
  }
  if (store && ctx.locationId) {
    parts.push(`${alias}.location_id = :locationId`);
    params.locationId = ctx.locationId;
  }
  if (type && ctx.type) {
    parts.push(`${alias}.order_type = :orderType`);
    params.orderType = ctx.type;
  }
  return { sql: parts.length ? ` AND ${parts.join(' AND ')}` : '', params };
};

/** Online card/UPI app orders that were never paid: abandoned checkouts, not sales and not dues */
const NOT_ABANDONED = (alias = 'b') => `NOT (${alias}.order_type = 'online' AND ${alias}.payment_method IN ('card','upi') `
  + `AND ${alias}.status = 'pending' AND ${alias}.payment_status <> 'paid')`;

/** India-time due moment of an order (NULL when it has no due date) */
const DUE_AT = (alias = 'b') => `(CASE WHEN ${alias}.estimated_delivery_date IS NULL THEN NULL ELSE `
  + `(${alias}.estimated_delivery_date + COALESCE(${alias}.due_time, '23:59')::time) AT TIME ZONE '${TIME_ZONE}' END)`;

/**
 * Per-garment discounts of an order priced garment by garment (the invoice rule: garments exist and the order is
 * price-finalised or a counter order); 0 for other orders. bookings.subtotal is already AFTER these discounts and
 * bookings.discount holds only the order-level discount, so "all discounts" = b.discount + ITEM_DISCOUNT(b).
 */
const ITEM_DISCOUNT = (b = 'b') => `(CASE WHEN (${b}.pricing_status = 'finalized' OR ${b}.order_type::text = 'offline') `
  + `THEN COALESCE((SELECT SUM(g.discount) FROM booking_garments g WHERE g.booking_id = ${b}.id), 0) ELSE 0 END)`;

/**
 * When an order was cancelled: the staff (or, from now on, customer) cancel event; else the wallet refund written in
 * the same transaction as a customer's app cancel; else the order's last change (older data with no trace).
 * bookings.updated_at alone drifts whenever the cancelled order is saved again (e.g. its invoice is cancelled later).
 */
const CANCEL_AT = (b = 'b') => `COALESCE(`
  + `(SELECT MAX(ce.created_at) FROM booking_events ce WHERE ce.booking_id = ${b}.id AND ce.type = 'status' AND ce.to_status = 'cancelled'), `
  + `(SELECT MIN(wt.created_at) FROM wallet_transactions wt WHERE wt.reference_id = ${b}.id AND wt.type = 'credit' `
  + `AND wt.reference_type = 'refund' AND wt.description LIKE 'Refund for cancelled order%'), `
  + `${b}.updated_at)`;

/** Customer key: the last 10 digits of the account phone or the walk-in phone, else the user id */
const CUSTOMER_KEY = (b = 'b', u = 'u') => `COALESCE(NULLIF(right(regexp_replace(COALESCE(${u}.phone, ${b}.customer_phone, ''), '\\D', '', 'g'), 10), ''), ${b}.user_id::text)`;

/** '+91 98765 43210' for a phone. Reports show phones only where the list is for contacting the customer (dues,
 *  top customers); the owner and manager already see these numbers on the Customers page. */
const formatPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : (phone || '');
};

/** Caps a table's rows so a huge range can't build a huge page; the table says when rows were left out */
const ROW_CAP = 5000;
const capRows = (rows, cap = ROW_CAP) => (rows.length > cap
  ? { rows: rows.slice(0, cap), truncated: true, totalRows: rows.length }
  : { rows, truncated: false, totalRows: rows.length });

module.exports = {
  select, num, money, count, pct, hours, where, NOT_ABANDONED, DUE_AT, ITEM_DISCOUNT, CANCEL_AT, CUSTOMER_KEY,
  formatPhone, ROW_CAP, capRows,
};
