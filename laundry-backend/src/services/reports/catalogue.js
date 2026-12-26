/**
 * Reports: services & customers (group `catalogue`).
 *   services   Services, garments and categories from the lines of orders placed in the period
 *   customers  New / returning customers, repeat rate and the top spenders
 *   promos     Discounts, promo codes and payments made from customer wallets
 *
 * Shapes follow the report contract (docs/ENHANCEMENT-DELIVERABLES.md §25). Every period filter uses India days
 * through where()/bucketSql(); the only SQL pieces built in code are fixed fragments, never user input.
 */
const { bucketSql, fillSeries, IST } = require('./range');
const {
  select, money, count, pct, where, NOT_ABANDONED, ITEM_DISCOUNT, CUSTOMER_KEY, formatPhone, capRows,
} = require('./sql');

const col = (key, label, format) => ({ key, label, format });
const kpi = (key, label, value, format, extra = {}) => ({ key, label, value, format, ...extra });
const periodLabel = (group) => (group === 'month' ? 'Month' : 'Day');

/** Channel label of an order (a fixed SQL fragment) */
const CHANNEL_SQL = (b = 'b') => `(CASE WHEN ${b}.order_type = 'offline' THEN 'Counter (POS)' `
  + `WHEN ${b}.order_source = 'pickup' THEN 'Pickup order' ELSE 'App order' END)`;
const CHANNEL_ORDER = ['App order', 'Pickup order', 'Counter (POS)'];

const table = (key, title, columns, rows, { totals = null, capped = null, note, empty } = {}) => {
  const c = capped || { rows, truncated: false, totalRows: rows.length };
  const out = { key, title, columns, rows: c.rows, totals, truncated: c.truncated, totalRows: c.totalRows };
  if (note) out.note = note;
  if (empty) out.empty = empty;
  return out;
};

/** A short '₹4,055' for hints */
const rupeeText = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// ---------------------------------------------------------------------------------------------------------------
// 9. Services & garments
// ---------------------------------------------------------------------------------------------------------------

/**
 * Order lines by the invoice rule: an order whose garments exist and whose price is final (pricing finalized, or
 * any POS order) is counted from its garments (one piece each); otherwise from its booking items, with pieces =
 * received, else picked-up, else ordered quantity. A missing service is the default service.
 */
const linesCte = (w, serviceId = null) => `
  WITH ob AS (
    SELECT b.id,
           (EXISTS (SELECT 1 FROM booking_garments g WHERE g.booking_id = b.id)
             AND (COALESCE(b.pricing_status, '') = 'finalized' OR b.order_type = 'offline')) AS use_garments
    FROM bookings b
    WHERE b.status <> 'cancelled' AND ${NOT_ABANDONED('b')}${w.sql}
  ),
  def AS (SELECT id FROM services WHERE is_default ORDER BY sort_order, name LIMIT 1),
  every_line AS (
    SELECT g.booking_id, COALESCE(g.service_id, (SELECT id FROM def)) AS service_id, g.item_id, g.name,
           1 AS pieces, COALESCE(g.line_total, 0) AS amount
    FROM booking_garments g
    JOIN ob ON ob.id = g.booking_id
    WHERE ob.use_garments
    UNION ALL
    SELECT bi.booking_id, COALESCE(bi.service_id, (SELECT id FROM def)), bi.item_id, bi.name,
           COALESCE(bi.received_quantity, bi.pickup_quantity, bi.quantity, 0), COALESCE(bi.line_total, 0)
    FROM booking_items bi
    JOIN ob ON ob.id = bi.booking_id
    WHERE NOT ob.use_garments
  ),
  lines AS (SELECT * FROM every_line${serviceId ? ' WHERE service_id = :serviceId' : ''})`;

