const { UTC_OFFSET } = require('../config/store-time');
const { searchDigits } = require('../utils/phone');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/db');
const { scopedLocationId } = require('../utils/location-scope');
const { searchTerm, likeText } = require('../utils/booking-filters');

/**
 * The Invoices page (GET /admin/invoices): every invoice of the store, or of all stores for the owner, with its
 * order's live payment position. Cancelled invoices stay in the list.
 *
 * Each invoice is in exactly one state:
 * - cancelled:       the invoice itself was cancelled (with or without a corrected one after it)
 * - refunded:        the order's money went back
 * - order_cancelled: the order was cancelled but this invoice is still issued (cancelling an order doesn't cancel it)
 * - unpaid, partially_paid, paid, overpaid: as on the order (payment-ledger.service paymentSummary, same rules)
 */
const STATE = `CASE
  WHEN i.status <> 'issued' THEN 'cancelled'
  WHEN b.payment_status::text = 'refunded' AND (COALESCE(b.amount_paid, 0) <= 0 OR b.total <= b.amount_paid) THEN 'refunded'
  WHEN b.status::text = 'cancelled' THEN 'order_cancelled'
  WHEN b.amount_paid > 0 AND b.amount_paid < b.total THEN 'partially_paid'
  WHEN b.amount_paid > b.total THEN 'overpaid'
  WHEN b.total > 0 AND b.amount_paid >= b.total THEN 'paid'
  ELSE 'unpaid' END`;

/** The page's tabs and the states each holds; every state is in exactly one of them ('all' holds everything) */
const TABS = {
  all: null,
  paid: ['paid', 'overpaid'],
  due: ['unpaid', 'partially_paid'],
  refunded: ['refunded'],
  cancelled: ['cancelled', 'order_cancelled'],
};

const CUSTOMER_NAME = "COALESCE(NULLIF(i.customer->>'name', ''), b.customer_name)";
const CUSTOMER_PHONE = "COALESCE(NULLIF(i.customer->>'phone', ''), b.customer_phone)";
const FROM = `FROM invoices i
  JOIN bookings b ON b.id = i.booking_id
  LEFT JOIN locations l ON l.id = i.location_id`;

/** A real calendar day as YYYY-MM-DD */
const isDay = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= '0001-01-01'; // Postgres has no year 0
};

/**
 * The SQL conditions and values for the request's filters (all but the tab), or { error }:
 * - store scope: a branch manager's own store, or the store the owner picked (X-Location-Id)
 * - search: invoice number, order number (with or without #), customer name, or mobile
 * - dateFrom / dateTo: the invoice's date (India time), inclusive
 * - orderType: online | offline
 */
const filtersOf = (req) => {
  const { search, dateFrom, dateTo, orderType } = req.query;
  const sql = [];
  const values = {};
  const locationId = scopedLocationId(req);
  if (locationId) { sql.push('i.location_id = :locationId'); values.locationId = locationId; }

  const term = searchTerm(search);
  if (term) {
    const any = ['i.invoice_number ILIKE :like', 'b.order_number ILIKE :like', `${CUSTOMER_NAME} ILIKE :like`];
    values.like = `%${likeText(term)}%`; // % and _ match themselves
    // Only text that looks like a phone is looked up in the mobiles: "INV-00035" must not find a mobile with 00035 in it.
    // A pasted +91 / 0 prefix is dropped.
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 3 && /^[+\d\s()-]+$/.test(term)) {
      any.push(`regexp_replace(${CUSTOMER_PHONE}, '[^0-9]', '', 'g') LIKE :phone`);
      values.phone = `%${searchDigits(term)}%`;
    }
    sql.push(`(${any.join(' OR ')})`);
  }

  if ((dateFrom && !isDay(dateFrom)) || (dateTo && !isDay(dateTo))) return { error: 'Dates must be YYYY-MM-DD' };
  if (dateFrom) { sql.push(`i.issued_at >= (:dateFrom || ' 00:00:00${UTC_OFFSET}')::timestamptz`); values.dateFrom = dateFrom; }
  if (dateTo) { sql.push(`i.issued_at < (:dateTo || ' 00:00:00${UTC_OFFSET}')::timestamptz + INTERVAL '1 day'`); values.dateTo = dateTo; }

  if (orderType) {
    if (!['online', 'offline'].includes(orderType)) return { error: 'orderType must be online or offline' };
    sql.push('b.order_type::text = :orderType');
    values.orderType = orderType;
  }
  return { sql, values, term };
};

/**
 * Invoices (or orders) whose number is exactly the search text come first: "INV-00035", and for a short number such as
 * "35" also the invoice ending in 00035 and order 0035 (order numbers are padded to 4 digits).
 */
