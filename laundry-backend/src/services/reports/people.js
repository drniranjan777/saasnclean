/**
 * Reports: staff and stores (group `people`) — delivery partners, staff activity and the store comparison.
 *
 * Store scope always comes from the ORDER (bookings.location_id): an action, a delivery or a payment counts in the
 * store of its order, because the owner has no store and partners can work for any store. People lists also add
 * the active staff / partners of the store in scope (users.location_id), so someone with nothing to show still
 * appears with zeros.
 */
const { UTC_OFFSET } = require('../../config/store-time');
const {
  select, num, money, count, pct, hours, where, NOT_ABANDONED, DUE_AT, CUSTOMER_KEY, capRows,
} = require('./sql');
const { IST, bucketSql } = require('./range');
const { ORDER_STATUS_CORRECTIONS } = require('../../utils/constants');

const ROLE_LABELS = {
  admin: 'Owner',
  manager: 'Branch Manager',
  counter_staff: 'Counter Staff',
  workshop_staff: 'Workshop Staff',
  driver: 'Delivery partner',
};
const STAFF_ROLES = "('admin','manager','counter_staff','workshop_staff')";
const BRANCH_ROLES = "('manager','counter_staff','workshop_staff')";
const FINAL_STATUSES = "('delivered','collected','cancelled')";
// The statuses a correction can take an order out of: the owner's (delivered, collected, ready, sent out), and
// started cleaning, undone right after a wrong tap
const CORRECTABLE = `(${[...Object.keys(ORDER_STATUS_CORRECTIONS), 'in_process'].map((s) => `'${s}'`).join(',')})`;
const CHART_ROWS = 20; // people charts show the busiest 20

const col = (key, label, format = 'text') => ({ key, label, format });
const kpi = (key, label, value, format, extra = {}) => ({ key, label, value, format, ...extra });
const table = (key, title, columns, rows, { totals = null, note, empty } = {}) => {
  const capped = capRows(rows);
  return {
    key, title, columns, rows: capped.rows, totals, truncated: capped.truncated, totalRows: capped.totalRows,
    ...(note ? { note } : {}), ...(empty ? { empty } : {}),
  };
};
const iso = (v) => (v ? new Date(v).toISOString() : null);

/** '8 Dec 2026': the first day with order history (status events), or null when there is none */
const historyStart = async () => {
  const [row] = await select(`SELECT ${bucketSql('MIN(e.created_at)', 'day')} AS day FROM booking_events e`);
  return row && row.day
    ? new Date(`${row.day}T12:00:00${UTC_OFFSET}`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST })
    : null;
};
const sum = (rows, key) => rows.reduce((t, r) => t + num(r[key]), 0);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * True when the status event `e` was later undone by the owner's correction (correct-status writes a 'correction'
 * event from that status back one step and leaves the mistaken event in place): a correction out of e.to_status
 * after e, with no other move into that status in between (an order can reach 'ready' or 'out for delivery' twice
 * in the normal flow, e.g. after a failed delivery, and a correction undoes only the latest). Whenever the
 * correction happened: a delivery corrected after the period still didn't happen.
 */
const UNDONE = (e = 'e') => `EXISTS (SELECT 1 FROM booking_events c WHERE c.booking_id = ${e}.booking_id `
  + `AND c.type = 'correction' AND c.from_status = ${e}.to_status AND c.created_at > ${e}.created_at `
  + `AND NOT EXISTS (SELECT 1 FROM booking_events s WHERE s.booking_id = ${e}.booking_id AND s.type = 'status' `
  + `AND s.to_status = ${e}.to_status AND s.created_at > ${e}.created_at AND s.created_at < c.created_at))`;

