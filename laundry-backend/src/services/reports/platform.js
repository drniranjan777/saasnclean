/**
 * Reports: platform (group `platform`, Super Admin only) — wallet top-ups, OTP & SMS and
 * customer sign-ups. None of these tables has a store, so these reports always cover the whole platform.
 */
const { PAID_SMS, SMS_LABELS } = require('../integration.service');
const { select, num, money, count, pct, where, NOT_ABANDONED, capRows } = require('./sql');
const { bucketSql, fillSeries } = require('./range');

const col = (key, label, format = 'text') => ({ key, label, format });
const kpi = (key, label, value, format, extra = {}) => ({ key, label, value, format, ...extra });
const table = (key, title, columns, rows, { totals = null, note, empty } = {}) => {
  const capped = capRows(rows);
  return {
    key, title, columns, rows: capped.rows, totals, truncated: capped.truncated, totalRows: capped.totalRows,
    ...(note ? { note } : {}), ...(empty ? { empty } : {}),
  };
};
const sum = (rows, key) => rows.reduce((t, r) => t + num(r[key]), 0);
const PERIOD_COL = col('label', 'Period');

// ---------------------------------------------------------------------------------------------------------------
// 16. Wallet top-ups
// ---------------------------------------------------------------------------------------------------------------
const METHOD_LABELS = { card: 'Card', upi: 'UPI', wallet: 'Wallet', paypal: 'PayPal', cash: 'Cash' };
const IS = (type, ref) => `wt.type::text = '${type}' AND wt.reference_type::text = '${ref}'`;

