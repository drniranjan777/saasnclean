/**
 * Reports: orders (group `orders`).
 *   orders         Orders placed in the period by status, store, channel and period (cancelled included)
 *   turnaround     Time to ready / handover and on-time against the due date
 *   cancellations  Orders cancelled in the period: reasons, who, and what happened to the money
 *
 * Shapes follow the report contract (docs/ENHANCEMENT-DELIVERABLES.md §25). Every period filter uses India days
 * through where()/bucketSql(); the only SQL pieces built in code are fixed fragments, never user input.
 */
const { UTC_OFFSET } = require('../../config/store-time');
const { bucketSql, fillSeries, IST } = require('./range');
const {
  select, money, count, pct, hours, where, NOT_ABANDONED, DUE_AT, CANCEL_AT, capRows,
} = require('./sql');

const STATUS_ORDER = ['pending', 'confirmed', 'pickup_scheduled', 'picked_up', 'in_process', 'ready', 'out_for_delivery',
  'delivered', 'ready_for_pickup', 'collected', 'cancelled'];
const STATUS_LABELS = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  pickup_scheduled: 'Pickup scheduled',
  picked_up: 'Picked up',
  in_process: 'In process',
  ready: 'Ready',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  ready_for_pickup: 'Ready for pickup',
  collected: 'Collected',
  cancelled: 'Cancelled',
};
const statusLabel = (s) => STATUS_LABELS[s] || String(s || '').replace(/_/g, ' ');

const ROLE_LABELS = {
  admin: 'Owner',
  manager: 'Branch Manager',
  counter_staff: 'Counter Staff',
  workshop_staff: 'Workshop Staff',
  driver: 'Delivery partner',
  superadmin: 'Super Admin',
};

const COMPLETED = new Set(['delivered', 'collected']);
const NO_STORE = 'No store';

/** Channel label of an order (a fixed SQL fragment) */
const CHANNEL_SQL = (b = 'b') => `(CASE WHEN ${b}.order_type = 'offline' THEN 'Counter (POS)' `
  + `WHEN ${b}.order_source = 'pickup' THEN 'Pickup order' ELSE 'App order' END)`;

const iso = (v) => (v ? new Date(v).toISOString() : null);
/** Chart axis labels stay short; tables keep the full text */
const short = (text, max = 40) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const col = (key, label, format) => ({ key, label, format });
const kpi = (key, label, value, format, extra = {}) => ({ key, label, value, format, ...extra });
const periodLabel = (group) => (group === 'month' ? 'Month' : 'Day');
const prettyDay = (day) => new Date(`${day}T12:00:00${UTC_OFFSET}`)
  .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST });

/** Sums the numeric columns of rows into a totals row whose first column reads 'Total' (null for an empty table) */
const totalsOf = (rows, firstKey, sumKeys, extra = {}) => {
  if (!rows.length) return null;
  const out = { [firstKey]: 'Total' };
  for (const k of sumKeys) out[k] = rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  return { ...out, ...extra };
};

const table = (key, title, columns, rows, { totals = null, capped = null, note, empty } = {}) => {
  const c = capped || { rows, truncated: false, totalRows: rows.length };
  const out = { key, title, columns, rows: c.rows, totals, truncated: c.truncated, totalRows: c.totalRows };
  if (note) out.note = note;
  if (empty) out.empty = empty;
  return out;
};