// ---------------------------------------------------------------------------------------------------------------
// 12. Delivery partners
// ---------------------------------------------------------------------------------------------------------------
const partners = async (ctx) => {
  const ev = where(ctx, { alias: 'b', time: 'e.created_at' });
  const pay = where(ctx, { alias: 'b', time: 'p.created_at' });
  const open = where(ctx, { alias: 'b' });
  const params = { ...ev.params, ...pay.params, ...open.params };
  const homeStore = ctx.locationId ? 'u.location_id = :locationId' : 'TRUE';

  const [people, failures] = await Promise.all([
    select(`
      WITH ev AS (
        SELECT e.type, e.to_status, e.actor_id, e.partner_id,
          CASE WHEN e.type = 'status' AND e.to_status = 'delivered' THEN ${UNDONE('e')} ELSE FALSE END AS undone
        FROM booking_events e JOIN bookings b ON b.id = e.booking_id
        WHERE e.type IN ('status','pickup_failed','delivery_failed')${ev.sql}),
      act AS (
        SELECT partner_id AS uid, 'delivery' AS k FROM ev
          WHERE type = 'status' AND to_status = 'delivered' AND partner_id IS NOT NULL AND NOT undone
        UNION ALL
        SELECT actor_id, 'pickup' FROM ev WHERE type = 'status' AND to_status = 'picked_up' AND actor_id IS NOT NULL
        UNION ALL
        SELECT actor_id, type FROM ev WHERE type IN ('pickup_failed','delivery_failed') AND actor_id IS NOT NULL),
      evc AS (
        SELECT uid,
          COUNT(*) FILTER (WHERE k = 'delivery') AS deliveries,
          COUNT(*) FILTER (WHERE k = 'pickup') AS pickups,
          COUNT(*) FILTER (WHERE k = 'pickup_failed') AS failed_pickups,
          COUNT(*) FILTER (WHERE k = 'delivery_failed') AS failed_deliveries
        FROM act GROUP BY uid),
      cash AS (
        SELECT p.collected_by AS uid,
          SUM(p.amount) FILTER (WHERE p.method::text = 'cash') AS cash,
          SUM(p.amount) FILTER (WHERE p.method::text IS DISTINCT FROM 'cash') AS upi -- the partner app takes cash or UPI
        FROM payments p JOIN bookings b ON b.id = p.booking_id
        WHERE p.status = 'captured' AND p.kind = 'payment' AND p.source = 'driver' AND p.collected_by IS NOT NULL${pay.sql}
        GROUP BY 1),
      openq AS (
        SELECT b.driver_id AS uid, COUNT(*) AS open_now
        FROM bookings b
        WHERE b.driver_id IS NOT NULL AND b.status::text NOT IN ${FINAL_STATUSES} AND ${NOT_ABANDONED('b')}${open.sql}
        GROUP BY 1)
      SELECT u.id, u.name, u.is_active, l.name AS store,
        COALESCE(evc.deliveries, 0) AS deliveries,
        COALESCE(evc.pickups, 0) AS pickups,
        COALESCE(evc.failed_pickups, 0) AS failed_pickups,
        COALESCE(evc.failed_deliveries, 0) AS failed_deliveries,
        COALESCE(cash.cash, 0) AS cash,
        COALESCE(cash.upi, 0) AS upi,
        COALESCE(openq.open_now, 0) AS open_now
      FROM users u
        LEFT JOIN locations l ON l.id = u.location_id
        LEFT JOIN evc ON evc.uid = u.id
        LEFT JOIN cash ON cash.uid = u.id
        LEFT JOIN openq ON openq.uid = u.id
      WHERE u.role::text = 'driver'
        -- a partner still holding open orders here is listed even when deactivated or moved to another store
        AND ((u.is_active AND ${homeStore}) OR evc.uid IS NOT NULL OR cash.uid IS NOT NULL OR openq.uid IS NOT NULL)
      ORDER BY COALESCE(evc.deliveries, 0) + COALESCE(evc.pickups, 0) DESC, u.name`, params),
    select(`
      SELECT e.created_at AS at, u.name AS partner, b.order_number, e.type, e.reason
      FROM booking_events e
        JOIN bookings b ON b.id = e.booking_id
        LEFT JOIN users u ON u.id = e.actor_id
      WHERE e.type IN ('pickup_failed','delivery_failed')${ev.sql}
      ORDER BY e.created_at DESC`, ev.params),
  ]);

  const rows = people.map((r) => ({
    partner: r.name || 'Unnamed partner',
    store: r.store || 'No store',
    active: r.is_active ? 'Yes' : 'No',
    deliveries: count(r.deliveries),
    pickups: count(r.pickups),
    failedPickups: count(r.failed_pickups),
    failedDeliveries: count(r.failed_deliveries),
    cashCollected: money(r.cash),
    upiAtDoor: money(r.upi),
    openNow: count(r.open_now),
  }));
  const totals = {
    partner: 'Total',
    store: null,
    active: null,
    deliveries: sum(rows, 'deliveries'),
    pickups: sum(rows, 'pickups'),
    failedPickups: sum(rows, 'failedPickups'),
    failedDeliveries: sum(rows, 'failedDeliveries'),
    cashCollected: money(sum(rows, 'cashCollected')),
    upiAtDoor: money(sum(rows, 'upiAtDoor')),
    openNow: sum(rows, 'openNow'),
  };
  const failureRows = failures.map((r) => ({
    at: iso(r.at),
    partner: r.partner || 'Unknown',
    orderNumber: r.order_number,
    type: r.type === 'pickup_failed' ? 'Pickup failed' : 'Delivery failed',
    reason: r.reason || null,
  }));
  const failed = failureRows.length;

  return {
    kpis: [
      kpi('partners', 'Partners', rows.length, 'count', { hint: `${rows.filter((r) => r.active === 'Yes').length} active` }),
      kpi('deliveries', 'Deliveries', totals.deliveries, 'count'),
      kpi('pickups', 'Pickups (partner app)', totals.pickups, 'count'),
      kpi('failed', 'Failed attempts', failed, 'count', failed > 0 ? { tone: 'warn' } : {}),
      kpi('cashCollected', 'Cash collected', totals.cashCollected, 'money', { hint: 'recorded by partners on delivery' }),
    ],
    charts: [{
      key: 'byPartner',
      title: 'Deliveries and pickups by partner',
      kind: 'stacked',
      format: 'count',
      series: [{ key: 'deliveries', label: 'Deliveries' }, { key: 'pickups', label: 'Pickups' }],
      data: rows.slice(0, CHART_ROWS).map((r) => ({ label: r.partner, deliveries: r.deliveries, pickups: r.pickups })),
    }],
    tables: [
      table('partners', 'Partners', [
        col('partner', 'Partner'),
        col('store', 'Store'),
        col('active', 'Active'),
        col('deliveries', 'Deliveries', 'count'),
        col('pickups', 'Pickups', 'count'),
        col('failedPickups', 'Failed pickups', 'count'),
        col('failedDeliveries', 'Failed deliveries', 'count'),
        col('cashCollected', 'Cash collected', 'money'),
        col('upiAtDoor', 'UPI at the door', 'money'),
        col('openNow', 'Open orders now', 'count'),
      ], rows, { totals, empty: 'No delivery partners for this store.' }),
      table('failures', 'Failed pickups and deliveries', [
        col('at', 'When', 'datetime'),
        col('partner', 'Partner'),
        col('orderNumber', 'Order'),
        col('type', 'What failed'),
        col('reason', 'Reason'),
      ], failureRows, { empty: 'No failed pickups or deliveries in this period.' }),
    ],
    notes: [
      'Deliveries, pickups and failed attempts count in the store of the order, on the day they happened. A delivery the owner later corrected as a mistake doesn\'t count.',
      'Pickups count only when the partner marked them in the partner app; pickups marked by staff don\'t record a partner.',
      'Cash collected is the amount due that partners recorded as paid in cash at the door; UPI at the door is what they recorded as paid by UPI, so there is no cash to hand in for it.',
      'Open orders are as of now. A partner still holding open orders is listed even when no longer active or based at another store.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 13. Staff activity
// ---------------------------------------------------------------------------------------------------------------
const staff = async (ctx) => {
  const ev = where(ctx, { alias: 'b', time: 'e.created_at' });
  const gev = where(ctx, { alias: 'b', time: 'g.created_at' });
  const pos = where(ctx, { alias: 'b', time: 'b.created_at' });
  const pay = where(ctx, { alias: 'b', time: 'p.created_at' });
  const params = { ...ev.params, ...gev.params, ...pos.params, ...pay.params };
  // People always listed: every active store user (all stores), or the store's own active branch staff
  const listed = ctx.locationId ? `u.role::text IN ${BRANCH_ROLES} AND u.location_id = :locationId` : 'TRUE';

  const [people, since] = await Promise.all([select(`
    WITH bev AS (
      SELECT e.actor_id AS uid,
        COUNT(*) AS actions,
        COUNT(*) FILTER (WHERE e.type = 'status' AND e.to_status = 'in_process' AND NOT e.undone) AS started,
        COUNT(*) FILTER (WHERE e.type = 'status' AND e.from_status = 'in_process' AND e.to_status = 'ready' AND NOT e.undone) AS marked_ready,
        COUNT(*) FILTER (WHERE e.type = 'status' AND e.to_status IN ('out_for_delivery','ready_for_pickup') AND NOT e.undone) AS sent_out,
        COUNT(*) FILTER (WHERE e.type = 'status' AND e.to_status IN ('delivered','collected') AND NOT e.undone) AS handovers,
        COUNT(*) FILTER (WHERE e.type = 'status' AND e.to_status = 'cancelled') AS cancels,
        COUNT(*) FILTER (WHERE e.type = 'driver_assigned') AS partners_assigned,
        COUNT(*) FILTER (WHERE e.type = 'rescheduled') AS dates_changed,
        COUNT(*) FILTER (WHERE e.type = 'received') AS received
      FROM (
        -- undone: a move the owner later corrected as a mistake (still an action, but not ready / sent out / handed over)
        SELECT e.*, CASE WHEN e.type = 'status' AND e.to_status IN ${CORRECTABLE} THEN ${UNDONE('e')} ELSE FALSE END AS undone
        FROM booking_events e JOIN bookings b ON b.id = e.booking_id
        WHERE e.actor_id IS NOT NULL${ev.sql}) e
      GROUP BY 1),
    gev AS (
      SELECT g.actor_id AS uid,
        COUNT(*) AS actions,
        COUNT(*) FILTER (WHERE g.type IN ('created','expanded','cloned','duplicated')) AS garments_added,
        COUNT(*) FILTER (WHERE g.type = 'status') AS garment_moves
      FROM garment_events g JOIN bookings b ON b.id = g.booking_id
      WHERE g.actor_id IS NOT NULL${gev.sql}
      GROUP BY 1),
    posq AS (
      SELECT i.issued_by AS uid, COUNT(DISTINCT b.id) AS pos_orders
      FROM invoices i JOIN bookings b ON b.id = i.booking_id
      WHERE i.revision = 1 AND b.order_source = 'pos' AND i.issued_by IS NOT NULL${pos.sql}
      GROUP BY 1),
    payq AS (
      SELECT p.collected_by AS uid, COUNT(*) AS payments_taken, SUM(p.amount) AS amount_taken
      FROM payments p JOIN bookings b ON b.id = p.booking_id
      WHERE p.status = 'captured' AND p.kind = 'payment' AND p.source IN ('pos','counter')
        AND p.collected_by IS NOT NULL${pay.sql}
      GROUP BY 1)
    SELECT u.id, u.name, u.role::text AS role, u.location_id, l.name AS store, u.last_login_at,
      COALESCE(bev.actions, 0) + COALESCE(gev.actions, 0) AS actions,
      COALESCE(posq.pos_orders, 0) AS pos_orders,
      COALESCE(bev.started, 0) AS started,
      COALESCE(bev.marked_ready, 0) AS marked_ready,
      COALESCE(bev.sent_out, 0) AS sent_out,
      COALESCE(bev.handovers, 0) AS handovers,
      COALESCE(bev.cancels, 0) AS cancels,
      COALESCE(bev.partners_assigned, 0) AS partners_assigned,
      COALESCE(bev.dates_changed, 0) AS dates_changed,
      COALESCE(bev.received, 0) AS received,
      COALESCE(gev.garments_added, 0) AS garments_added,
      COALESCE(gev.garment_moves, 0) AS garment_moves,
      COALESCE(payq.payments_taken, 0) AS payments_taken,
      COALESCE(payq.amount_taken, 0) AS amount_taken
    FROM users u
      LEFT JOIN locations l ON l.id = u.location_id
      LEFT JOIN bev ON bev.uid = u.id
      LEFT JOIN gev ON gev.uid = u.id
      LEFT JOIN posq ON posq.uid = u.id
      LEFT JOIN payq ON payq.uid = u.id
    WHERE u.role::text IN ${STAFF_ROLES}
      AND (bev.uid IS NOT NULL OR gev.uid IS NOT NULL OR posq.uid IS NOT NULL OR payq.uid IS NOT NULL
           OR (u.is_active AND ${listed}))
    ORDER BY COALESCE(bev.actions, 0) + COALESCE(gev.actions, 0) DESC, COALESCE(posq.pos_orders, 0) DESC, u.name`, params),
  historyStart()]);

  // A branch manager sees the owner and other stores' staff only by name and what they did on this store's orders
  // (as in the order history): not their sign-in time or home store
  const outsider = (r) => ctx.branchView && (r.role === 'admin' || String(r.location_id || '') !== String(ctx.locationId || ''));
  const storeOf = (r) => {
    if (r.role === 'admin') return ctx.branchView ? '—' : 'All stores';
    if (outsider(r)) return 'Other store';
    return r.store || 'No store';
  };
  const rows = people.map((r) => ({
    name: r.name || 'Unnamed',
    role: ROLE_LABELS[r.role] || r.role,
    store: storeOf(r),
    posOrders: count(r.pos_orders),
    started: count(r.started),
    markedReady: count(r.marked_ready),
    sentOut: count(r.sent_out),
    handovers: count(r.handovers),
    cancels: count(r.cancels),
    partnersAssigned: count(r.partners_assigned),
    datesChanged: count(r.dates_changed),
    received: count(r.received),
    garmentsAdded: count(r.garments_added),
    garmentMoves: count(r.garment_moves),
    paymentsTaken: count(r.payments_taken),
    amountTaken: money(r.amount_taken),
    lastLogin: outsider(r) ? null : iso(r.last_login_at),
  }));
  const actions = people.map((r) => count(r.actions));
  const COUNTS = ['posOrders', 'started', 'markedReady', 'sentOut', 'handovers', 'cancels', 'partnersAssigned',
    'datesChanged', 'received', 'garmentsAdded', 'garmentMoves', 'paymentsTaken'];
  const totals = { name: 'Total', role: null, store: null };
  for (const k of COUNTS) totals[k] = sum(rows, k);
  totals.amountTaken = money(sum(rows, 'amountTaken'));
  totals.lastLogin = null;

  const active = rows.filter((r, i) => actions[i] > 0 || r.posOrders > 0 || r.paymentsTaken > 0).length;
  const totalActions = actions.reduce((t, n) => t + n, 0);

  return {
    kpis: [
      kpi('staff', 'Staff with activity', active, 'count', { hint: `${active} of ${plural(rows.length, 'person', 'people')} listed` }),
      kpi('actions', 'Actions', totalActions, 'count', { hint: 'order and garment steps recorded' }),
      kpi('posOrders', 'POS orders', totals.posOrders, 'count'),
      kpi('amountTaken', 'Payments taken', totals.amountTaken, 'money', { hint: `${plural(totals.paymentsTaken, 'payment')} at the counter or POS` }),
    ],
    charts: [{
      key: 'byStaff',
      title: 'Actions by person',
      kind: 'stacked',
      format: 'count',
      series: [
        { key: 'started', label: 'Started' },
        { key: 'markedReady', label: 'Marked ready' },
        { key: 'handovers', label: 'Handovers' },
        { key: 'other', label: 'Other' },
      ],
      data: rows.slice(0, CHART_ROWS).map((r, i) => ({
        label: r.name,
        started: r.started,
        markedReady: r.markedReady,
        handovers: r.handovers,
        other: Math.max(0, actions[i] - r.started - r.markedReady - r.handovers),
      })),
    }],
    tables: [
      table('staff', 'Staff', [
        col('name', 'Name'),
        col('role', 'Role'),
        col('store', 'Store'),
        col('posOrders', 'POS orders', 'count'),
        col('started', 'Started', 'count'),
        col('markedReady', 'Marked ready', 'count'),
        col('sentOut', 'Sent out', 'count'),
        col('handovers', 'Handovers', 'count'),
        col('cancels', 'Cancelled', 'count'),
        col('partnersAssigned', 'Partners assigned', 'count'),
        col('datesChanged', 'Dates changed', 'count'),
        col('received', 'Received at store', 'count'),
        col('garmentsAdded', 'Garments added', 'count'),
        col('garmentMoves', 'Garment moves', 'count'),
        col('paymentsTaken', 'Payments taken', 'count'),
        col('amountTaken', 'Amount taken', 'money'),
        col('lastLogin', 'Last sign-in', 'datetime'),
      ], rows, { totals, empty: 'No staff for this store.' }),
    ],
    notes: [
      `An action counts in the store of its order, on the day it happened.${since ? ` Order history starts on ${since}.` : ''}`,
      'POS orders are counted for the person who billed them, by the day the order was placed.',
      'Payments taken are counter and POS payments recorded by that person (the amount due, not the cash handed over).',
      'Marked ready, sent out and handovers leave out a move the owner later corrected as a mistake.',
      ctx.branchView
        ? 'Last sign-in is the latest one, whatever the period, and is shown only for your store\'s own staff.'
        : 'Last sign-in is the latest one, whatever the period.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 14. Store comparison
// ---------------------------------------------------------------------------------------------------------------
const stores = async (ctx) => {
  const base = where(ctx, { alias: 'b', time: 'b.created_at', type: true });
  const pay = where(ctx, { alias: 'b', time: 'p.created_at', type: true });
  const due = where(ctx, { alias: 'b', type: true });
  const params = { ...base.params, ...pay.params, ...due.params };
  const pick = ctx.locationId ? 'l.id = :locationId' : 'TRUE';
  // All stores: inactive stores only when they have something to show
  const shown = ctx.locationId ? 'TRUE' : '(l.is_active OR o.loc IS NOT NULL OR pay.loc IS NOT NULL OR due.loc IS NOT NULL)';

  const [storeRows, [allCustomers], since] = await Promise.all([
    select(`
      WITH base AS (
        SELECT b.id, b.location_id, b.order_type::text AS order_type, b.status::text AS status, b.total, b.created_at,
          COALESCE(b.delivered_at, b.collected_at) AS done_at,
          ${DUE_AT('b')} AS due_at,
          ${CUSTOMER_KEY('b', 'u')} AS ck
        FROM bookings b LEFT JOIN users u ON u.id = b.user_id
        WHERE ${NOT_ABANDONED('b')}${base.sql}),
      ev AS (
        SELECT e.booking_id,
          MIN(e.created_at) FILTER (WHERE e.to_status = 'picked_up') AS picked_up_at,
          -- the last move to ready: only the owner's correction of a mistaken 'ready' can send an order back to
          -- in process, so an earlier in_process -> ready is one that was undone
          MAX(e.created_at) FILTER (WHERE e.from_status = 'in_process' AND e.to_status = 'ready') AS ready_at
        FROM booking_events e
        WHERE e.type = 'status' AND e.booking_id IN (SELECT id FROM base)
        GROUP BY 1),
      o AS (
        SELECT base.location_id AS loc,
          COUNT(*) AS orders,
          COUNT(*) FILTER (WHERE base.order_type = 'online') AS online,
          COUNT(*) FILTER (WHERE base.order_type = 'offline') AS offline,
          COUNT(*) FILTER (WHERE base.status IN ('delivered','collected')) AS completed,
          COUNT(*) FILTER (WHERE base.status = 'cancelled') AS cancelled,
          COALESCE(SUM(base.total) FILTER (WHERE base.status <> 'cancelled'), 0) AS net_sales,
          COUNT(*) FILTER (WHERE base.due_at IS NOT NULL AND base.done_at IS NOT NULL AND base.done_at <= base.due_at) AS on_time,
          COUNT(*) FILTER (WHERE base.due_at IS NOT NULL AND base.done_at IS NOT NULL AND base.done_at > base.due_at) AS late,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (ev.ready_at - CASE
            WHEN base.order_type = 'online' THEN COALESCE(ev.picked_up_at, base.created_at) ELSE base.created_at END)) / 3600
          ) AS median_ready,
          COUNT(DISTINCT base.ck) FILTER (WHERE base.status <> 'cancelled') AS customers
        FROM base LEFT JOIN ev ON ev.booking_id = base.id
        GROUP BY 1),
      pay AS (
        SELECT b.location_id AS loc, SUM(p.amount) AS collected
        FROM payments p JOIN bookings b ON b.id = p.booking_id
        WHERE p.status = 'captured' AND p.kind = 'payment'${pay.sql}
        GROUP BY 1),
      due AS (
        SELECT b.location_id AS loc, SUM(b.total - b.amount_paid) AS due_now
        FROM bookings b
        WHERE b.status::text <> 'cancelled' AND b.payment_status::text <> 'refunded' AND b.total > b.amount_paid
          AND ${NOT_ABANDONED('b')}${due.sql}
        GROUP BY 1),
      people AS (
        SELECT u.location_id AS loc,
          COUNT(*) FILTER (WHERE u.role::text IN ${BRANCH_ROLES}) AS staff,
          COUNT(*) FILTER (WHERE u.role::text = 'driver') AS partners
        FROM users u
        WHERE u.is_active AND u.location_id IS NOT NULL
        GROUP BY 1)
      SELECT l.id, l.name, l.is_active,
        COALESCE(o.orders, 0) AS orders, COALESCE(o.online, 0) AS online, COALESCE(o.offline, 0) AS offline,
        COALESCE(o.completed, 0) AS completed, COALESCE(o.cancelled, 0) AS cancelled,
        COALESCE(o.net_sales, 0) AS net_sales, COALESCE(pay.collected, 0) AS collected,
        COALESCE(due.due_now, 0) AS due_now,
        COALESCE(o.on_time, 0) AS on_time, COALESCE(o.late, 0) AS late, o.median_ready,
        COALESCE(o.customers, 0) AS customers,
        COALESCE(people.staff, 0) AS staff, COALESCE(people.partners, 0) AS partners
      FROM locations l
        LEFT JOIN o ON o.loc = l.id
        LEFT JOIN pay ON pay.loc = l.id
        LEFT JOIN due ON due.loc = l.id
        LEFT JOIN people ON people.loc = l.id
      WHERE ${pick} AND ${shown}
      ORDER BY l.sort_order, l.name`, params),
    select(`
      SELECT COUNT(DISTINCT ${CUSTOMER_KEY('b', 'u')}) AS customers
      FROM bookings b LEFT JOIN users u ON u.id = b.user_id
      WHERE b.status::text <> 'cancelled' AND b.location_id IS NOT NULL AND ${NOT_ABANDONED('b')}${base.sql}`, base.params),
    historyStart(),
  ]);

  const rows = storeRows.map((r) => ({
    store: r.name,
    active: r.is_active ? 'Yes' : 'No',
    orders: count(r.orders),
    online: count(r.online),
    offline: count(r.offline),
    completed: count(r.completed),
    cancelled: count(r.cancelled),
    netSales: money(r.net_sales),
    collected: money(r.collected),
    dueNow: money(r.due_now),
    onTimePct: pct(r.on_time, num(r.on_time) + num(r.late)),
    medianReady: hours(r.median_ready),
    customers: count(r.customers),
    staff: count(r.staff),
    partners: count(r.partners),
  }));
  const totals = {
    store: 'Total',
    active: null,
    orders: sum(rows, 'orders'),
    online: sum(rows, 'online'),
    offline: sum(rows, 'offline'),
    completed: sum(rows, 'completed'),
    cancelled: sum(rows, 'cancelled'),
    netSales: money(sum(rows, 'netSales')),
    collected: money(sum(rows, 'collected')),
    dueNow: money(sum(rows, 'dueNow')),
    onTimePct: null,
    medianReady: null,
    customers: count(allCustomers && allCustomers.customers), // a customer of two stores counts once
    staff: sum(rows, 'staff'),
    partners: sum(rows, 'partners'),
  };

  const notes = [
    'Orders, net sales, on time, time to ready and customers are for orders placed in the period (unpaid online checkouts left out); net sales leave out cancelled orders.',
    'Collected is money received in the period for each store\'s orders. Due now, staff and partners are as of today.',
    `On time = handed over by the due date and time. Time to ready is the median, for orders with a ready time${since ? ` (history starts on ${since})` : ''}.`,
    'The total for customers counts a customer of two stores once.',
  ];
  // A branch manager is always locked to their own store and has no store switcher
  if (ctx.branchView) notes.unshift('Shows your store only.');
  else if (ctx.locationId) notes.unshift('Pick All stores to compare.');

  return {
    kpis: [
      kpi('stores', 'Stores', rows.length, 'count'),
      kpi('orders', 'Orders', totals.orders, 'count'),
      kpi('netSales', 'Net sales', totals.netSales, 'money'),
      kpi('collected', 'Collected', totals.collected, 'money', { hint: 'payments received in the period' }),
    ],
    charts: [
      {
        key: 'netByStore',
        title: 'Net sales by store',
        kind: 'bar',
        format: 'money',
        series: [{ key: 'netSales', label: 'Net sales' }],
        data: rows.map((r) => ({ label: r.store, netSales: r.netSales })),
      },
      {
        key: 'ordersByStore',
        title: 'Orders by store',
        kind: 'stacked',
        format: 'count',
        series: [{ key: 'online', label: 'App & pickup' }, { key: 'offline', label: 'Counter (POS)' }],
        data: rows.map((r) => ({ label: r.store, online: r.online, offline: r.offline })),
      },
    ],
    tables: [
      table('stores', 'Stores', [
        col('store', 'Store'),
        col('active', 'Active'),
        col('orders', 'Orders', 'count'),
        col('online', 'App & pickup', 'count'),
        col('offline', 'Counter (POS)', 'count'),
        col('completed', 'Completed', 'count'),
        col('cancelled', 'Cancelled', 'count'),
        col('netSales', 'Net sales', 'money'),
        col('collected', 'Collected', 'money'),
        col('dueNow', 'Due now', 'money'),
        col('onTimePct', 'On time', 'percent'),
        col('medianReady', 'Median time to ready', 'hours'),
        col('customers', 'Customers', 'count'),
        col('staff', 'Staff', 'count'),
        col('partners', 'Partners', 'count'),
      ], rows, { totals, empty: 'No stores to show.' }),
    ],
    notes,
  };
};

module.exports = [
  {
    key: 'partners',
    title: 'Delivery partners',
    group: 'people',
    description: 'Deliveries, pickups, failed attempts and cash collected by each delivery partner.',
    usesType: false,
    usesGroup: false,
    openRange: false,
    platform: false,
    run: partners,
  },
  {
    key: 'staff',
    title: 'Staff activity',
    group: 'people',
    description: 'What each staff member did on orders in the period: billing, status moves, garments and payments.',
    usesType: false,
    usesGroup: false,
    openRange: false,
    platform: false,
    run: staff,
  },
  {
    key: 'stores',
    title: 'Store comparison',
    group: 'people',
    description: 'Orders, sales, collections, dues and on-time delivery side by side for each store.',
    usesType: true,
    usesGroup: false,
    openRange: false,
    platform: false,
    run: stores,
  },
];