const runServices = async (ctx) => {
  const w = where(ctx, { alias: 'b', time: 'b.created_at', store: true, type: true });
  // A store that prices by the service also gets its items under each service, and can pick one service
  const [{ on: byService } = {}] = await select('SELECT EXISTS (SELECT 1 FROM items WHERE service_prices_only) AS "on"');
  const serviceId = byService ? ctx.serviceId : null;
  if (serviceId) w.params.serviceId = serviceId;
  const cte = linesCte(w, serviceId);
  const [services, garments, categories, [tot], [def], serviceItems, choices] = await Promise.all([
    select(`${cte}
      SELECT l.service_id, MIN(s.name) AS service,
             COUNT(DISTINCT l.booking_id)::int AS orders, COALESCE(SUM(l.pieces), 0)::int AS pieces,
             COALESCE(SUM(l.amount), 0) AS amount
      FROM lines l
      LEFT JOIN services s ON s.id = l.service_id
      GROUP BY l.service_id
      ORDER BY amount DESC, pieces DESC`, w.params),
    select(`${cte}
      SELECT COALESCE(MIN(i.name), MIN(TRIM(l.name))) AS garment, MIN(c.name) AS category, MIN(sc.name) AS sub_category,
             BOOL_OR(i.id IS NOT NULL) AS in_catalogue,
             COUNT(DISTINCT l.booking_id)::int AS orders, COALESCE(SUM(l.pieces), 0)::int AS pieces,
             COALESCE(SUM(l.amount), 0) AS amount
      FROM lines l
      LEFT JOIN items i ON i.id = l.item_id
      LEFT JOIN categories c ON c.id = i.category_id
      LEFT JOIN sub_categories sc ON sc.id = i.sub_category_id
      GROUP BY COALESCE(l.item_id::text, 'name:' || lower(TRIM(l.name)))
      ORDER BY pieces DESC, amount DESC, garment`, w.params),
    select(`${cte}
      SELECT MIN(c.name) AS category, COALESCE(SUM(l.pieces), 0)::int AS pieces, COALESCE(SUM(l.amount), 0) AS amount
      FROM lines l
      LEFT JOIN items i ON i.id = l.item_id
      LEFT JOIN categories c ON c.id = i.category_id
      GROUP BY c.id
      ORDER BY amount DESC, pieces DESC`, w.params),
    select(`${cte}
      SELECT COUNT(DISTINCT l.booking_id)::int AS orders, COALESCE(SUM(l.pieces), 0)::int AS pieces,
             COALESCE(SUM(l.amount), 0) AS amount
      FROM lines l`, w.params),
    select('SELECT name FROM services WHERE is_default ORDER BY sort_order, name LIMIT 1'),
    byService ? select(`${cte}
      SELECT MIN(s.name) AS service, COALESCE(MIN(i.name), MIN(TRIM(l.name))) AS garment,
             COALESCE(SUM(l.pieces), 0)::int AS pieces, COALESCE(SUM(l.amount), 0) AS amount
      FROM lines l
      LEFT JOIN services s ON s.id = l.service_id
      LEFT JOIN items i ON i.id = l.item_id
      GROUP BY l.service_id, COALESCE(l.item_id::text, 'name:' || lower(TRIM(l.name)))
      ORDER BY MIN(s.sort_order), service, amount DESC, garment`, w.params) : [],
    byService ? select('SELECT id, name FROM services WHERE is_active OR id IN (SELECT service_id FROM booking_garments UNION SELECT service_id FROM booking_items) ORDER BY is_active DESC, sort_order, name') : [],
  ]);

  const defaultName = def ? def.name : null;
  const itemValue = money(tot && tot.amount);
  const totalPieces = count(tot && tot.pieces);
  const totalOrders = count(tot && tot.orders);

  const serviceRows = services.map((r) => ({
    service: r.service || (r.service_id ? 'Removed service' : 'No service'),
    orders: count(r.orders),
    pieces: count(r.pieces),
    itemValue: money(r.amount),
    share: pct(r.amount, itemValue),
  }));
  const garmentRows = garments.map((r) => {
    const pieces = count(r.pieces);
    const value = money(r.amount);
    let category = r.category || (r.in_catalogue ? 'No category' : 'Custom item');
    if (r.category && r.sub_category) category = `${r.category} · ${r.sub_category}`;
    return {
      garment: r.garment || 'Unnamed item',
      category,
      orders: count(r.orders),
      pieces,
      itemValue: value,
      avgPrice: pieces > 0 ? money(value / pieces) : null,
    };
  });
  const categoryRows = categories.map((r) => ({
    category: r.category || 'Other (custom or no category)',
    pieces: count(r.pieces),
    itemValue: money(r.amount),
  }));

  const serviceItemRows = serviceItems.map((r) => ({
    service: r.service || 'No service', garment: r.garment || 'Unnamed item', pieces: count(r.pieces), itemValue: money(r.amount),
  }));

  const topService = serviceRows[0] || null;
  const topGarment = garmentRows[0] || null;

  return {
    ...(byService && { services: choices, serviceId }),
    kpis: [
      kpi('pieces', 'Pieces', totalPieces, 'count'),
      kpi('orders', 'Orders', totalOrders, 'count'),
      kpi('itemValue', 'Item value', itemValue, 'money', { hint: 'After item discounts; before order discounts, GST and delivery fees' }),
      kpi('topService', 'Top service', topService ? topService.service : null, 'text',
        topService ? { hint: `${rupeeText(topService.itemValue)} of item value` } : {}),
      kpi('topGarment', 'Top garment', topGarment ? topGarment.garment : null, 'text',
        topGarment ? { hint: `${topGarment.pieces} ${topGarment.pieces === 1 ? 'piece' : 'pieces'}` } : {}),
    ],
    charts: [
      {
        key: 'byService',
        title: 'Item value by service',
        kind: 'pie',
        format: 'money',
        series: [{ key: 'value', label: 'Item value' }],
        data: serviceRows.filter((r) => r.itemValue > 0).map((r) => ({ label: r.service, value: r.itemValue })),
      },
      {
        key: 'topGarments',
        title: 'Top 10 garments by pieces',
        kind: 'bar',
        format: 'count',
        series: [{ key: 'pieces', label: 'Pieces' }],
        data: garmentRows.slice(0, 10).map((r) => ({ label: r.garment, pieces: r.pieces })),
      },
    ],
    tables: [
      table('byService', 'By service', [
        col('service', 'Service', 'text'),
        col('orders', 'Orders', 'count'),
        col('pieces', 'Pieces', 'count'),
        col('itemValue', 'Item value', 'money'),
        col('share', 'Share', 'percent'),
      ], serviceRows, {
        totals: serviceRows.length ? {
          service: 'Total', orders: totalOrders, pieces: totalPieces, itemValue, share: itemValue > 0 ? 100 : null,
        } : null,
        note: 'An order with more than one service counts once in the total.',
        empty: 'No orders in this period',
      }),
      ...(byService ? [table('byServiceItem', 'By service and item', [
        col('service', 'Service', 'text'),
        col('garment', 'Garment', 'text'),
        col('pieces', 'Pieces', 'count'),
        col('itemValue', 'Item value', 'money'),
      ], serviceItemRows, {
        capped: capRows(serviceItemRows),
        totals: serviceItemRows.length ? { service: 'Total', garment: null, pieces: totalPieces, itemValue } : null,
        empty: 'No orders in this period',
      })] : []),
      table('byGarment', 'By garment', [
        col('garment', 'Garment', 'text'),
        col('category', 'Category', 'text'),
        col('orders', 'Orders', 'count'),
        col('pieces', 'Pieces', 'count'),
        col('itemValue', 'Item value', 'money'),
        col('avgPrice', 'Average price', 'money'),
      ], garmentRows, { capped: capRows(garmentRows), empty: 'No orders in this period' }),
      table('byCategory', 'By category', [
        col('category', 'Category', 'text'),
        col('pieces', 'Pieces', 'count'),
        col('itemValue', 'Item value', 'money'),
      ], categoryRows, {
        totals: categoryRows.length ? { category: 'Total', pieces: totalPieces, itemValue } : null,
        empty: 'No orders in this period',
      }),
    ],
    notes: [
      'From orders placed in the period, not cancelled. Item value is after item (per-garment) discounts and includes '
        + 'garment extra charges; it is before order discounts, GST and delivery fees.',
      defaultName
        ? `App items without a service count as ${defaultName} (the default service).`
        : 'App items without a service are shown as "No service" (no default service is set).',
      'Garment-priced orders are counted from their tagged garments (one piece each); others from the items ordered.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 10. Customers
// ---------------------------------------------------------------------------------------------------------------
const runCustomers = async (ctx) => {
  // Scope = store and channel, all dates (a customer is new when their first order in scope is in the period)
  const scope = where(ctx, { alias: 'b', time: null, store: true, type: true });
  const params = { ...scope.params, fromTs: ctx.range.fromTs, toTs: ctx.range.toTs };
  const cte = `
    WITH o AS (
      SELECT b.id, b.created_at, b.total, b.amount_paid, b.user_id,
             COALESCE(NULLIF(TRIM(b.customer_name), ''), u.name) AS cname,
             COALESCE(${CUSTOMER_KEY('b', 'u')}, 'unknown') AS ck,
             (b.created_at >= :fromTs AND b.created_at < :toTs) AS in_period
      FROM bookings b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.status <> 'cancelled' AND ${NOT_ABANDONED('b')}${scope.sql}
    ),
    k AS (
      SELECT ck,
             MIN(created_at) AS first_at,
             MAX(created_at) AS last_at,
             COUNT(*) FILTER (WHERE in_period)::int AS orders,
             COALESCE(SUM(total) FILTER (WHERE in_period), 0) AS spend,
             COALESCE(SUM(amount_paid) FILTER (WHERE in_period), 0) AS paid,
             COALESCE(SUM(GREATEST(total - amount_paid, 0)) FILTER (WHERE in_period), 0) AS due,
             BOOL_OR(user_id IS NOT NULL) AS has_account,
             (array_agg(cname ORDER BY created_at DESC) FILTER (WHERE cname IS NOT NULL))[1] AS name
      FROM o
      GROUP BY ck
      HAVING COUNT(*) FILTER (WHERE in_period) > 0
    )`;

  const [[sum], top, periods] = await Promise.all([
    select(`${cte}
      SELECT COUNT(*)::int AS customers,
             COUNT(*) FILTER (WHERE first_at >= :fromTs)::int AS new_customers,
             COUNT(*) FILTER (WHERE orders >= 2)::int AS repeaters,
             COUNT(*) FILTER (WHERE has_account)::int AS app_customers,
             COALESCE(SUM(spend), 0) AS spend,
             COALESCE(SUM(orders), 0)::int AS orders
      FROM k`, params),
    select(`${cte}
      SELECT ck, name, has_account, orders, spend, paid, due,
             to_char(first_at AT TIME ZONE '${IST}', 'YYYY-MM-DD') AS first_order,
             to_char(last_at AT TIME ZONE '${IST}', 'YYYY-MM-DD') AS last_order
      FROM k
      ORDER BY spend DESC, orders DESC, last_at DESC
      LIMIT 50`, params),
    select(`
      WITH o AS (
        SELECT b.created_at, COALESCE(${CUSTOMER_KEY('b', 'u')}, 'unknown') AS ck
        FROM bookings b
        LEFT JOIN users u ON u.id = b.user_id
        WHERE b.status <> 'cancelled' AND ${NOT_ABANDONED('b')}${scope.sql} AND b.created_at < :toTs
      ),
      f AS (SELECT ck, MIN(created_at) AS first_at FROM o GROUP BY ck)
      SELECT ${bucketSql('o.created_at', ctx.group)} AS bucket,
             COUNT(DISTINCT o.ck)::int AS customers,
             COUNT(DISTINCT o.ck) FILTER (WHERE ${bucketSql('f.first_at', ctx.group)} = ${bucketSql('o.created_at', ctx.group)})::int AS "new"
      FROM o
      JOIN f ON f.ck = o.ck
      WHERE o.created_at >= :fromTs
      GROUP BY 1`, params),
  ]);

  const customers = count(sum && sum.customers);
  const newCustomers = count(sum && sum.new_customers);
  const returning = customers - newCustomers;
  const repeaters = count(sum && sum.repeaters);
  const appCustomers = count(sum && sum.app_customers);
  const spend = money(sum && sum.spend);

  const series = fillSeries(periods, ctx.range, ctx.group, ['customers', 'new']).map((r) => ({
    ...r, returning: r.customers - r.new,
  }));

  const topRows = top.map((r) => {
    const digits = /^\d+$/.test(String(r.ck || '')) ? r.ck : null;
    return {
      customer: r.name || null,
      phone: digits ? formatPhone(digits) : null,
      type: r.has_account ? 'App' : 'Walk-in',
      orders: count(r.orders),
      spend: money(r.spend),
      paid: money(r.paid),
      due: money(r.due),
      firstOrder: r.first_order,
      lastOrder: r.last_order,
    };
  });

  // New / returning are judged within the picked store and channel, so the note names both
  let storeNote = ctx.locationId
    ? 'New = the customer\'s first order at this store is in the period; returning = they also ordered here before.'
    : 'New = the customer\'s first order is in the period; returning = they also ordered before.';
  if (ctx.type) {
    const channel = ctx.type === 'online' ? 'app & pickup' : 'counter (POS)';
    const elsewhere = ctx.type === 'online' ? 'at the counter' : 'in the app';
    const here = ctx.locationId ? ' at this store' : '';
    storeNote = `New = the customer's first ${channel} order${here} is in the period; they may have ordered ${elsewhere} before. `
      + `Returning = they also placed ${ctx.type === 'online' ? 'an app or pickup' : 'a counter'} order${here} before.`;
  }

  return {
    kpis: [
      kpi('customers', 'Customers', customers, 'count', { hint: 'Ordered in this period' }),
      kpi('newCustomers', 'New', newCustomers, 'count'),
      kpi('returning', 'Returning', returning, 'count'),
      kpi('repeatRate', 'Ordered 2+ times', pct(repeaters, customers), 'percent', { hint: `${repeaters} of ${customers} customers` }),
      kpi('appCustomers', 'App customers', appCustomers, 'count'),
      kpi('walkIns', 'Walk-in customers', customers - appCustomers, 'count'),
      kpi('avgSpend', 'Average spend', customers > 0 ? money(spend / customers) : null, 'money', { hint: 'Per customer in this period' }),
    ],
    charts: [
      {
        key: 'newVsReturning',
        title: 'New and returning customers',
        kind: 'stacked',
        format: 'count',
        series: [{ key: 'new', label: 'New' }, { key: 'returning', label: 'Returning' }],
        data: series.map((r) => ({ bucket: r.bucket, label: r.label, new: r.new, returning: r.returning })),
      },
    ],
    tables: [
      table('top', 'Top customers by spend', [
        col('customer', 'Customer', 'text'),
        col('phone', 'Phone', 'phone'),
        col('type', 'Type', 'text'),
        col('orders', 'Orders', 'count'),
        col('spend', 'Spend', 'money'),
        col('paid', 'Paid', 'money'),
        col('due', 'Due', 'money'),
        col('firstOrder', 'First order', 'date'),
        col('lastOrder', 'Last order', 'date'),
      ], topRows, {
        capped: { rows: topRows, truncated: customers > topRows.length, totalRows: customers },
        note: 'The 50 customers who spent the most in this period. First and last order are across all dates.',
        empty: 'No customers in this period',
      }),
      table('byPeriod', 'By period', [
        col('label', periodLabel(ctx.group), 'text'),
        col('customers', 'Customers', 'count'),
        col('new', 'New', 'count'),
        col('returning', 'Returning', 'count'),
      ], series, {
        note: 'A customer who ordered in several periods counts in each, so the rows don\'t add up to the period total.',
      }),
    ],
    notes: [
      'Customers are matched by mobile number. Cancelled orders and unpaid online checkouts are left out.',
      storeNote,
      'Spend is the order total of orders placed in the period.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 11. Discounts, promos & wallet
// ---------------------------------------------------------------------------------------------------------------
const runPromos = async (ctx) => {
  const w = where(ctx, { alias: 'b', time: 'b.created_at', store: true, type: false });
  const pw = where(ctx, { alias: 'b', time: 'p.created_at', store: true, type: false });
  const base = `b.status <> 'cancelled' AND ${NOT_ABANDONED('b')}${w.sql}`;
  // Every discount on an order: the order-level one (promo, member plan or staff) plus per-garment discounts
  const allDiscount = `(COALESCE(b.discount, 0) + ${ITEM_DISCOUNT('b')})`;

  const [[sum], [wallet], codes, channels] = await Promise.all([
    select(`
      SELECT COUNT(*) FILTER (WHERE b.promo_code_id IS NOT NULL)::int AS promo_orders,
             COALESCE(SUM(b.discount) FILTER (WHERE b.promo_code_id IS NOT NULL), 0) AS promo_discount,
             COALESCE(SUM(${allDiscount}), 0) AS all_discounts,
             COUNT(*) FILTER (WHERE ${allDiscount} > 0)::int AS discounted_orders
      FROM bookings b
      WHERE ${base}`, w.params),
    select(`
      SELECT COALESCE(SUM(p.amount), 0) AS amount, COUNT(DISTINCT p.booking_id)::int AS orders
      FROM payments p
      JOIN bookings b ON b.id = p.booking_id
      WHERE p.status = 'captured' AND p.kind = 'payment' AND p.method = 'wallet'${pw.sql}`, pw.params),
    select(`
      SELECT MIN(pc.code) AS code, MIN(pc.title) AS title, COUNT(*)::int AS orders,
             COALESCE(SUM(b.subtotal), 0) AS subtotal, COALESCE(SUM(b.discount), 0) AS discount,
             COALESCE(SUM(b.total), 0) AS net
      FROM bookings b
      LEFT JOIN promo_codes pc ON pc.id = b.promo_code_id
      WHERE b.promo_code_id IS NOT NULL AND ${base}
      GROUP BY b.promo_code_id
      ORDER BY discount DESC, orders DESC`, w.params),
    select(`
      SELECT ${CHANNEL_SQL('b')} AS channel,
             COUNT(*) FILTER (WHERE ${allDiscount} > 0)::int AS orders_with_discount,
             COALESCE(SUM(${allDiscount}), 0) AS discount
      FROM bookings b
      WHERE ${base}
      GROUP BY 1`, w.params),
  ]);

  const codeRows = codes.map((r) => ({
    code: r.code || 'Deleted code',
    title: r.title || null,
    orders: count(r.orders),
    subtotal: money(r.subtotal),
    discount: money(r.discount),
    netSales: money(r.net),
  }));
  const channelRows = channels
    .map((r) => ({ channel: r.channel, ordersWithDiscount: count(r.orders_with_discount), discount: money(r.discount) }))
    .sort((a, b) => CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel));

  const sumMoney = (rows, k) => money(rows.reduce((s, r) => s + r[k], 0));
  const sumCount = (rows, k) => rows.reduce((s, r) => s + r[k], 0);

  return {
    kpis: [
      kpi('promoOrders', 'Orders with a promo code', count(sum && sum.promo_orders), 'count'),
      kpi('promoDiscount', 'Promo discount', money(sum && sum.promo_discount), 'money', { hint: 'includes any member-plan discount' }),
      kpi('allDiscounts', 'All discounts given', money(sum && sum.all_discounts), 'money', {
        hint: `On ${count(sum && sum.discounted_orders)} orders`,
      }),
      kpi('walletPaid', 'Paid from customer wallet', money(wallet && wallet.amount), 'money', { hint: 'By payment date' }),
      kpi('walletOrders', 'Orders paid from wallet', count(wallet && wallet.orders), 'count'),
    ],
    charts: [],
    tables: [
      table('byCode', 'By promo code', [
        col('code', 'Code', 'text'),
        col('title', 'Offer', 'text'),
        col('orders', 'Orders', 'count'),
        col('subtotal', 'Item value', 'money'),
        col('discount', 'Discount', 'money'),
        col('netSales', 'Net sales', 'money'),
      ], codeRows, {
        totals: codeRows.length ? {
          code: 'Total',
          title: null,
          orders: sumCount(codeRows, 'orders'),
          subtotal: sumMoney(codeRows, 'subtotal'),
          discount: sumMoney(codeRows, 'discount'),
          netSales: sumMoney(codeRows, 'netSales'),
        } : null,
        empty: 'No promo codes used in this period',
      }),
      table('byChannel', 'Discounts by channel', [
        col('channel', 'Channel', 'text'),
        col('ordersWithDiscount', 'Orders with a discount', 'count'),
        col('discount', 'Discount', 'money'),
      ], channelRows, {
        totals: channelRows.length ? {
          channel: 'Total',
          ordersWithDiscount: sumCount(channelRows, 'ordersWithDiscount'),
          discount: sumMoney(channelRows, 'discount'),
        } : null,
        empty: 'No orders in this period',
      }),
    ],
    notes: [
      'Discounts are from orders placed in the period, not cancelled.',
      'All discounts given and Discounts by channel include per-garment discounts as well as order discounts.',
      'The promo and member-plan discounts are stored together, so a promo discount can include a member discount.',
      'POS discounts are entered by staff at the counter.',
      'Wallet payments are counted on the day they were made; the money was topped up earlier, so it is not new cash.',
    ],
  };
};

module.exports = [
  {
    key: 'services',
    title: 'Services & garments',
    group: 'catalogue',
    description: 'What was cleaned in the orders placed in the period: services, garments and categories.',
    usesType: true,
    usesGroup: false,
    openRange: false,
    platform: false,
    run: runServices,
  },
  {
    key: 'customers',
    title: 'Customers',
    group: 'catalogue',
    description: 'Who ordered in the period: new and returning customers, repeat orders and the top spenders.',
    usesType: true,
    usesGroup: true,
    openRange: false,
    platform: false,
    run: runCustomers,
  },
  {
    key: 'promos',
    title: 'Discounts, promos & wallet',
    group: 'catalogue',
    description: 'Discounts and promo codes on orders placed in the period, and payments made from customer wallets.',
    usesType: false,
    usesGroup: false,
    openRange: false,
    platform: false,
    run: runPromos,
  },
];