const exactFirst = (term) => {
  if (!term) return { sql: '', values: {} };
  const values = { exact: likeText(term), order: term };
  const any = ['i.invoice_number ILIKE :exact', 'b.order_number = :order'];
  if (/^\d{1,6}$/.test(term) && Number(term) > 0) {
    any.push('i.invoice_number ~ :tail', 'b.order_number = :padded');
    values.tail = `(^|[^0-9])0*${Number(term)}$`;
    values.padded = term.padStart(4, '0');
  }
  return { sql: `CASE WHEN ${any.join(' OR ')} THEN 0 ELSE 1 END, `, values };
};

const money = (v) => Number(v) || 0;

/**
 * One page of invoices, newest first, with the number in each tab and the money of the tab shown.
 * summary: issued invoices only (a cancelled one is worth nothing): invoiced, the GST in it, and toCollect (what is
 * still to pay on live orders). replacedBy: the order's valid invoice, for a cancelled one (an order has at most one).
 * orderLocationId / orderStoreName: where the order is now; an order can move to another store after it was invoiced.
 * Returns { data } or { error } for a bad filter.
 */
const listInvoices = async (req) => {
  const tab = req.query.tab || 'all';
  if (!Object.keys(TABS).includes(tab)) return { error: `tab must be one of: ${Object.keys(TABS).join(', ')}` };
  const filters = filtersOf(req);
  if (filters.error) return { error: filters.error };
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 1000000);
  const where = filters.sql.length ? `WHERE ${filters.sql.join(' AND ')}` : '';
  const states = TABS[tab];
  const first = exactFirst(filters.term);
  const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

  const [groups, rows] = await Promise.all([
    select(`SELECT ${STATE} AS state, COUNT(*)::int AS invoices, SUM(i.total) AS invoiced, SUM(i.tax_total) AS gst,
        SUM(GREATEST(b.total - COALESCE(b.amount_paid, 0), 0)) AS balance
      ${FROM} ${where} GROUP BY 1`, filters.values),
    select(`SELECT i.id, i.invoice_number AS "invoiceNumber", i.revision, i.status, i.issued_at AS "issuedAt", i.total, i.tax_total AS "taxTotal",
        i.total_garments AS "totalGarments", i.cancel_reason AS "cancelReason", i.cancelled_at AS "cancelledAt",
        CASE WHEN i.status <> 'issued' THEN (SELECT n.invoice_number FROM invoices n WHERE n.booking_id = i.booking_id AND n.status = 'issued') END AS "replacedBy",
        i.booking_id AS "bookingId", b.order_number AS "orderNumber", b.order_type::text AS "orderType", b.status::text AS "orderStatus",
        ${CUSTOMER_NAME} AS "customerName", ${CUSTOMER_PHONE} AS "customerPhone",
        i.location_id AS "locationId", l.name AS "storeName", ${STATE} AS state,
        b.location_id AS "orderLocationId", ol.name AS "orderStoreName",
        GREATEST(b.total - COALESCE(b.amount_paid, 0), 0) AS balance
      ${FROM}
      LEFT JOIN locations ol ON ol.id = b.location_id
      ${where}${states ? `${where ? ' AND' : 'WHERE'} ${STATE} IN (:states)` : ''}
      ORDER BY ${first.sql}i.issued_at DESC, i.id
      LIMIT :limit OFFSET :offset`, {
      ...filters.values, ...first.values, ...(states ? { states } : {}), limit, offset: (page - 1) * limit,
    }),
  ]);

  const inTab = (key) => groups.filter(g => !TABS[key] || TABS[key].includes(g.state));
  const sum = (list, field) => Math.round(list.reduce((n, g) => n + money(g[field]), 0) * 100) / 100;
  const counts = Object.fromEntries(Object.keys(TABS).map(key => [key, inTab(key).reduce((n, g) => n + g.invoices, 0)]));
  const issued = inTab(tab).filter(g => g.state !== 'cancelled');
  return {
    data: {
      invoices: rows.map(({ balance, ...r }) => ({
        ...r, total: money(r.total), taxTotal: money(r.taxTotal), balanceDue: TABS.due.includes(r.state) ? money(balance) : 0,
      })),
      total: counts[tab],
      page,
      totalPages: Math.max(1, Math.ceil(counts[tab] / limit)),
      counts,
      summary: { invoiced: sum(issued, 'invoiced'), gst: sum(issued, 'gst'), toCollect: sum(issued.filter(g => TABS.due.includes(g.state)), 'balance') },
    },
  };
};

module.exports = { listInvoices, TABS };
