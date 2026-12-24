/**
 * Reports: Sales & GST group (sales, payments received, unpaid dues, refunds, GST summary).
 *
 * Three different money figures live here; they are never mixed:
 *   booked sales  bookings.total, dated by the order (bookings.created_at)
 *   collections   the payments ledger (status 'captured'), dated by when the money came in (payments.created_at)
 *   GST           issued invoices, dated by the invoice (invoices.issued_at), scoped on invoices.location_id
 * bookings.amount_paid is each order's ledger net, so it is only ever shown per order, never added to payments.
 * Every user value goes in as a :named replacement; the only pieces put into the SQL text are fixed fragments
 * (where(), bucketSql(), NOT_ABANDONED and the CASE expressions below).
 */
const { TAX } = require('../../config/store-country');
const { TIME_ZONE } = require('../../config/store-time');
const {
  select, num, money, count, pct, where, NOT_ABANDONED, ITEM_DISCOUNT, CANCEL_AT, formatPhone, capRows,
} = require('./sql');
const { bucketSql, bucketLabel, labelsNeedYear, fillSeries } = require('./range');
const { toPaise, fromPaise } = require('../../utils/money');

/* ---------- shared pieces ---------- */

/** India day of a timestamptz column as 'YYYY-MM-DD' */
const IST_DAY = (column) => `to_char((${column}) AT TIME ZONE '${TIME_ZONE}', 'YYYY-MM-DD')`;

/** Order channel: app, pickup (bulk pickup) or pos */
const CHANNEL = (b = 'b') => `(CASE WHEN ${b}.order_type::text = 'offline' OR ${b}.order_source = 'pos' THEN 'pos' `
  + `WHEN ${b}.order_source = 'pickup' THEN 'pickup' ELSE 'app' END)`;
const CHANNEL_ORDER = ['app', 'pickup', 'pos'];
const CHANNEL_LABELS = { app: 'App order', pickup: 'Pickup order', pos: 'Counter (POS)' };

/** Payment mode of a ledger row (p = payments, b = its booking) */
const MODE = `(CASE WHEN p.method = 'razorpay' OR (p.source = 'legacy' AND b.order_type::text = 'online' `
  + `AND p.method IN ('card','upi')) THEN 'online' ELSE p.method END)`;
const MODE_ORDER = ['cash', 'upi', 'card', 'online', 'wallet', 'bank'];
const MODE_LABELS = {
  cash: 'Cash', upi: 'UPI', card: 'Card', online: 'Online payment', wallet: 'Customer wallet', bank: 'Bank transfer',
};
const modeLabel = (m) => MODE_LABELS[m] || (m ? m.charAt(0).toUpperCase() + m.slice(1) : 'Other');

const ROLE_LABELS = {
  admin: 'Owner',
  manager: 'Branch Manager',
  counter_staff: 'Counter Staff',
  workshop_staff: 'Workshop Staff',
  driver: 'Delivery partner',
  superadmin: 'Super Admin',
  customer: 'Customer',
};

const TAX_MODE_LABELS = { inclusive: 'Price includes GST', exclusive: 'GST added on top', none: 'No GST' };

/** Money sum of a field over rows, in paise so it never drifts */
const sumMoney = (rows, key) => fromPaise(rows.reduce((t, r) => t + toPaise(r[key]), 0));
const sumCount = (rows, key) => rows.reduce((t, r) => t + count(r[key]), 0);