const wallet = async (ctx) => {
  const w = where(ctx, { alias: 'wt', time: 'wt.created_at', store: false });

  const [periodRows, packageRows, methodRows, [balance]] = await Promise.all([
    select(`
      SELECT ${bucketSql('wt.created_at', ctx.group)} AS bucket,
        COALESCE(SUM(wt.amount) FILTER (WHERE ${IS('credit', 'recharge')}), 0) AS topups,
        COUNT(*) FILTER (WHERE ${IS('credit', 'recharge')}) AS topup_count,
        COALESCE(SUM(wt.amount) FILTER (WHERE ${IS('credit', 'package_bonus')}), 0) AS bonus,
        COALESCE(SUM(wt.amount) FILTER (WHERE ${IS('credit', 'admin_credit')}), 0)
          - COALESCE(SUM(wt.amount) FILTER (WHERE ${IS('debit', 'admin_credit')}), 0) AS promo_credit,
        COALESCE(SUM(wt.amount) FILTER (WHERE ${IS('credit', 'refund')}), 0) AS refunds,
        COALESCE(SUM(wt.amount) FILTER (WHERE ${IS('debit', 'order_payment')}), 0) AS spent_orders,
        COALESCE(SUM(wt.amount) FILTER (WHERE ${IS('debit', 'subscription')}), 0) AS spent_plans
      FROM wallet_transactions wt
      WHERE TRUE${w.sql}
      GROUP BY 1`, w.params),
    select(`
      SELECT wt.reference_id, wp.name,
        COUNT(*) FILTER (WHERE wt.reference_type::text = 'recharge') AS topups,
        COALESCE(SUM(wt.amount) FILTER (WHERE wt.reference_type::text = 'recharge'), 0) AS paid,
        COALESCE(SUM(wt.amount) FILTER (WHERE wt.reference_type::text = 'package_bonus'), 0) AS bonus
      FROM wallet_transactions wt LEFT JOIN wallet_packages wp ON wp.id = wt.reference_id
      WHERE wt.type::text = 'credit' AND wt.reference_type::text IN ('recharge','package_bonus')${w.sql}
      GROUP BY 1, 2
      ORDER BY 4 DESC, 3 DESC`, w.params),
    select(`
      SELECT wt.payment_method::text AS method, COUNT(*) AS topups, COALESCE(SUM(wt.amount), 0) AS amount
      FROM wallet_transactions wt
      WHERE ${IS('credit', 'recharge')}${w.sql}
      GROUP BY 1
      ORDER BY 3 DESC`, w.params),
    select('SELECT COALESCE(SUM(balance), 0) AS balance FROM wallets'),
  ]);

  const FIELDS = ['topups', 'topupCount', 'bonus', 'promoCredit', 'refunds', 'spentOrders', 'spentPlans'];
  const series = fillSeries(periodRows.map((r) => ({
    bucket: r.bucket,
    topups: r.topups,
    topupCount: r.topup_count,
    bonus: r.bonus,
    promoCredit: r.promo_credit,
    refunds: r.refunds,
    spentOrders: r.spent_orders,
    spentPlans: r.spent_plans,
  })), ctx.range, ctx.group, FIELDS).map((r) => ({
    bucket: r.bucket,
    label: r.label,
    topups: money(r.topups),
    topupCount: count(r.topupCount),
    bonus: money(r.bonus),
    promoCredit: money(r.promoCredit),
    refunds: money(r.refunds),
    spentOrders: money(r.spentOrders),
    spentPlans: money(r.spentPlans),
  }));
  const t = {};
  for (const f of FIELDS) t[f] = f === 'topupCount' ? sum(series, f) : money(sum(series, f));

  const packages = packageRows.map((r) => ({
    package: r.reference_id ? (r.name || 'Removed package') : 'Custom amount',
    topups: count(r.topups),
    paid: money(r.paid),
    bonus: money(r.bonus),
  }));
  const methods = methodRows.map((r) => ({
    method: r.method ? (METHOD_LABELS[r.method] || r.method) : 'Not recorded',
    topups: count(r.topups),
    amount: money(r.amount),
  }));

  return {
    kpis: [
      kpi('topups', 'Top-ups received', t.topups, 'money', { hint: 'money customers paid in' }),
      kpi('topupCount', 'Number of top-ups', t.topupCount, 'count'),
      kpi('bonus', 'Bonus credit given', t.bonus, 'money', { hint: 'free credit with packages' }),
      kpi('promoCredit', 'Promotional credit (net)', t.promoCredit, 'money', { hint: 'credit given by the owner, less reversals' }),
      kpi('refunds', 'Refunds to wallet', t.refunds, 'money'),
      kpi('spentOrders', 'Spent on orders', t.spentOrders, 'money'),
      kpi('spentPlans', 'Spent on plans', t.spentPlans, 'money'),
      kpi('balanceNow', 'Wallet balance now', money(balance && balance.balance), 'money', { hint: 'owed to customers' }),
    ],
    charts: [{
      key: 'byPeriod',
      title: 'Top-ups and wallet spending by period',
      kind: 'stacked',
      format: 'money',
      series: [{ key: 'topups', label: 'Top-ups' }, { key: 'spent', label: 'Spent' }],
      data: series.map((r) => ({
        bucket: r.bucket, label: r.label, topups: r.topups, spent: money(r.spentOrders + r.spentPlans),
      })),
    }],
    tables: [
      table('byPackage', 'By package', [
        col('package', 'Package'),
        col('topups', 'Top-ups', 'count'),
        col('paid', 'Paid', 'money'),
        col('bonus', 'Bonus credit', 'money'),
      ], packages, {
        totals: { package: 'Total', topups: sum(packages, 'topups'), paid: money(sum(packages, 'paid')), bonus: money(sum(packages, 'bonus')) },
        empty: 'No top-ups in this period.',
      }),
      table('byMethod', 'By payment method', [
        col('method', 'Method'),
        col('topups', 'Top-ups', 'count'),
        col('amount', 'Amount', 'money'),
      ], methods, {
        totals: { method: 'Total', topups: sum(methods, 'topups'), amount: money(sum(methods, 'amount')) },
        empty: 'No top-ups in this period.',
      }),
      table('byPeriod', 'By period', [
        PERIOD_COL,
        col('topups', 'Top-ups', 'money'),
        col('bonus', 'Bonus credit', 'money'),
        col('promoCredit', 'Promotional credit (net)', 'money'),
        col('refunds', 'Refunds to wallet', 'money'),
        col('spentOrders', 'Spent on orders', 'money'),
        col('spentPlans', 'Spent on plans', 'money'),
      ], series.map(({ topupCount, ...r }) => r), {
        totals: {
          label: 'Total', topups: t.topups, bonus: t.bonus, promoCredit: t.promoCredit, refunds: t.refunds,
          spentOrders: t.spentOrders, spentPlans: t.spentPlans,
        },
      }),
    ],
    notes: [
      'Top-ups are the money customers paid in; bonus and promotional credit are free credit, not cash.',
      'The payment method is what the app reported.',
      'The wallet balance is today\'s, whatever the period.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 17. OTP & SMS
// ---------------------------------------------------------------------------------------------------------------
const PROVIDERS = [
  [PAID_SMS, `${SMS_LABELS[PAID_SMS]} (paid SMS)`],
  ['twilio', 'Twilio Verify'],
  ['static', 'Static test OTP (no SMS)'],
  ['console', 'Test log (no SMS)'],
];
const PROVIDER_LABELS = Object.fromEntries(PROVIDERS);
const SENT = "a.action = 'otp_send' AND a.outcome = 'sent'";
const VERIFY = "a.action = 'otp_verify'";

const otp = async (ctx) => {
  const w = where(ctx, { alias: 'a', time: 'a.created_at', store: false });

  const [periodRows, providerRows] = await Promise.all([
    select(`
      SELECT ${bucketSql('a.created_at', ctx.group)} AS bucket,
        COUNT(*) FILTER (WHERE ${SENT}) AS sent,
        COUNT(*) FILTER (WHERE ${SENT} AND a.provider = '${PAID_SMS}') AS paid_sms,
        COUNT(*) FILTER (WHERE ${SENT} AND a.provider = 'twilio') AS twilio,
        COUNT(*) FILTER (WHERE ${SENT} AND a.provider = 'static') AS static_used,
        COUNT(*) FILTER (WHERE a.action = 'otp_send' AND a.outcome = 'failed') AS failed,
        COUNT(*) FILTER (WHERE ${VERIFY} AND a.outcome = 'verified') AS verified,
        COUNT(*) FILTER (WHERE ${VERIFY} AND a.outcome = 'invalid') AS wrong_codes,
        COUNT(*) FILTER (WHERE ${VERIFY} AND a.outcome = 'expired') AS expired,
        COUNT(*) FILTER (WHERE ${VERIFY} AND a.outcome = 'refused') AS refused
      FROM auth_audit_logs a
      WHERE TRUE${w.sql}
      GROUP BY 1`, w.params),
    select(`
      SELECT a.provider, COUNT(*) AS sent
      FROM auth_audit_logs a
      WHERE ${SENT}${w.sql}
      GROUP BY 1
      ORDER BY 2 DESC`, w.params),
  ]);

  const FIELDS = ['sent', 'paidSms', 'twilio', 'staticUsed', 'failed', 'verified', 'wrongCodes', 'expired', 'refused'];
  const series = fillSeries(periodRows.map((r) => ({
    bucket: r.bucket,
    sent: r.sent,
    paidSms: r.paid_sms,
    twilio: r.twilio,
    staticUsed: r.static_used,
    failed: r.failed,
    verified: r.verified,
    wrongCodes: r.wrong_codes,
    expired: r.expired,
    refused: r.refused,
  })), ctx.range, ctx.group, FIELDS);
  const t = {};
  for (const f of FIELDS) t[f] = sum(series, f);

  // Every known provider, then anything else the log holds
  const sentBy = new Map(providerRows.map((r) => [r.provider || '', count(r.sent)]));
  const providers = PROVIDERS.map(([key, label]) => ({ provider: label, sent: sentBy.get(key) || 0 }));
  for (const [key, n] of sentBy) {
    if (!PROVIDER_LABELS[key]) providers.push({ provider: key ? `Other (${key})` : 'Not recorded', sent: n });
  }
  for (const p of providers) p.share = pct(p.sent, t.sent);

  const outcomes = [
    { outcome: 'Verified', count: t.verified },
    { outcome: 'Wrong code', count: t.wrongCodes },
    // Only the static test code writes these two: a normal code that expires or is locked after too many wrong
    // tries leaves no log row (auth.service.js), and the paid-SMS limit refuses the send, not the check
    { outcome: 'Static test code no longer valid', count: t.expired },
    { outcome: 'Static test code refused (too many wrong codes today)', count: t.refused },
  ];

  return {
    kpis: [
      kpi('sent', 'OTPs sent', t.sent, 'count'),
      kpi('paidSms', `Paid SMS (${SMS_LABELS[PAID_SMS]})`, t.paidSms, 'count'),
      kpi('twilio', 'Twilio Verify', t.twilio, 'count'),
      kpi('staticUsed', 'Static test OTP', t.staticUsed, 'count', t.staticUsed > 0 ? { tone: 'warn' } : {}),
      kpi('failedSends', 'Failed to send', t.failed, 'count', t.failed > 0 ? { tone: 'bad' } : {}),
      kpi('verified', 'Sign-ins verified', t.verified, 'count'),
      kpi('wrongCodes', 'Wrong codes', t.wrongCodes, 'count'),
      kpi('successRate', 'Success rate', pct(t.verified, t.sent), 'percent', { hint: 'sign-ins verified per OTP sent' }),
    ],
    charts: [{
      key: 'byPeriod',
      title: 'OTPs by period',
      kind: 'stacked',
      format: 'count',
      series: [
        { key: 'paidSms', label: 'Paid SMS' },
        { key: 'twilio', label: 'Twilio Verify' },
        { key: 'other', label: 'Other (no SMS)' },
        { key: 'failed', label: 'Failed' },
      ],
      data: series.map((r) => ({
        bucket: r.bucket,
        label: r.label,
        paidSms: r.paidSms,
        twilio: r.twilio,
        other: Math.max(0, r.sent - r.paidSms - r.twilio),
        failed: r.failed,
      })),
    }],
    tables: [
      table('byProvider', 'OTPs sent by provider', [
        col('provider', 'Provider'),
        col('sent', 'Sent', 'count'),
        col('share', 'Share', 'percent'),
      ], providers, { totals: { provider: 'Total', sent: t.sent, share: t.sent > 0 ? 100 : null } }),
      table('byPeriod', 'By period', [
        PERIOD_COL,
        col('sent', 'Sent', 'count'),
        col('paidSms', 'Paid SMS', 'count'),
        col('failed', 'Failed to send', 'count'),
        col('verified', 'Verified', 'count'),
        col('wrongCodes', 'Wrong codes', 'count'),
      ], series.map((r) => ({
        bucket: r.bucket, label: r.label, sent: r.sent, paidSms: r.paidSms, failed: r.failed, verified: r.verified, wrongCodes: r.wrongCodes,
      })), {
        totals: { label: 'Total', sent: t.sent, paidSms: t.paidSms, failed: t.failed, verified: t.verified, wrongCodes: t.wrongCodes },
      }),
      table('verifyOutcomes', 'Code checks', [
        col('outcome', 'Outcome'),
        col('count', 'Count', 'count'),
      ], outcomes, { totals: { outcome: 'Total', count: sum(outcomes, 'count') } }),
    ],
    notes: [
      `Paid SMS are OTP texts sent through ${SMS_LABELS[PAID_SMS]}; the static test OTP and the test log send no SMS.`,
      'Not logged: normal code expiry, too many wrong tries, rate-limit and cooldown refusals, and test SMS from Integrations. Sends stopped by the paid-SMS limit show as Failed to send.',
      'Covers customer and delivery partner sign-ins.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------------------------
// 18. Customer sign-ups
// ---------------------------------------------------------------------------------------------------------------
const signups = async (ctx) => {
  const w = where(ctx, { alias: 'u', time: 'u.created_at', store: false });
  const cte = `
    WITH su AS (
      SELECT u.id, u.created_at, u.is_verified, u.is_profile_complete
      FROM users u
      WHERE u.role::text = 'customer'${w.sql}),
    fo AS (
      SELECT DISTINCT ON (b.user_id) b.user_id, b.location_id
      FROM bookings b
      WHERE b.user_id IN (SELECT id FROM su) AND ${NOT_ABANDONED('b')}
      ORDER BY b.user_id, b.created_at)`;

  const [periodRows, storeRows] = await Promise.all([
    select(`${cte}
      SELECT ${bucketSql('su.created_at', ctx.group)} AS bucket,
        COUNT(*) AS started,
        COUNT(*) FILTER (WHERE su.is_verified) AS verified,
        COUNT(*) FILTER (WHERE su.is_profile_complete) AS profile_complete,
        COUNT(*) FILTER (WHERE su.is_verified AND fo.user_id IS NOT NULL) AS placed_order
      FROM su LEFT JOIN fo ON fo.user_id = su.id
      GROUP BY 1`, w.params),
    select(`${cte}
      SELECT (fo.user_id IS NULL) AS no_order, l.name AS store, COUNT(*) AS customers
      FROM su
        LEFT JOIN fo ON fo.user_id = su.id
        LEFT JOIN locations l ON l.id = fo.location_id
      WHERE su.is_verified
      GROUP BY 1, 2
      ORDER BY 3 DESC, 2`, w.params),
  ]);

  const FIELDS = ['started', 'verified', 'profileComplete', 'placedOrder'];
  const series = fillSeries(periodRows.map((r) => ({
    bucket: r.bucket,
    started: r.started,
    verified: r.verified,
    profileComplete: r.profile_complete,
    placedOrder: r.placed_order,
  })), ctx.range, ctx.group, FIELDS);
  const t = {};
  for (const f of FIELDS) t[f] = sum(series, f);

  // Stores by customers, "No order yet" last
  const ordered = storeRows.filter((r) => !r.no_order).map((r) => ({ store: r.store || 'No store', customers: count(r.customers) }));
  const none = storeRows.filter((r) => r.no_order).reduce((n, r) => n + count(r.customers), 0);
  const firstStores = none > 0 ? [...ordered, { store: 'No order yet', customers: none }] : ordered;

  return {
    kpis: [
      kpi('started', 'Numbers that asked for an OTP', t.started, 'count'),
      kpi('verified', 'Verified sign-ups', t.verified, 'count', t.started > 0 ? { hint: `${pct(t.verified, t.started)}% of numbers` } : {}),
      kpi('profileComplete', 'Profile completed', t.profileComplete, 'count'),
      kpi('placedOrder', 'Placed an order', t.placedOrder, 'count'),
      kpi('conversion', 'Ordered after signing up', pct(t.placedOrder, t.verified), 'percent', { hint: 'of verified sign-ups' }),
    ],
    charts: [{
      key: 'byPeriod',
      title: 'Sign-ups by period',
      kind: 'stacked',
      format: 'count',
      series: [{ key: 'verified', label: 'Verified' }, { key: 'notVerified', label: 'Not verified' }],
      data: series.map((r) => ({
        bucket: r.bucket, label: r.label, verified: r.verified, notVerified: Math.max(0, r.started - r.verified),
      })),
    }],
    tables: [
      table('byPeriod', 'By period', [
        PERIOD_COL,
        col('started', 'Asked for an OTP', 'count'),
        col('verified', 'Verified', 'count'),
        col('profileComplete', 'Profile completed', 'count'),
        col('placedOrder', 'Placed an order', 'count'),
      ], series, {
        totals: { label: 'Total', started: t.started, verified: t.verified, profileComplete: t.profileComplete, placedOrder: t.placedOrder },
      }),
      table('byFirstStore', 'Verified sign-ups by first order\'s store', [
        col('store', 'Store'),
        col('customers', 'Customers', 'count'),
      ], firstStores, {
        totals: { store: 'Total', customers: sum(firstStores, 'customers') },
        empty: 'No verified sign-ups in this period.',
      }),
    ],
    notes: [
      'An account starts at the first OTP request and is verified at the first correct OTP; walk-ins aren\'t app accounts.',
      'Sign-ups count on the day the number first asked for an OTP. Placed an order = verified sign-ups with an order so far.',
    ],
  };
};

const platform = (key, title, description, run) => ({
  key, title, group: 'platform', description, usesType: false, usesGroup: true, openRange: false, platform: true, run,
});

module.exports = [
  platform('wallet', 'Wallet top-ups', 'Money customers added to their wallets, free credit given and what the wallet was spent on.', wallet),
  platform('otp', 'OTP & SMS', 'OTP codes sent by provider, paid SMS used and how many sign-ins were verified.', otp),
  platform('signups', 'Customer sign-ups', 'New app accounts, how many were verified and how many went on to order.', signups),
];