// ---------------------------------------------------------------------------------------------------------------
// 6. Orders
// ---------------------------------------------------------------------------------------------------------------
const runOrders = async (ctx) => {
  const w = where(ctx, { alias: 'b', time: 'b.created_at', store: true, type: true });
  const [groups, [abandoned]] = await Promise.all([
    select(`
      SELECT ${bucketSql('b.created_at', ctx.group)} AS bucket, b.location_id, l.name AS store,
             b.order_type::text AS order_type, b.status::text AS status, COUNT(*)::int AS n
      FROM bookings b
      LEFT JOIN locations l ON l.id = b.location_id
      WHERE ${NOT_ABANDONED('b')}${w.sql}
      GROUP BY 1, 2, 3, 4, 5`, w.params),
    select(`
      SELECT COUNT(*)::int AS n
      FROM bookings b
      WHERE NOT (${NOT_ABANDONED('b')})${w.sql}`, w.params),
  ]);

  let orders = 0; let online = 0; let offline = 0; let completed = 0; let cancelled = 0;
  const byStatus = new Map(); // status -> { online, offline }
  const byStore = new Map(); // location id -> row
  const byBucket = new Map(); // bucket -> row
  for (const g of groups) {
    const n = count(g.n);
    const isOnline = g.order_type === 'online';
    const done = COMPLETED.has(g.status);
    const isCancelled = g.status === 'cancelled';
    orders += n;
    if (isOnline) online += n; else offline += n;
    if (done) completed += n;
    if (isCancelled) cancelled += n;

    const s = byStatus.get(g.status) || { online: 0, offline: 0 };
    s[isOnline ? 'online' : 'offline'] += n;
    byStatus.set(g.status, s);

    const storeKey = g.location_id || '';
    const st = byStore.get(storeKey) || {
      store: g.store || NO_STORE, orders: 0, online: 0, offline: 0, completed: 0, cancelled: 0, open: 0,
    };
    st.orders += n;
    st[isOnline ? 'online' : 'offline'] += n;
    if (done) st.completed += n; else if (isCancelled) st.cancelled += n; else st.open += n;
    byStore.set(storeKey, st);

    const b = byBucket.get(g.bucket) || {
      bucket: g.bucket, orders: 0, online: 0, offline: 0, completed: 0, cancelled: 0,
    };
    b.orders += n;
    b[isOnline ? 'online' : 'offline'] += n;
    if (done) b.completed += n;
    if (isCancelled) b.cancelled += n;
    byBucket.set(g.bucket, b);
  }
  const open = orders - completed - cancelled;

  const series = fillSeries([...byBucket.values()], ctx.range, ctx.group, ['orders', 'online', 'offline', 'completed', 'cancelled']);
  const statusRows = STATUS_ORDER.filter((s) => byStatus.has(s)).map((s) => {
    const v = byStatus.get(s);
    return { status: s, online: v.online, offline: v.offline, total: v.online + v.offline };
  });
  const storeRows = [...byStore.values()].sort((a, b) => b.orders - a.orders || a.store.localeCompare(b.store));

  const abandonedN = count(abandoned && abandoned.n);
  const notes = ['Orders are counted on the day they were placed. Cancelled orders are included.'];
  if (abandonedN > 0) {
    notes.push(`${abandonedN} unpaid online ${abandonedN === 1 ? 'checkout is' : 'checkouts are'} left out (card/UPI payment never completed).`);
  }

  return {
    kpis: [
      kpi('orders', 'Orders', orders, 'count'),
      kpi('online', 'App & pickup', online, 'count'),
      kpi('offline', 'Counter (POS)', offline, 'count'),
      kpi('completed', 'Completed', completed, 'count', { hint: 'Delivered or collected' }),
      kpi('open', 'Open', open, 'count', { hint: 'Not yet handed over' }),
      kpi('cancelled', 'Cancelled', cancelled, 'count'),
      kpi('cancelRate', 'Cancel rate', pct(cancelled, orders), 'percent', { hint: `${cancelled} of ${orders} orders` }),
    ],
    charts: [
      {
        key: 'byPeriod',
        title: 'Orders by period',
        kind: 'stacked',
        format: 'count',
        series: [{ key: 'online', label: 'App & pickup' }, { key: 'offline', label: 'Counter (POS)' }],
        data: series.map((r) => ({ bucket: r.bucket, label: r.label, online: r.online, offline: r.offline })),
      },
      {
        key: 'byStatus',
        title: 'Orders by status',
        kind: 'bar',
        format: 'count',
        series: [{ key: 'orders', label: 'Orders' }],
        data: statusRows.map((r) => ({ label: statusLabel(r.status), orders: r.total })),
      },
    ],
    tables: [
      table('byStatus', 'By status', [
        col('status', 'Status', 'status'),
        col('online', 'App & pickup', 'count'),
        col('offline', 'Counter (POS)', 'count'),
        col('total', 'Total', 'count'),
      ], statusRows, { totals: totalsOf(statusRows, 'status', ['online', 'offline', 'total']), empty: 'No orders in this period' }),
      table('byStore', 'By store', [
        col('store', 'Store', 'text'),
        col('orders', 'Orders', 'count'),
        col('online', 'App & pickup', 'count'),
        col('offline', 'Counter (POS)', 'count'),
        col('completed', 'Completed', 'count'),
        col('cancelled', 'Cancelled', 'count'),
        col('open', 'Open', 'count'),
      ], storeRows, {
        totals: totalsOf(storeRows, 'store', ['orders', 'online', 'offline', 'completed', 'cancelled', 'open']),
        empty: 'No orders in this period',
      }),
      table('byPeriod', 'By period', [
        col('label', periodLabel(ctx.group), 'text'),
        col('orders', 'Orders', 'count'),
        col('online', 'App & pickup', 'count'),
        col('offline', 'Counter (POS)', 'count'),
        col('completed', 'Completed', 'count'),
        col('cancelled', 'Cancelled', 'count'),
      ], series, {
        totals: totalsOf(series, 'label', ['orders', 'online', 'offline', 'completed', 'cancelled']),
      }),
    ],
    notes,
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 7. Turnaround & on-time
// ---------------------------------------------------------------------------------------------------------------
const PUNCTUALITY = [
  ['on_time', 'On time'],
  ['late', 'Late'],
  ['overdue_open', 'Overdue (open)'],
  ['open', 'Open'],
  ['no_due', 'No due date'],
  ['cancelled', 'Cancelled'],
];

/**
 * Per-order milestones and punctuality for orders placed in the period (CTE named t).
 * Ready = the LAST in_process → ready status step: only the owner's correction (a 'correction' row, not a status
 * step) can send an order back to in_process, so an earlier ready step was a mistake and the last one stuck.
 */
const turnaroundCte = (ctx, w) => `
  WITH base AS (
    SELECT b.id, b.order_number, b.order_type::text AS order_type, b.status::text AS status, b.location_id,
           b.created_at, COALESCE(NULLIF(TRIM(b.customer_name), ''), u.name) AS customer,
           COALESCE(b.delivered_at, b.collected_at) AS done_at,
           ${DUE_AT('b')} AS due_at,
           (SELECT MIN(e.created_at) FROM booking_events e
             WHERE e.booking_id = b.id AND e.type = 'status' AND e.to_status = 'picked_up') AS picked_up_at,
           (SELECT MAX(e.created_at) FROM booking_events e
             WHERE e.booking_id = b.id AND e.type = 'status' AND e.from_status = 'in_process' AND e.to_status = 'ready') AS ready_at
    FROM bookings b
    LEFT JOIN users u ON u.id = b.user_id
    WHERE ${NOT_ABANDONED('b')}${w.sql}
  ),
  s AS (
    SELECT base.*,
           CASE WHEN order_type = 'online' THEN COALESCE(picked_up_at, created_at) ELSE created_at END AS start_at
    FROM base
  ),
  t AS (
    SELECT s.*,
           CASE WHEN due_at IS NULL THEN 'no_due'
                WHEN done_at IS NOT NULL THEN CASE WHEN done_at <= due_at THEN 'on_time' ELSE 'late' END
                WHEN status = 'cancelled' THEN 'cancelled'
                WHEN CAST(:now AS timestamptz) > due_at THEN 'overdue_open'
                ELSE 'open' END AS punctuality,
           CASE WHEN ready_at >= start_at THEN EXTRACT(EPOCH FROM (ready_at - start_at)) / 3600.0 END AS hrs_ready,
           CASE WHEN done_at >= created_at THEN EXTRACT(EPOCH FROM (done_at - created_at)) / 3600.0 END AS hrs_handover
    FROM s
  )`;

const runTurnaround = async (ctx) => {
  const w = where(ctx, { alias: 'b', time: 'b.created_at', store: true, type: true });
  const params = { ...w.params, now: ctx.now };
  const cte = turnaroundCte(ctx, w);
  const [summary, periods, lateRows, [history]] = await Promise.all([
    select(`${cte}
      SELECT GROUPING(t.location_id) AS is_total, t.location_id, MIN(l.name) AS store,
             COUNT(*)::int AS orders,
             COUNT(*) FILTER (WHERE punctuality = 'on_time')::int AS on_time,
             COUNT(*) FILTER (WHERE punctuality = 'late')::int AS late,
             COUNT(*) FILTER (WHERE punctuality = 'overdue_open')::int AS overdue_open,
             COUNT(*) FILTER (WHERE punctuality = 'open')::int AS open,
             COUNT(*) FILTER (WHERE punctuality = 'no_due')::int AS no_due,
             COUNT(*) FILTER (WHERE punctuality = 'cancelled')::int AS cancelled,
             COUNT(hrs_ready)::int AS n_ready,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY hrs_ready) AS med_ready,
             COUNT(hrs_handover)::int AS n_handover,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY hrs_handover) AS med_handover
      FROM t
      LEFT JOIN locations l ON l.id = t.location_id
      GROUP BY GROUPING SETS ((t.location_id), ())`, params),
    select(`${cte}
      SELECT ${bucketSql('t.created_at', ctx.group)} AS bucket,
             COUNT(*) FILTER (WHERE punctuality = 'on_time')::int AS "onTime",
             COUNT(*) FILTER (WHERE punctuality = 'late')::int AS late
      FROM t
      GROUP BY 1`, params),
    select(`${cte}
      SELECT t.order_number, l.name AS store, t.customer, t.created_at, t.due_at, t.done_at, t.status, t.punctuality,
             EXTRACT(EPOCH FROM (COALESCE(t.done_at, CAST(:now AS timestamptz)) - t.due_at)) / 3600.0 AS hours_late
      FROM t
      LEFT JOIN locations l ON l.id = t.location_id
      WHERE t.punctuality IN ('late', 'overdue_open')
      ORDER BY hours_late DESC, t.created_at`, params),
    select(`SELECT to_char(MIN(created_at) AT TIME ZONE '${IST}', 'YYYY-MM-DD') AS first_day FROM booking_events`),
  ]);

  const total = summary.find((r) => Number(r.is_total) === 1) || {};
  const tot = {
    orders: count(total.orders),
    onTime: count(total.on_time),
    late: count(total.late),
    overdueOpen: count(total.overdue_open),
    open: count(total.open),
    noDue: count(total.no_due),
    cancelled: count(total.cancelled),
    nReady: count(total.n_ready),
    nHandover: count(total.n_handover),
    medReady: hours(total.med_ready),
    medHandover: hours(total.med_handover),
  };
  const onTimePct = pct(tot.onTime, tot.onTime + tot.late);
  let onTimeTone;
  if (onTimePct !== null) onTimeTone = onTimePct >= 90 ? 'good' : (onTimePct < 75 ? 'bad' : 'warn');

  const storeRows = summary.filter((r) => Number(r.is_total) !== 1).map((r) => ({
    store: r.store || NO_STORE,
    orders: count(r.orders),
    onTime: count(r.on_time),
    late: count(r.late),
    overdueOpen: count(r.overdue_open),
    onTimePct: pct(r.on_time, count(r.on_time) + count(r.late)),
    medianReady: hours(r.med_ready),
    medianHandover: hours(r.med_handover),
  })).sort((a, b) => b.orders - a.orders || a.store.localeCompare(b.store));

  const series = fillSeries(periods, ctx.range, ctx.group, ['onTime', 'late']);
  const late = lateRows.map((r) => ({
    orderNumber: r.order_number,
    store: r.store || NO_STORE,
    customer: r.customer || null,
    placed: iso(r.created_at),
    due: iso(r.due_at),
    handedOver: iso(r.done_at),
    hoursLate: hours(r.hours_late),
    status: r.status,
  }));

  const pieCounts = {
    on_time: tot.onTime, late: tot.late, overdue_open: tot.overdueOpen, open: tot.open, no_due: tot.noDue, cancelled: tot.cancelled,
  };
  const firstDay = history && history.first_day;

  return {
    kpis: [
      kpi('onTimePct', 'On time', onTimePct, 'percent', {
        hint: `${tot.onTime} of ${tot.onTime + tot.late} handed-over orders with a due date`,
        ...(onTimeTone ? { tone: onTimeTone } : {}),
      }),
      kpi('onTime', 'Handed over on time', tot.onTime, 'count'),
      kpi('late', 'Handed over late', tot.late, 'count', tot.late > 0 ? { tone: 'warn' } : {}),
      kpi('overdueOpen', 'Overdue (open)', tot.overdueOpen, 'count', {
        hint: 'Past the due time and not handed over',
        ...(tot.overdueOpen > 0 ? { tone: 'bad' } : {}),
      }),
      kpi('medianReady', 'Median time to ready', tot.medReady, 'hours', { hint: `${tot.nReady} of ${tot.orders} orders have a ready time` }),
      kpi('medianHandover', 'Median time to handover', tot.medHandover, 'hours', { hint: `${tot.nHandover} of ${tot.orders} orders handed over` }),
    ],
    charts: [
      {
        key: 'punctuality',
        title: 'Due date status',
        kind: 'pie',
        format: 'count',
        series: [{ key: 'value', label: 'Orders' }],
        data: PUNCTUALITY.map(([k, label]) => ({ label, value: pieCounts[k] })).filter((d) => d.value > 0),
      },
      {
        key: 'byPeriod',
        title: 'On time and late by order date',
        kind: 'stacked',
        format: 'count',
        series: [{ key: 'onTime', label: 'On time' }, { key: 'late', label: 'Late' }],
        data: series,
      },
    ],
    tables: [
      table('byStore', 'By store', [
        col('store', 'Store', 'text'),
        col('orders', 'Orders', 'count'),
        col('onTime', 'On time', 'count'),
        col('late', 'Late', 'count'),
        col('overdueOpen', 'Overdue (open)', 'count'),
        col('onTimePct', 'On time %', 'percent'),
        col('medianReady', 'Median time to ready', 'hours'),
        col('medianHandover', 'Median time to handover', 'hours'),
      ], storeRows, {
        totals: storeRows.length ? {
          store: 'Total',
          orders: tot.orders,
          onTime: tot.onTime,
          late: tot.late,
          overdueOpen: tot.overdueOpen,
          onTimePct,
          medianReady: tot.medReady,
          medianHandover: tot.medHandover,
        } : null,
        empty: 'No orders in this period',
      }),
      table('late', 'Late and overdue orders', [
        col('orderNumber', 'Order', 'text'),
        col('store', 'Store', 'text'),
        col('customer', 'Customer', 'text'),
        col('placed', 'Placed', 'datetime'),
        col('due', 'Due', 'datetime'),
        col('handedOver', 'Handed over', 'datetime'),
        col('hoursLate', 'Late by', 'hours'),
        col('status', 'Status', 'status'),
      ], late, { capped: capRows(late), empty: 'No late or overdue orders' }),
    ],
    notes: [
      firstDay
        ? `Time to ready counts only orders with a recorded ready step (history starts ${prettyDay(firstDay)}); `
          + 'time to handover counts every handed-over order, including older ones.'
        : 'No order step history is recorded yet, so time to ready is empty; time to handover counts every handed-over order.',
      'On time = handed over by the due date and time (no due time = by 11:59 PM).',
      'Time to ready counts from pickup for app orders when the pickup was recorded, else from when the order was placed.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 8. Cancellations
// ---------------------------------------------------------------------------------------------------------------
const CUSTOMER_CANCEL = 'Cancelled by customer (app)';
const CUSTOMER_BY = 'Customer (app)';
const STORE_NOT_RECORDED = 'Cancelled at the store (not recorded)';
const STAFF_NOT_RECORDED = 'Staff (not recorded)';
const NOT_RECORDED = 'Not recorded (before order history)';

/**
 * Who cancelled an order and why. The latest cancel event's actor decides: a customer (the app's cancel records one
 * from now on) or staff. With no event (older data): a counter order can only be cancelled at the store; an app
 * order refunded by the app's cancel, or cancelled after the order history started (staff cancels have been recorded
 * since then), was the customer's; an older app order with no refund can't be told apart.
 */
const cancelledBy = (r) => {
  if (r.has_event) {
    const reason = (r.reason || '').trim();
    if (r.actor_role === 'customer') return { who: 'customer', reason: reason || CUSTOMER_CANCEL, by: CUSTOMER_BY };
    const role = ROLE_LABELS[r.actor_role];
    let by = 'Staff';
    if (r.actor_name) by = role ? `${r.actor_name} (${role})` : r.actor_name;
    return { who: 'staff', reason: reason || 'No reason given', by };
  }
  if (r.order_type === 'offline') return { who: 'staff', reason: STORE_NOT_RECORDED, by: STAFF_NOT_RECORDED, unrecorded: true };
  if (r.app_refund || r.after_history) return { who: 'customer', reason: CUSTOMER_CANCEL, by: CUSTOMER_BY };
  return { who: 'unknown', reason: NOT_RECORDED, by: NOT_RECORDED };
};

const runCancellations = async (ctx) => {
  // Cancel time: the cancel event, else the app cancel's wallet refund, else the order's last change (CANCEL_AT)
  const w = where(ctx, { alias: 'b', time: 'b.cancelled_at', store: true, type: true });
  const [rows, [history]] = await Promise.all([select(`
    SELECT b.id, b.order_number, b.order_type::text AS order_type, b.total, b.amount_paid,
           b.payment_status::text AS payment_status,
           ${CHANNEL_SQL('b')} AS channel,
           l.name AS store,
           COALESCE(NULLIF(TRIM(b.customer_name), ''), cu.name) AS customer,
           (ce.booking_id IS NOT NULL) AS has_event, ce.from_status, ce.reason,
           a.name AS actor_name, a.role::text AS actor_role,
           b.cancelled_at,
           EXISTS (SELECT 1 FROM wallet_transactions ct
                   WHERE ct.reference_id = b.id AND ct.type = 'credit' AND ct.reference_type = 'refund'
                     AND ct.description LIKE 'Refund for cancelled order%') AS app_refund,
           COALESCE(b.cancelled_at >= (SELECT MIN(h.created_at) FROM booking_events h), false) AS after_history,
           COALESCE(wr.amount, 0) AS wallet_refund,
           COALESCE(gr.amount, 0) AS gateway_refund
    FROM (SELECT bk.*, ${CANCEL_AT('bk')} AS cancelled_at FROM bookings bk WHERE bk.status = 'cancelled') b
    LEFT JOIN LATERAL (
      SELECT e.booking_id, e.created_at AS at, e.from_status, e.reason, e.actor_id
      FROM booking_events e
      WHERE e.booking_id = b.id AND e.type = 'status' AND e.to_status = 'cancelled'
      ORDER BY e.created_at DESC
      LIMIT 1
    ) ce ON true
    LEFT JOIN users a ON a.id = ce.actor_id
    LEFT JOIN users cu ON cu.id = b.user_id
    LEFT JOIN locations l ON l.id = b.location_id
    LEFT JOIN (
      SELECT wt.reference_id, SUM(wt.amount) AS amount
      FROM wallet_transactions wt
      WHERE wt.type = 'credit' AND wt.reference_type = 'refund'
      GROUP BY wt.reference_id
    ) wr ON wr.reference_id = b.id
    LEFT JOIN (
      SELECT p.booking_id, SUM(p.amount) AS amount
      FROM payments p
      WHERE p.kind = 'refund' AND p.status = 'captured' AND p.method <> 'wallet'
      GROUP BY p.booking_id
    ) gr ON gr.booking_id = b.id
    WHERE TRUE${w.sql}
    ORDER BY b.cancelled_at DESC, b.order_number`, w.params),
  select(`SELECT to_char(MIN(created_at) AT TIME ZONE '${IST}', 'YYYY-MM-DD') AS first_day FROM booking_events`)]);

  let value = 0; let byCustomer = 0; let byStaff = 0; let notRecorded = 0; let storeNotRecorded = 0;
  let refunded = 0; let kept = 0;
  const reasons = new Map(); // lower-case reason -> { reason, orders, value }
  const list = rows.map((r) => {
    const total = money(r.total);
    const paid = money(r.amount_paid);
    const walletRefund = money(r.wallet_refund);
    const gatewayRefund = money(r.gateway_refund);
    const hasEvent = Boolean(r.has_event);
    const { who, reason, by, unrecorded } = cancelledBy(r);
    value += total;
    if (who === 'customer') byCustomer += 1;
    else if (who === 'staff') byStaff += 1;
    else notRecorded += 1;
    if (unrecorded) storeNotRecorded += 1;
    refunded += walletRefund;

    // Same rule as "kept" in the Refunds report: money still held = amount paid on an order not marked refunded
    const refundedTo = walletRefund > 0 || gatewayRefund <= 0 ? 'Refunded to wallet' : 'Refunded to card/UPI';
    let refund = '—';
    if (r.payment_status === 'refunded') refund = refundedTo;
    else if (paid > 0) {
      refund = 'Not refunded';
      kept += paid;
    } else if (walletRefund > 0 || gatewayRefund > 0) refund = refundedTo;

    const rk = reason.toLowerCase();
    const g = reasons.get(rk) || { reason, orders: 0, value: 0 };
    g.orders += 1;
    g.value += total;
    reasons.set(rk, g);

    return {
      orderNumber: r.order_number,
      cancelledAt: iso(r.cancelled_at),
      store: r.store || NO_STORE,
      customer: r.customer || null,
      channel: r.channel,
      fromStatus: hasEvent ? (r.from_status || null) : null,
      reason,
      by,
      total,
      paid,
      refund,
    };
  });

  const reasonRows = [...reasons.values()]
    .map((g) => ({ reason: g.reason, orders: g.orders, value: money(g.value) }))
    .sort((a, b) => b.orders - a.orders || b.value - a.value || a.reason.localeCompare(b.reason));
  const firstDay = history && history.first_day;

  return {
    kpis: [
      kpi('cancelled', 'Cancelled orders', list.length, 'count'),
      kpi('value', 'Order value', money(value), 'money'),
      kpi('byCustomer', 'Cancelled by customers', byCustomer, 'count'),
      kpi('byStaff', 'Cancelled by staff', byStaff, 'count'),
      ...(notRecorded > 0
        ? [kpi('notRecorded', 'Not recorded', notRecorded, 'count', { hint: 'Who cancelled is unknown (before order history)' })]
        : []),
      kpi('refunded', 'Refunded to wallet', money(refunded), 'money'),
      kpi('kept', 'Money kept', money(kept), 'money', { hint: 'Paid on cancelled orders and not refunded' }),
    ],
    charts: [
      {
        key: 'byReason',
        title: 'Top reasons',
        kind: 'bar',
        format: 'count',
        series: [{ key: 'orders', label: 'Orders' }],
        data: reasonRows.slice(0, 8).map((r) => ({ label: short(r.reason), orders: r.orders })),
      },
    ],
    tables: [
      table('byReason', 'By reason', [
        col('reason', 'Reason', 'text'),
        col('orders', 'Orders', 'count'),
        col('value', 'Order value', 'money'),
      ], reasonRows, {
        totals: reasonRows.length ? { reason: 'Total', orders: list.length, value: money(value) } : null,
        empty: 'No cancellations in this period',
      }),
      table('list', 'Cancelled orders', [
        col('orderNumber', 'Order', 'text'),
        col('cancelledAt', 'Cancelled', 'datetime'),
        col('store', 'Store', 'text'),
        col('customer', 'Customer', 'text'),
        col('channel', 'Channel', 'text'),
        col('fromStatus', 'Was', 'status'),
        col('reason', 'Reason', 'text'),
        col('by', 'Cancelled by', 'text'),
        col('total', 'Order total', 'money'),
        col('paid', 'Paid', 'money'),
        col('refund', 'Refund', 'text'),
      ], list, { capped: capRows(list), empty: 'No cancellations in this period' }),
    ],
    notes: [
      'Counted on the day the order was cancelled. The customer app does not ask for a reason yet, so app cancels show a standard reason.',
      'Cancelled app orders paid online or from the wallet are refunded to the customer wallet; POS cancellations are not refunded automatically.',
      ...(storeNotRecorded > 0
        ? ['Counter orders cancelled with no record of who did it count as cancelled by staff: only the store can cancel them.']
        : []),
      ...(notRecorded > 0
        ? [`Not recorded = an app order cancelled before the order history started${firstDay ? ` (${prettyDay(firstDay)})` : ''} `
          + 'and not refunded by the app, so who cancelled it is unknown.']
        : []),
    ],
  };
};

module.exports = [
  {
    key: 'orders',
    title: 'Orders',
    group: 'orders',
    description: 'Orders placed in the period by status, store, channel and day or month, cancelled ones included.',
    usesType: true,
    usesGroup: true,
    openRange: false,
    platform: false,
    run: runOrders,
  },
  {
    key: 'turnaround',
    title: 'Turnaround & on-time',
    group: 'orders',
    description: 'How long orders take to be ready and handed over, and how many met their due date.',
    usesType: true,
    usesGroup: true,
    openRange: false,
    platform: false,
    run: runTurnaround,
  },
  {
    key: 'cancellations',
    title: 'Cancellations',
    group: 'orders',
    description: 'Orders cancelled in the period: why, by whom, and what happened to the money paid.',
    usesType: true,
    usesGroup: false,
    openRange: false,
    platform: false,
    run: runCancellations,
  },
];