const iso = (v) => (v ? new Date(v).toISOString() : null);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** '₹1,234.50' for notes (with paise, like the tables) */
const rupeeText = (v) => `${num(v) < 0 ? '−' : ''}₹${Math.abs(num(v)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The order's GST really went on top of its price: the total is nearer base + GST than base alone (the same test as
 * invoice.service taxFor). False for a counter bill made while GST was set to inclusive, whose gst_amount is the tax
 * already inside the price. App and pickup orders store gst_amount 0, so they add nothing either way.
 */
const GST_ON_TOP = (b = 'b') => {
  const base = `(${b}.subtotal - COALESCE(${b}.discount, 0) + COALESCE(${b}.delivery_fee, 0))`;
  return `(ABS(${b}.total - (${base} + COALESCE(${b}.gst_amount, 0))) <= ABS(${b}.total - ${base}))`;
};

const col = (key, label, format) => ({ key, label, format });

/** A table in the report contract; `cap` runs the rows through capRows */
const makeTable = (key, title, columns, rows, { totals = null, cap = false, note, empty } = {}) => {
  const capped = cap ? capRows(rows) : { rows, truncated: false, totalRows: rows.length };
  const out = {
    key, title, columns, rows: capped.rows, totals, truncated: capped.truncated, totalRows: capped.totalRows,
  };
  if (note) out.note = note;
  if (empty) out.empty = empty;
  return out;
};

/**
 * A totals row with every column key: the first column says 'Total', `money` / `counts` keys are summed over all
 * rows (not just the shown ones), anything in `extra` is set as given and the rest are null.
 */
const totalsRow = (columns, rows, { money: moneyKeys = [], counts = [], extra = {} } = {}) => {
  const out = {};
  columns.forEach((c, i) => { out[c.key] = i === 0 ? 'Total' : null; });
  for (const k of moneyKeys) out[k] = sumMoney(rows, k);
  for (const k of counts) out[k] = sumCount(rows, k);
  return Object.assign(out, extra);
};

const periodColumn = (group) => col('label', group === 'month' ? 'Month' : 'Day', 'text');

/* ---------- 1. Sales ---------- */

const SALES_FIELDS = ['orders', 'gross', 'itemDiscounts', 'discount', 'deliveryFees', 'gstAdded', 'netSales', 'collected', 'due'];
const SALES_MONEY = SALES_FIELDS.filter((f) => f !== 'orders');

const salesReport = {
  key: 'sales',
  title: 'Sales',
  group: 'sales',
  description: 'Orders placed in the period: their value, discounts, GST, what has been paid and what is still due.',
  usesType: true,
  usesGroup: true,
  openRange: false,
  platform: false,
  run: async (ctx) => {
    const w = where(ctx, { alias: 'b', time: 'b.created_at', store: true, type: true });
    const base = `FROM bookings b WHERE b.status <> 'cancelled' AND ${NOT_ABANDONED('b')}${w.sql}`;
    // gross (subtotal) is already after per-garment discounts and includes garment extra charges; itemDiscounts shows
    // those discounts for reference. Still due leaves out refunded orders, like the Unpaid dues report.
    const sums = `COUNT(*)::int AS orders,
        COALESCE(SUM(b.subtotal), 0) AS gross,
        COALESCE(SUM(${ITEM_DISCOUNT('b')}), 0) AS "itemDiscounts",
        COALESCE(SUM(b.discount), 0) AS discount,
        COALESCE(SUM(b.delivery_fee), 0) AS "deliveryFees",
        COALESCE(SUM(b.gst_amount) FILTER (WHERE ${GST_ON_TOP('b')}), 0) AS "gstAdded",
        COALESCE(SUM(b.gst_amount) FILTER (WHERE NOT ${GST_ON_TOP('b')}), 0) AS "gstInside",
        COALESCE(SUM(b.total), 0) AS "netSales",
        COALESCE(SUM(b.amount_paid), 0) AS collected,
        COALESCE(SUM(GREATEST(b.total - b.amount_paid, 0)) FILTER (WHERE b.payment_status <> 'refunded'), 0) AS due,
        COUNT(*) FILTER (WHERE b.payment_status = 'refunded')::int AS refunded`;

    const [byBucketType, byChannel] = await Promise.all([
      select(`SELECT ${bucketSql('b.created_at', ctx.group)} AS bucket, b.order_type::text AS order_type, ${sums}
        ${base} GROUP BY 1, 2`, w.params),
      select(`SELECT ${CHANNEL('b')} AS channel, ${sums},
        COUNT(*) FILTER (WHERE b.booking_type = 'bulk_pickup' AND b.total = 0)::int AS unbilled
        ${base} GROUP BY 1`, w.params),
    ]);

    // One row per bucket (both channels added up) plus the online/offline split for the charts
    const buckets = new Map();
    for (const r of byBucketType) {
      const b = buckets.get(r.bucket) || {
        bucket: r.bucket, onlineNet: 0, offlineNet: 0, onlineOrders: 0, offlineOrders: 0, parts: [],
      };
      b.parts.push(r);
      const side = r.order_type === 'offline' ? 'offline' : 'online';
      b[`${side}Net`] = fromPaise(toPaise(b[`${side}Net`]) + toPaise(r.netSales));
      b[`${side}Orders`] += count(r.orders);
      buckets.set(r.bucket, b);
    }
    const bucketRows = [...buckets.values()].map((b) => {
      const out = { bucket: b.bucket };
      out.orders = sumCount(b.parts, 'orders');
      for (const f of SALES_MONEY) out[f] = sumMoney(b.parts, f);
      return out;
    });

    const periodRows = fillSeries(bucketRows, ctx.range, ctx.group, SALES_FIELDS)
      .map((r) => {
        const out = { bucket: r.bucket, label: r.label, orders: count(r.orders) };
        for (const f of SALES_MONEY) out[f] = money(r[f]);
        return out;
      });

    const seriesFor = [
      { key: 'online', label: 'App & pickup' },
      { key: 'offline', label: 'Counter (POS)' },
    ].filter((s) => !ctx.type || s.key === ctx.type);
    const splitRows = [...buckets.values()];
    const netData = fillSeries(
      splitRows.map((b) => ({ bucket: b.bucket, online: b.onlineNet, offline: b.offlineNet })),
      ctx.range, ctx.group, seriesFor.map((s) => s.key),
    ).map((r) => { const o = { ...r }; for (const s of seriesFor) o[s.key] = money(r[s.key]); return o; });
    const ordersData = fillSeries(
      splitRows.map((b) => ({ bucket: b.bucket, online: b.onlineOrders, offline: b.offlineOrders })),
      ctx.range, ctx.group, seriesFor.map((s) => s.key),
    ).map((r) => { const o = { ...r }; for (const s of seriesFor) o[s.key] = count(r[s.key]); return o; });

    // Totals over the whole period
    const tot = { orders: sumCount(bucketRows, 'orders') };
    for (const f of SALES_MONEY) tot[f] = sumMoney(bucketRows, f);

    const channelRows = byChannel
      .sort((a, b) => CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel))
      .map((r) => ({
        channel: CHANNEL_LABELS[r.channel] || r.channel,
        orders: count(r.orders),
        netSales: money(r.netSales),
        collected: money(r.collected),
        due: money(r.due),
      }));
    const unbilled = sumCount(byChannel, 'unbilled');
    const gstInside = sumMoney(byChannel, 'gstInside');
    const refundedOrders = sumCount(byChannel, 'refunded');

    const periodCols = [
      periodColumn(ctx.group),
      col('orders', 'Orders', 'count'),
      col('gross', 'Item value', 'money'),
      col('itemDiscounts', 'Item discounts', 'money'),
      col('discount', 'Order discounts', 'money'),
      col('deliveryFees', 'Delivery fees', 'money'),
      col('gstAdded', 'GST added (POS)', 'money'),
      col('netSales', 'Net sales', 'money'),
      col('collected', 'Paid so far', 'money'),
      col('due', 'Still due', 'money'),
    ];
    const channelCols = [
      col('channel', 'Channel', 'text'),
      col('orders', 'Orders', 'count'),
      col('netSales', 'Net sales', 'money'),
      col('collected', 'Paid so far', 'money'),
      col('due', 'Still due', 'money'),
    ];

    // Net sales = item value − order discounts + delivery fees + GST added on top; anything left is bill round-off
    const adjust = fromPaise(toPaise(tot.netSales)
      - (toPaise(tot.gross) - toPaise(tot.discount) + toPaise(tot.deliveryFees) + toPaise(tot.gstAdded)));
    const notes = [
      'Counts orders placed in this period, except cancelled orders and online checkouts that were never paid.',
      '"Item value" is already after item discounts (discounts on single garments at billing, shown under "Item discounts" '
        + 'only for reference) and includes garment extra charges. Net sales = item value − order discounts + delivery fees '
        + `+ GST added (POS)${adjust !== 0 ? `, with ${rupeeText(adjust)} of bill round-off and other adjustments` : ''}.`,
      '"GST added (POS)" is only the GST added on top of counter bills; app and pickup orders add no GST to the price. '
        + 'See the GST summary for all GST.',
    ];
    if (gstInside > 0) {
      notes.push(`${rupeeText(gstInside)} of GST is already inside counter prices (GST set to inclusive), so it is not in "GST added (POS)".`);
    }
    notes.push('"Paid so far" and "Still due" are as of now for these orders.');
    if (refundedOrders > 0) {
      notes.push(`${plural(refundedOrders, 'refunded order')} still count${refundedOrders === 1 ? 's' : ''} in Net sales but not in "Still due", as in Unpaid dues.`);
    }
    if (unbilled > 0) {
      notes.push(`${plural(unbilled, 'pickup order')} ${unbilled === 1 ? 'is' : 'are'} not billed yet and count${unbilled === 1 ? 's' : ''} at ₹0.`);
    }

    return {
      kpis: [
        { key: 'orders', label: 'Orders', value: tot.orders, format: 'count' },
        {
          key: 'gross', label: 'Item value', value: tot.gross, format: 'money', hint: 'After item discounts; before order discounts, delivery fees and GST',
        },
        { key: 'discount', label: 'Order discounts', value: tot.discount, format: 'money' },
        {
          key: 'itemDiscounts', label: 'Item discounts', value: tot.itemDiscounts, format: 'money', hint: 'Already taken off item value',
        },
        { key: 'deliveryFees', label: 'Delivery fees', value: tot.deliveryFees, format: 'money' },
        { key: 'gstAdded', label: 'GST added (POS)', value: tot.gstAdded, format: 'money' },
        { key: 'netSales', label: 'Net sales', value: tot.netSales, format: 'money' },
        {
          key: 'avgOrder',
          label: 'Average order',
          value: tot.orders > 0 ? money(tot.netSales / tot.orders) : null,
          format: 'money',
        },
        { key: 'collected', label: 'Paid so far', value: tot.collected, format: 'money', hint: 'On these orders, as of now' },
        {
          key: 'due',
          label: 'Still due',
          value: tot.due,
          format: 'money',
          hint: 'On these orders, as of now',
          ...(tot.due > 0 ? { tone: 'warn' } : {}),
        },
      ],
      charts: [
        { key: 'netByPeriod', title: 'Net sales', kind: 'stacked', format: 'money', series: seriesFor, data: netData },
        { key: 'ordersByPeriod', title: 'Orders', kind: 'stacked', format: 'count', series: seriesFor, data: ordersData },
      ],
      tables: [
        makeTable('byPeriod', ctx.group === 'month' ? 'Sales by month' : 'Sales by day', periodCols, periodRows, {
          totals: totalsRow(periodCols, bucketRows, { money: SALES_MONEY, counts: ['orders'] }),
        }),
        makeTable('byChannel', 'Sales by channel', channelCols, channelRows, {
          totals: totalsRow(channelCols, channelRows, { money: ['netSales', 'collected', 'due'], counts: ['orders'] }),
          empty: 'No orders in this period',
        }),
      ],
      notes,
    };
  },
};

/* ---------- 2. Payments received ---------- */

const paymentsReport = {
  key: 'payments',
  title: 'Payments received',
  group: 'sales',
  description: 'Money received in the period, by payment mode and by who took it.',
  usesType: true,
  usesGroup: true,
  openRange: false,
  platform: false,
  run: async (ctx) => {
    const w = where(ctx, { alias: 'b', time: 'p.created_at', store: true, type: true });
    const from = `FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE p.status = 'captured'${w.sql}`;

    const [byBucketMode, byCollector] = await Promise.all([
      select(`SELECT ${bucketSql('p.created_at', ctx.group)} AS bucket, ${MODE} AS mode,
          COUNT(*) FILTER (WHERE p.kind = 'payment')::int AS payments,
          COUNT(*) FILTER (WHERE p.kind = 'refund')::int AS refunds,
          COALESCE(SUM(p.amount) FILTER (WHERE p.kind = 'payment'), 0) AS received,
          COALESCE(SUM(p.amount) FILTER (WHERE p.kind = 'refund'), 0) AS refunded
        ${from} GROUP BY 1, 2`, w.params),
      select(`SELECT p.collected_by::text AS id, MAX(u.name) AS name, MAX(u.role::text) AS role,
          CASE WHEN p.collected_by IS NOT NULL THEN 'staff'
               WHEN p.source IN ('online', 'webhook', 'wallet') THEN 'online'
               WHEN p.source = 'legacy' THEN 'legacy'
               ELSE 'unknown' END AS kind,
          COUNT(*)::int AS payments, COALESCE(SUM(p.amount), 0) AS amount
        FROM payments p JOIN bookings b ON b.id = p.booking_id LEFT JOIN users u ON u.id = p.collected_by
        WHERE p.status = 'captured' AND p.kind = 'payment'${w.sql}
        GROUP BY p.collected_by, 4`, w.params),
    ]);

    // Per mode over the whole period
    const modeMap = new Map();
    for (const r of byBucketMode) {
      const m = modeMap.get(r.mode) || { mode: r.mode, parts: [] };
      m.parts.push(r);
      modeMap.set(r.mode, m);
    }
    const modeKeys = [...modeMap.keys()].sort((a, b) => {
      const ia = MODE_ORDER.indexOf(a); const ib = MODE_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || String(a).localeCompare(String(b));
    });
    const modeTotals = modeKeys.map((m) => {
      const { parts } = modeMap.get(m);
      return {
        mode: m,
        payments: sumCount(parts, 'payments'),
        refunds: sumCount(parts, 'refunds'),
        received: sumMoney(parts, 'received'),
        refunded: sumMoney(parts, 'refunded'),
      };
    });
    const received = sumMoney(modeTotals, 'received');
    const refunded = sumMoney(modeTotals, 'refunded');
    const net = fromPaise(toPaise(received) - toPaise(refunded));
    const paymentsCount = sumCount(modeTotals, 'payments');
    const byModeKey = new Map(modeTotals.map((m) => [m.mode, m]));
    const receivedIn = (m) => (byModeKey.get(m) ? byModeKey.get(m).received : 0);

    // Modes that took money in the period: one chart series and one period column each
    const paidModes = modeTotals.filter((m) => m.received > 0).map((m) => m.mode);
    const series = paidModes.length
      ? paidModes.map((m) => ({ key: m, label: modeLabel(m) }))
      : [{ key: 'total', label: 'Received' }];

    // Per bucket: received by mode, total, refunded, net
    const bucketMap = new Map();
    for (const r of byBucketMode) {
      const b = bucketMap.get(r.bucket) || { bucket: r.bucket, parts: [] };
      b.parts.push(r);
      bucketMap.set(r.bucket, b);
    }
    const bucketRows = [...bucketMap.values()].map(({ bucket, parts }) => {
      const out = { bucket };
      for (const m of paidModes) out[m] = sumMoney(parts.filter((p) => p.mode === m), 'received');
      out.total = sumMoney(parts, 'received');
      out.refunded = sumMoney(parts, 'refunded');
      out.net = fromPaise(toPaise(out.total) - toPaise(out.refunded));
      return out;
    });
    const anyRefunds = refunded > 0;
    const periodFields = [...paidModes, 'total', 'refunded', 'net'];
    const periodRows = fillSeries(bucketRows, ctx.range, ctx.group, periodFields).map((r) => {
      const out = { bucket: r.bucket, label: r.label };
      for (const f of periodFields) out[f] = money(r[f]);
      return out;
    });
    const chartData = fillSeries(bucketRows, ctx.range, ctx.group, series.map((s) => s.key)).map((r) => {
      const out = { bucket: r.bucket, label: r.label };
      for (const s of series) out[s.key] = money(r[s.key]);
      return out;
    });

    const modeCols = [
      col('mode', 'Mode', 'text'),
      col('payments', 'Payments', 'count'),
      col('received', 'Received', 'money'),
      col('refunded', 'Refunded', 'money'),
      col('net', 'Net received', 'money'),
      col('share', 'Share of received', 'percent'),
    ];
    const modeRows = modeTotals.map((m) => ({
      mode: modeLabel(m.mode),
      payments: m.payments,
      received: m.received,
      refunded: m.refunded,
      net: fromPaise(toPaise(m.received) - toPaise(m.refunded)),
      share: pct(m.received, received),
    }));

    const periodCols = [
      periodColumn(ctx.group),
      ...paidModes.map((m) => col(m, modeLabel(m), 'money')),
      col('total', 'Received', 'money'),
      ...(anyRefunds ? [col('refunded', 'Refunded', 'money'), col('net', 'Net received', 'money')] : []),
    ];
    const periodTotals = totalsRow(periodCols, bucketRows, {
      money: [...paidModes, 'total', ...(anyRefunds ? ['refunded', 'net'] : [])],
    });

    const collectorName = (r) => {
      if (r.kind === 'staff') {
        const role = ROLE_LABELS[r.role] || r.role || 'Staff';
        return `${r.name || 'Unnamed'} (${role})`;
      }
      if (r.kind === 'online') return 'Online / app';
      if (r.kind === 'legacy') return 'Not recorded (older payments)';
      return 'Not recorded';
    };
    const collectorCols = [
      col('who', 'Taken by', 'text'),
      col('payments', 'Payments', 'count'),
      col('amount', 'Amount', 'money'),
    ];
    const collectorRows = byCollector
      .map((r) => ({ who: collectorName(r), payments: count(r.payments), amount: money(r.amount) }))
      .sort((a, b) => b.amount - a.amount || b.payments - a.payments || a.who.localeCompare(b.who));

    return {
      kpis: [
        { key: 'received', label: 'Received', value: received, format: 'money' },
        {
          key: 'refunded',
          label: 'Refunded (card/UPI/wallet ledger)',
          value: refunded,
          format: 'money',
          hint: 'Refunds of cancelled app orders are in the Refunds report',
        },
        { key: 'net', label: 'Net received', value: net, format: 'money' },
        { key: 'payments', label: 'Payments', value: paymentsCount, format: 'count' },
        { key: 'cash', label: 'Cash', value: receivedIn('cash'), format: 'money' },
        {
          key: 'wallet',
          label: 'Paid from customer wallet',
          value: receivedIn('wallet'),
          format: 'money',
          hint: 'Topped up earlier, not new cash',
        },
      ],
      charts: [
        {
          key: 'byMode',
          title: 'Received by mode',
          kind: 'pie',
          format: 'money',
          series: [{ key: 'value', label: 'Received' }],
          data: modeTotals.filter((m) => m.received > 0).map((m) => ({ label: modeLabel(m.mode), value: m.received })),
        },
        {
          key: 'byPeriod',
          title: ctx.group === 'month' ? 'Received by month' : 'Received by day',
          kind: 'stacked',
          format: 'money',
          series,
          data: chartData,
        },
      ],
      tables: [
        makeTable('byMode', 'By payment mode', modeCols, modeRows, {
          totals: totalsRow(modeCols, modeRows, {
            money: ['received', 'refunded', 'net'], counts: ['payments'], extra: { share: received > 0 ? 100 : null },
          }),
          empty: 'No payments in this period',
        }),
        makeTable('byPeriod', ctx.group === 'month' ? 'By month' : 'By day', periodCols, periodRows, {
          totals: periodTotals,
        }),
        makeTable('byCollector', 'By who took the payment', collectorCols, collectorRows, {
          totals: totalsRow(collectorCols, collectorRows, { money: ['amount'], counts: ['payments'] }),
          empty: 'No payments in this period',
        }),
      ],
      notes: [
        'Counted on the day the money came in, whatever the order date.',
        'Customer wallet payments use money topped up earlier, so they are not new cash.',
        'A Pay Later advance taken at the counter is recorded as Cash, whatever way it was paid.',
        'Cancelled app orders are refunded to the customer wallet; those refunds are in the Refunds report, not here.',
      ],
    };
  },
};

/* ---------- 3. Unpaid dues ---------- */

const DUE_CATEGORIES = [
  { key: 'handed', label: 'Handed over unpaid' },
  { key: 'paylater', label: 'Pay Later (POS)' },
  { key: 'part', label: 'Part paid' },
  { key: 'collect', label: 'To collect' },
];
const AGE_BUCKETS = [
  { label: '0–7 days', test: (d) => d <= 7 },
  { label: '8–30 days', test: (d) => d >= 8 && d <= 30 },
  { label: '31–60 days', test: (d) => d >= 31 && d <= 60 },
  { label: 'Over 60 days', test: (d) => d > 60 },
];

const duesReport = {
  key: 'dues',
  title: 'Unpaid dues',
  group: 'sales',
  description: 'Orders that still have money to collect, as of now.',
  usesType: true,
  usesGroup: false,
  openRange: true,
  platform: false,
  run: async (ctx) => {
    const w = where(ctx, { alias: 'b', time: 'b.created_at', store: true, type: true });
    const rows = await select(`SELECT b.order_number, ${IST_DAY('b.created_at')} AS placed,
        COALESCE(NULLIF(trim(b.customer_name), ''), u.name) AS customer,
        COALESCE(NULLIF(trim(b.customer_phone), ''), u.phone) AS phone,
        l.name AS store, b.status::text AS status, b.total, b.amount_paid AS paid, (b.total - b.amount_paid) AS due,
        ((CAST(:now AS timestamptz) AT TIME ZONE '${TIME_ZONE}')::date - (b.created_at AT TIME ZONE '${TIME_ZONE}')::date) AS age_days,
        CASE WHEN b.status::text IN ('delivered', 'collected') THEN 'handed'
             WHEN b.order_type::text = 'offline' AND b.payment_method::text = 'wallet' THEN 'paylater'
             WHEN b.amount_paid > 0 THEN 'part'
             ELSE 'collect' END AS category
      FROM bookings b
      LEFT JOIN users u ON u.id = b.user_id
      LEFT JOIN locations l ON l.id = b.location_id
      WHERE b.status <> 'cancelled' AND ${NOT_ABANDONED('b')} AND b.payment_status <> 'refunded'
        AND b.total > b.amount_paid${w.sql}
      ORDER BY age_days DESC, due DESC, b.order_number`, { ...w.params, now: ctx.now });

    const catLabel = Object.fromEntries(DUE_CATEGORIES.map((c) => [c.key, c.label]));
    const list = rows.map((r) => ({
      orderNumber: r.order_number,
      placed: r.placed,
      customer: r.customer || 'Walk-in customer',
      phone: r.phone ? formatPhone(r.phone) : null,
      store: r.store || 'No store',
      status: r.status,
      total: money(r.total),
      paid: money(r.paid),
      due: money(r.due),
      ageDays: Math.max(0, count(r.age_days)),
      category: catLabel[r.category] || r.category,
      _cat: r.category,
    }));

    const totalDue = sumMoney(list, 'due');
    const inCat = (k) => list.filter((r) => r._cat === k);
    const older = list.filter((r) => r.ageDays > 30);

    const catCols = [col('category', 'Category', 'text'), col('orders', 'Orders', 'count'), col('due', 'Due', 'money')];
    const catRows = DUE_CATEGORIES.map((c) => ({ category: c.label, orders: inCat(c.key).length, due: sumMoney(inCat(c.key), 'due') }));

    const orderCols = [
      col('orderNumber', 'Order', 'text'),
      col('placed', 'Placed', 'date'),
      col('customer', 'Customer', 'text'),
      col('phone', 'Phone', 'phone'),
      col('store', 'Store', 'text'),
      col('status', 'Status', 'status'),
      col('total', 'Total', 'money'),
      col('paid', 'Paid', 'money'),
      col('due', 'Due', 'money'),
      col('ageDays', 'Age (days)', 'count'),
      col('category', 'Category', 'text'),
    ];
    const orderRows = list.map(({ _cat, ...r }) => r);

    const handed = inCat('handed');
    const payLater = inCat('paylater');

    return {
      kpis: [
        {
          key: 'totalDue', label: 'Total due', value: totalDue, format: 'money', hint: 'As of now', ...(totalDue > 0 ? { tone: 'warn' } : {}),
        },
        { key: 'orders', label: 'Unpaid orders', value: list.length, format: 'count' },
        {
          key: 'handedOver',
          label: 'Handed over unpaid',
          value: sumMoney(handed, 'due'),
          format: 'money',
          hint: plural(handed.length, 'order'),
          ...(handed.length ? { tone: 'bad' } : {}),
        },
        { key: 'payLater', label: 'Pay Later (POS)', value: sumMoney(payLater, 'due'), format: 'money', hint: plural(payLater.length, 'order') },
        {
          key: 'over30',
          label: 'Older than 30 days',
          value: sumMoney(older, 'due'),
          format: 'money',
          hint: plural(older.length, 'order'),
          ...(older.length ? { tone: 'warn' } : {}),
        },
      ],
      charts: [
        {
          key: 'ageing',
          title: 'Dues by age',
          kind: 'bar',
          format: 'money',
          series: [{ key: 'due', label: 'Due' }],
          data: AGE_BUCKETS.map((a) => ({ label: a.label, due: sumMoney(list.filter((r) => a.test(r.ageDays)), 'due') })),
        },
      ],
      tables: [
        makeTable('byCategory', 'By category', catCols, catRows, {
          totals: totalsRow(catCols, catRows, { money: ['due'], counts: ['orders'] }),
        }),
        makeTable('orders', 'Unpaid orders', orderCols, orderRows, {
          cap: true,
          totals: totalsRow(orderCols, orderRows, { money: ['total', 'paid', 'due'] }),
          empty: 'Nothing is due',
        }),
      ],
      notes: [
        ctx.range
          ? 'What is still owed now on orders placed in this period.'
          : 'What is still owed now on all orders.',
        'Cancelled orders, refunded orders and online checkouts that were never paid are left out.',
        'Age counts the days since the order was placed. Pay Later means a counter order the customer will pay for later.',
      ],
    };
  },
};

/* ---------- 4. Refunds ---------- */

const refundsReport = {
  key: 'refunds',
  title: 'Refunds',
  group: 'sales',
  description: 'Money refunded to customers in the period, and money kept on cancelled orders.',
  usesType: false,
  usesGroup: false,
  openRange: false,
  platform: false,
  run: async (ctx) => {
    const wWallet = where(ctx, { alias: 'b', time: 'wt.created_at', store: true });
    const wLedger = where(ctx, { alias: 'b', time: 'p.created_at', store: true });
    // Cancel time: the cancel event, else the cancel refund to the wallet, else updated_at (see CANCEL_AT)
    const wKept = where(ctx, { alias: 'b', time: 'ca.at', store: true });

    const [refundRows, keptRows] = await Promise.all([
      // Wallet refunds (cancellations and overpayments) plus gateway refunds from the ledger. The admin overpayment
      // refund writes a wallet row AND a ledger wallet row: only the wallet row counts (method <> 'wallet').
      select(`SELECT wt.created_at AS at, wt.amount, 'wallet' AS refunded_to, wt.description AS note,
            b.order_number, COALESCE(NULLIF(trim(b.customer_name), ''), u.name) AS customer, l.name AS store
          FROM wallet_transactions wt
          LEFT JOIN bookings b ON b.id = wt.reference_id
          LEFT JOIN users u ON u.id = wt.user_id
          LEFT JOIN locations l ON l.id = b.location_id
          WHERE wt.type::text = 'credit' AND wt.reference_type::text = 'refund'${wWallet.sql}
        UNION ALL
        SELECT p.created_at, p.amount, p.method, p.note,
            b.order_number, COALESCE(NULLIF(trim(b.customer_name), ''), u.name), l.name
          FROM payments p
          JOIN bookings b ON b.id = p.booking_id
          LEFT JOIN users u ON u.id = b.user_id
          LEFT JOIN locations l ON l.id = b.location_id
          WHERE p.kind = 'refund' AND p.status = 'captured' AND p.method <> 'wallet'${wLedger.sql}
        ORDER BY 1 DESC`, { ...wWallet.params, ...wLedger.params }),
      select(`SELECT b.order_number, ca.at AS cancelled_at,
            COALESCE(NULLIF(trim(b.customer_name), ''), u.name) AS customer, l.name AS store,
            ${CHANNEL('b')} AS channel, b.amount_paid AS paid
          FROM bookings b
          CROSS JOIN LATERAL (SELECT ${CANCEL_AT('b')} AS at) ca
          LEFT JOIN users u ON u.id = b.user_id
          LEFT JOIN locations l ON l.id = b.location_id
          WHERE b.status = 'cancelled' AND b.amount_paid > 0 AND b.payment_status <> 'refunded'${wKept.sql}
          ORDER BY 2 DESC, b.order_number`, wKept.params),
    ]);

    const refundedTo = (m) => {
      if (m === 'wallet') return 'Customer wallet';
      if (['razorpay', 'online'].includes(m)) return 'Online payment';
      return modeLabel(m);
    };
    const refunds = refundRows.map((r) => ({
      at: iso(r.at),
      orderNumber: r.order_number || null,
      customer: r.customer || null,
      store: r.store || null,
      refundedTo: refundedTo(r.refunded_to),
      amount: money(r.amount),
      note: r.note || null,
      _wallet: r.refunded_to === 'wallet',
    }));
    const toWallet = sumMoney(refunds.filter((r) => r._wallet), 'amount');
    const toGateway = sumMoney(refunds.filter((r) => !r._wallet), 'amount');

    const kept = keptRows.map((r) => ({
      orderNumber: r.order_number,
      cancelledAt: iso(r.cancelled_at),
      customer: r.customer || 'Walk-in customer',
      store: r.store || 'No store',
      channel: CHANNEL_LABELS[r.channel] || r.channel,
      paid: money(r.paid),
    }));
    const keptTotal = sumMoney(kept, 'paid');

    const refundCols = [
      col('at', 'When', 'datetime'),
      col('orderNumber', 'Order', 'text'),
      col('customer', 'Customer', 'text'),
      col('store', 'Store', 'text'),
      col('refundedTo', 'Refunded to', 'text'),
      col('amount', 'Amount', 'money'),
      col('note', 'Note', 'text'),
    ];
    const keptCols = [
      col('orderNumber', 'Order', 'text'),
      col('cancelledAt', 'Cancelled', 'datetime'),
      col('customer', 'Customer', 'text'),
      col('store', 'Store', 'text'),
      col('channel', 'Channel', 'text'),
      col('paid', 'Paid', 'money'),
    ];

    return {
      kpis: [
        { key: 'toWallet', label: 'Refunded to wallet', value: toWallet, format: 'money' },
        { key: 'toGateway', label: 'Refunded to card/UPI', value: toGateway, format: 'money' },
        { key: 'refunds', label: 'Refunds', value: refunds.length, format: 'count' },
        {
          key: 'kept',
          label: 'Kept on cancelled orders',
          value: keptTotal,
          format: 'money',
          hint: plural(kept.length, 'cancelled order'),
          ...(kept.length ? { tone: 'warn' } : {}),
        },
      ],
      charts: [],
      tables: [
        makeTable('refunds', 'Refunds', refundCols, refunds.map(({ _wallet, ...r }) => r), {
          cap: true, empty: 'No refunds in this period',
        }),
        makeTable('kept', 'Cancelled orders with money kept', keptCols, kept, {
          cap: true,
          totals: totalsRow(keptCols, kept, { money: ['paid'] }),
          empty: 'No cancelled orders kept money in this period',
        }),
      ],
      notes: [
        'Cancelled app orders paid online or from the wallet are refunded to the customer wallet, as credit for later orders.',
        'Counter (POS) cancellations are not refunded automatically: the money stays as paid until it is settled with the customer.',
        'Money kept counts cancelled orders whose cancellation falls in this period.',
      ],
    };
  },
};

/* ---------- 5. GST summary ---------- */

/** One sentence per channel and GST type when a channel has a single type in the period */
const GST_MODE_SENTENCES = {
  'app|inclusive': (rt) => `App and pickup prices already include ${rt}.`,
  'app|exclusive': (rt) => `App and pickup invoices add ${rt} on top.`,
  'app|none': () => 'App and pickup invoices in this period carry no GST (GST was off when they were issued).',
  'pos|exclusive': (rt) => `Counter (POS) bills add ${rt} on top.`,
  'pos|inclusive': (rt) => `Counter (POS) prices already include ${rt} (GST was set to inclusive).`,
  'pos|none': () => 'Counter (POS) bills in this period carry no GST (GST was off when they were billed).',
};
/** A part of the sentence for a channel with more than one GST type in the period */
const GST_MODE_PARTS = {
  inclusive: (n, rt) => `${n} with ${rt} inside the price`,
  exclusive: (n, rt) => `${n} with ${rt} added on top`,
  none: (n) => `${n} with no GST`,
};
const GST_MODES = ['inclusive', 'exclusive', 'none'];
const GST_SIDES = [{ key: 'app', label: 'App and pickup' }, { key: 'pos', label: 'Counter (POS)' }];

/**
 * How GST sits in the prices, built only from the (channel, GST type) pairs present in the summary rows (each row
 * carries its invoice count and how many of them are counter bills). Null when there are no invoices.
 */
const gstModeNote = (summary) => {
  const pairs = new Map();
  for (const r of summary) {
    if (!GST_MODES.includes(r.tax_mode)) continue;
    const pos = count(r.pos_invoices);
    for (const [side, n] of [['app', count(r.invoices) - pos], ['pos', pos]]) {
      if (n <= 0) continue;
      const key = `${side}|${r.tax_mode}`;
      const p = pairs.get(key) || { mode: r.tax_mode, invoices: 0, rates: new Set() };
      p.invoices += n;
      if (num(r.rate) > 0) p.rates.add(num(r.rate));
      pairs.set(key, p);
    }
  }
  const rateText = (p) => (p.rates.size === 1 ? `${[...p.rates][0]}% GST` : 'GST');
  const sentences = [];
  for (const side of GST_SIDES) {
    const present = GST_MODES.map((m) => pairs.get(`${side.key}|${m}`)).filter(Boolean);
    if (present.length === 1) {
      sentences.push(GST_MODE_SENTENCES[`${side.key}|${present[0].mode}`](rateText(present[0])));
    } else if (present.length > 1) {
      const parts = present.map((p) => GST_MODE_PARTS[p.mode](p.invoices, rateText(p)));
      sentences.push(`${side.label} invoices in this period: ${parts.join(', ')}.`);
    }
  }
  return sentences.length ? sentences.join(' ') : null;
};

const gstReport = {
  key: 'gst',
  title: 'GST summary',
  group: 'sales',
  description: 'GST on the invoices issued in the period, for filing returns.',
  usesType: false,
  usesGroup: true,
  openRange: false,
  platform: false,
  run: async (ctx) => {
    const w = where(ctx, { alias: 'i', time: 'i.issued_at', store: true });
    // Cancelled invoices: those cancelled in the period, and those issued in it but cancelled later (else a month's
    // figures would change after its return was filed, with no trace). One SELECT, so each invoice shows once.
    const wStore = where(ctx, { alias: 'i', store: true });
    const inPeriod = (column) => (ctx.range ? `(${column} >= :fromTs AND ${column} < :toTs)` : 'true');
    const GSTIN = `COALESCE(trim(i.seller->>'gstin'), '')`;
    const included = `FROM invoices i
      JOIN bookings b ON b.id = i.booking_id
      LEFT JOIN locations l ON l.id = i.location_id
      WHERE i.status = 'issued' AND b.status <> 'cancelled'${w.sql}`;

    const [summary, register, excluded] = await Promise.all([
      select(`SELECT ${bucketSql('i.issued_at', ctx.group)} AS bucket, i.location_id, l.name AS store, ${GSTIN} AS gstin,
          i.tax_mode, i.gst_rate AS rate, COUNT(*)::int AS invoices,
          COALESCE(SUM(i.taxable_amount), 0) AS taxable, COALESCE(SUM(i.cgst), 0) AS cgst,
          COALESCE(SUM(i.sgst), 0) AS sgst, COALESCE(SUM(i.igst), 0) AS igst, COALESCE(SUM(i.tax_total), 0) AS tax,
          COALESCE(SUM(i.round_off), 0) AS round_off, COALESCE(SUM(i.total), 0) AS invoice_value,
          COUNT(*) FILTER (WHERE i.issued_at > b.created_at + INTERVAL '7 days')::int AS late,
          COUNT(*) FILTER (WHERE ${CHANNEL('b')} = 'pos')::int AS pos_invoices
        ${included}
        GROUP BY 1, 2, 3, 4, 5, 6
        ORDER BY 1, 3, 4, 5, 6`, w.params),
      select(`SELECT i.invoice_number, ${IST_DAY('i.issued_at')} AS issued, b.order_number,
          ${IST_DAY('b.created_at')} AS order_date,
          COALESCE(NULLIF(trim(i.customer->>'name'), ''), b.customer_name) AS customer, l.name AS store,
          ${GSTIN} AS gstin, i.tax_mode, i.gst_rate AS rate, i.taxable_amount AS taxable, i.cgst, i.sgst, i.igst,
          i.tax_total AS tax, i.round_off, i.total
        ${included}
        ORDER BY i.issued_at, i.invoice_number`, w.params),
      select(`SELECT i.invoice_number, ${IST_DAY('x.at')} AS day, b.order_number, x.why, i.cancel_reason, i.total, x.at,
            to_char(i.cancelled_at AT TIME ZONE '${TIME_ZONE}', 'FMDD Mon YYYY') AS cancelled_on
          FROM invoices i LEFT JOIN bookings b ON b.id = i.booking_id
          CROSS JOIN LATERAL (SELECT CASE WHEN ${inPeriod('i.cancelled_at')} THEN 'cancelled' ELSE 'cancelled_later' END AS why,
            CASE WHEN ${inPeriod('i.cancelled_at')} THEN i.cancelled_at ELSE i.issued_at END AS at) x
          WHERE i.status = 'cancelled' AND (${inPeriod('i.cancelled_at')} OR ${inPeriod('i.issued_at')})${wStore.sql}
        UNION ALL
        SELECT i.invoice_number, ${IST_DAY('i.issued_at')}, b.order_number, 'order_cancelled', NULL, i.total, i.issued_at, NULL
          FROM invoices i JOIN bookings b ON b.id = i.booking_id
          WHERE i.status = 'issued' AND b.status = 'cancelled'${w.sql}
        ORDER BY 7, 1`, { ...wStore.params, ...w.params }),
    ]);

    const taxMode = (m) => TAX_MODE_LABELS[m] || m || 'No GST';
    const gstinText = (g) => (g ? g : 'Not set');

    const summaryRows = summary.map((r) => ({
      period: bucketLabel(r.bucket, ctx.group, labelsNeedYear(ctx.range)),
      store: r.store || 'No store',
      gstin: gstinText(r.gstin),
      taxMode: taxMode(r.tax_mode),
      rate: num(r.rate),
      invoices: count(r.invoices),
      taxable: money(r.taxable),
      cgst: money(r.cgst),
      sgst: money(r.sgst),
      igst: money(r.igst),
      tax: money(r.tax),
      roundOff: money(r.round_off),
      invoiceValue: money(r.invoice_value),
    }));
    const MONEY_KEYS = ['taxable', 'cgst', 'sgst', 'igst', 'tax', 'roundOff'];
    const tot = { invoices: sumCount(summaryRows, 'invoices'), invoiceValue: sumMoney(summaryRows, 'invoiceValue') };
    for (const k of MONEY_KEYS) tot[k] = sumMoney(summaryRows, k);

    // The tax per bucket for the chart: CGST and SGST, or one figure where it isn't split
    const taxParts = TAX.split ? ['cgst', 'sgst'] : ['tax'];
    const perBucket = new Map();
    for (const r of summary) {
      const b = perBucket.get(r.bucket) || { bucket: r.bucket, parts: [] };
      b.parts.push(r);
      perBucket.set(r.bucket, b);
    }
    const taxData = fillSeries(
      [...perBucket.values()].map(({ bucket, parts }) => ({ bucket, ...Object.fromEntries(taxParts.map((k) => [k, sumMoney(parts, k)])) })),
      ctx.range, ctx.group, taxParts,
    ).map((r) => ({ ...r, ...Object.fromEntries(taxParts.map((k) => [k, money(r[k])])) }));

    const registerRows = register.map((r) => ({
      invoiceNumber: r.invoice_number,
      issued: r.issued,
      orderNumber: r.order_number,
      orderDate: r.order_date,
      customer: r.customer || 'Walk-in customer',
      store: r.store || 'No store',
      gstin: gstinText(r.gstin),
      taxMode: taxMode(r.tax_mode),
      rate: num(r.rate),
      taxable: money(r.taxable),
      cgst: money(r.cgst),
      sgst: money(r.sgst),
      igst: money(r.igst),
      tax: money(r.tax),
      roundOff: money(r.round_off),
      total: money(r.total),
    }));

    const excludedReason = (r) => {
      if (r.why === 'cancelled') return r.cancel_reason ? `Invoice cancelled: ${r.cancel_reason}` : 'Invoice cancelled';
      if (r.why === 'cancelled_later') {
        return `Issued in this period, cancelled ${r.cancelled_on ? `on ${r.cancelled_on}` : 'later'}: ${r.cancel_reason || 'no reason given'}`;
      }
      return 'Order cancelled but invoice still issued';
    };
    const excludedRows = excluded.map((r) => ({
      invoiceNumber: r.invoice_number,
      date: r.day,
      orderNumber: r.order_number || null,
      reason: excludedReason(r),
      total: money(r.total),
    }));
    const cancelledLater = excluded.filter((r) => r.why === 'cancelled_later').length;

    const summaryCols = [
      col('period', ctx.group === 'month' ? 'Month' : 'Day', 'text'),
      col('store', 'Store', 'text'),
      col('gstin', 'GSTIN', 'text'),
      col('taxMode', 'GST type', 'text'),
      col('rate', 'Rate', 'percent'),
      col('invoices', 'Invoices', 'count'),
      col('taxable', 'Taxable value', 'money'),
      ...(TAX.split ? [col('cgst', 'CGST', 'money'), col('sgst', 'SGST', 'money'), col('igst', 'IGST', 'money')] : []),
      col('tax', 'Total GST', 'money'),
      col('roundOff', 'Round off', 'money'),
      col('invoiceValue', 'Invoice value', 'money'),
    ];
    const registerCols = [
      col('invoiceNumber', 'Invoice', 'text'),
      col('issued', 'Issued', 'date'),
      col('orderNumber', 'Order', 'text'),
      col('orderDate', 'Order date', 'date'),
      col('customer', 'Customer', 'text'),
      col('store', 'Store', 'text'),
      col('gstin', 'GSTIN', 'text'),
      col('taxMode', 'GST type', 'text'),
      col('rate', 'Rate', 'percent'),
      col('taxable', 'Taxable value', 'money'),
      ...(TAX.split ? [col('cgst', 'CGST', 'money'), col('sgst', 'SGST', 'money'), col('igst', 'IGST', 'money')] : []),
      col('tax', 'Total GST', 'money'),
      col('roundOff', 'Round off', 'money'),
      col('total', 'Invoice value', 'money'),
    ];
    const excludedCols = [
      col('invoiceNumber', 'Invoice', 'text'),
      col('date', 'Date', 'date'),
      col('orderNumber', 'Order', 'text'),
      col('reason', 'Why it is left out', 'text'),
      col('total', 'Invoice value', 'money'),
    ];

    // Notes
    const notes = [];
    const noGstin = summary.filter((r) => !r.gstin).reduce((t, r) => t + count(r.invoices), 0);
    if (noGstin > 0) {
      notes.push(`${plural(noGstin, 'invoice')} in this period ${noGstin === 1 ? 'has' : 'have'} no GSTIN. Add the GSTIN under More → Invoice & printing.`);
    }
    const late = sumCount(summary, 'late');
    notes.push(late > 0
      ? `${plural(late, 'invoice was', 'invoices were')} issued more than 7 days after the order (for example, filled in later). GST counts in the month an invoice is issued, not the order month.`
      : 'GST counts in the month an invoice is issued, not the order month.');
    const modeNote = gstModeNote(summary);
    if (modeNote) notes.push(modeNote);
    if (excludedRows.length) {
      notes.push('Cancelled invoices and invoices of cancelled orders are listed separately and are not in the totals.');
    }
    if (cancelledLater > 0) {
      notes.push(`${plural(cancelledLater, 'invoice')} issued in this period ${cancelledLater === 1 ? 'was' : 'were'} cancelled later; the totals show invoices as they stand now.`);
    }

    return {
      kpis: [
        { key: 'invoices', label: 'Invoices', value: tot.invoices, format: 'count' },
        { key: 'taxable', label: 'Taxable value', value: tot.taxable, format: 'money' },
        ...(TAX.split ? [
          { key: 'cgst', label: 'CGST', value: tot.cgst, format: 'money' },
          { key: 'sgst', label: 'SGST', value: tot.sgst, format: 'money' },
          { key: 'igst', label: 'IGST', value: tot.igst, format: 'money' },
        ] : []),
        { key: 'tax', label: 'Total GST', value: tot.tax, format: 'money' },
        { key: 'invoiceValue', label: 'Invoice value', value: tot.invoiceValue, format: 'money' },
      ],
      charts: [
        {
          key: 'taxByPeriod',
          title: ctx.group === 'month' ? 'GST by month' : 'GST by day',
          kind: 'stacked',
          format: 'money',
          series: TAX.split ? [{ key: 'cgst', label: 'CGST' }, { key: 'sgst', label: 'SGST' }] : [{ key: 'tax', label: 'Total GST' }],
          data: taxData,
        },
      ],
      tables: [
        makeTable('summary', 'GST summary', summaryCols, summaryRows, {
          totals: totalsRow(summaryCols, summaryRows, { money: [...MONEY_KEYS, 'invoiceValue'], counts: ['invoices'] }),
          empty: 'No invoices issued in this period',
        }),
        makeTable('register', 'Invoice register', registerCols, registerRows, {
          cap: true,
          totals: totalsRow(registerCols, registerRows, { money: [...MONEY_KEYS, 'total'] }),
          empty: 'No invoices issued in this period',
        }),
        makeTable('excluded', 'Left out of the GST totals', excludedCols, excludedRows, {
          cap: true,
          totals: totalsRow(excludedCols, excludedRows, { money: ['total'] }),
          empty: 'Nothing left out',
        }),
      ],
      notes,
    };
  },
};

module.exports = [salesReport, paymentsReport, duesReport, refundsReport, gstReport];
