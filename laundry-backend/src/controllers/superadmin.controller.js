const { TIME_ZONE } = require('../config/store-time');
const { searchDigits } = require('../utils/phone');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Op, fn, col } = require('sequelize');
const { sequelize } = require('../config/db');
const { User, SubscriptionPlan, UserSubscription } = require('../models');
const { generateToken, generateRefreshToken } = require('../config/jwt');
const { sendSuccess, sendError } = require('../utils/response');
const { audit } = require('../services/audit.service');
const { isUuid } = require('../utils/location-scope');

/**
 * Super Admin (role 'superadmin', its own login at /superadmin/login): customer subscription plans and every
 * customer's subscription across all stores. OTP & SMS and integrations live in their own controllers; the
 * routes for all of these are in superadmin.routes.js. Store admins and branch managers can't use any of it.
 */

// ===== Sign-in =====

/**
 * Sign-in attempts in the last 15 minutes, per address + email and per address. Each attempt is counted when it
 * arrives (so guesses sent in parallel are counted too) and taken back when the password was right, so only
 * failures use up the limit and the Super Admin isn't locked out by their own sign-ins. Behind nginx this needs
 * TRUST_PROXY (see app.js); without it every visitor shares one address.
 */
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_EMAIL = 10;
const MAX_FAILS_PER_ADDRESS = 30;
const MAX_EMAIL_KEYS = 50000; // past this many, new emails are limited per address only (bounded memory)
const loginFails = new Map(); // key -> { count, reset }
const sweep = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of loginFails) if (entry.reset <= now) loginFails.delete(key);
}, LOGIN_WINDOW_MS);
if (sweep.unref) sweep.unref();
const failsOf = (key, now) => { const e = key && loginFails.get(key); return e && e.reset > now ? e : null; };
const addAttempt = (key, now) => {
  if (!key) return;
  const e = failsOf(key, now) || { count: 0, reset: now + LOGIN_WINDOW_MS };
  e.count += 1;
  loginFails.set(key, e);
};
const takeBack = (key, now) => { const e = failsOf(key, now); if (e && e.count > 0) e.count -= 1; };
/** Tests only: forget the sign-in attempts */
const resetLoginLimits = () => loginFails.clear();

// A cost-12 hash of a throw-away value. Compared against when the email isn't a Super Admin, so the answer takes as
// long as a wrong password (otherwise the timing tells which email is the Super Admin's).
const DUMMY_HASH = '$2a$12$iVVkfbrvs48zg1YVqKnMMeFGJOn0dkGNAKmoQ.UanorghEgV.UFhK';
const passwordMatches = async (password, hash) => {
  const ok = await bcrypt.compare(password, hash || DUMMY_HASH);
  return Boolean(hash) && ok;
};

/** POST /api/v1/superadmin/login { email, password } — Super Admin accounts only */
const login = async (req, res, next) => {
  const now = Date.now();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const validEmail = email.length <= 254;
  const byAddress = `${req.ip}|*`;
  // A short fixed-size key per email; none for an over-long one, nor a new one once the map is very large
  const emailKey = validEmail ? `${req.ip}|${crypto.createHash('sha256').update(email).digest('base64url')}` : null;
  const byEmail = emailKey && (loginFails.size < MAX_EMAIL_KEYS || loginFails.has(emailKey)) ? emailKey : null;
  const blocked = [[failsOf(byEmail, now), MAX_FAILS_PER_EMAIL], [failsOf(byAddress, now), MAX_FAILS_PER_ADDRESS]]
    .map(([e, max]) => (e && e.count >= max ? e : null)).find(Boolean);
  if (blocked) {
    res.set('Retry-After', String(Math.ceil((blocked.reset - now) / 1000)));
    return sendError(res, 429, 'Too many failed sign-ins. Please try again in 15 minutes.');
  }
  addAttempt(byEmail, now);
  addAttempt(byAddress, now);
  try {
    const user = validEmail ? await User.findOne({ where: { email, role: 'superadmin' } }) : null;
    // The same answer, taking about as long, for an unknown email, another role's email and a wrong password
    const ok = await passwordMatches(String(req.body?.password || ''), user?.password);
    if (!ok) return sendError(res, 401, 'Invalid email or password');
    loginFails.delete(byEmail);
    takeBack(byAddress, now);
    if (!user.isActive) return sendError(res, 403, 'This account has been deactivated');
    user.lastLoginAt = new Date();
    await user.save();
    return sendSuccess(res, 200, 'Login successful', {
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      token: generateToken({ id: user.id, role: user.role, email: user.email }),
      refreshToken: generateRefreshToken({ id: user.id }),
    });
  } catch (error) {
    // The database doesn't have the superadmin role yet (migration 035 not run): not a failed sign-in
    if (/invalid input value for enum/i.test(error.message)) {
      takeBack(byEmail, now);
      takeBack(byAddress, now);
      return sendError(res, 503, 'Super Admin is not set up on this server yet. Run the database migrations, then scripts/create-superadmin.js.');
    }
    next(error);
  }
};

/** GET /api/v1/superadmin/me */
const me = (req, res) => sendSuccess(res, 200, 'Super Admin', { id: req.user.id, email: req.user.email, role: req.user.role });

// ===== Subscription plans =====

const PLAN_FIELDS = ['name', 'price', 'duration', 'durationType', 'description', 'features', 'freeDelivery', 'discountPercent', 'trialDays', 'isActive', 'sortOrder'];

/** Checked plan fields from a request body (only the ones given); throws 422 */
const planInput = (body, creating) => {
  const out = {};
  for (const k of PLAN_FIELDS) if (body[k] !== undefined) out[k] = body[k];
  const bad = (message) => Object.assign(new Error(message), { statusCode: 422 });
  if (creating || out.name !== undefined) {
    out.name = String(out.name || '').trim().slice(0, 60);
    if (!out.name) throw bad('Enter a plan name');
  }
  if (creating || out.price !== undefined) {
    const price = Number(out.price);
    if (!Number.isFinite(price) || price < 0 || price > 1000000) throw bad('Enter a price from 0 to 10,00,000');
    out.price = Math.round(price * 100) / 100;
  }
  if (out.durationType !== undefined && !['days', 'month', 'year'].includes(out.durationType)) throw bad('Choose monthly, yearly or a number of days');
  for (const [k, max, name] of [['duration', 3650, 'Duration'], ['trialDays', 365, 'Trial days'], ['sortOrder', 1000, 'Order']]) {
    if (out[k] === undefined || out[k] === '' || out[k] === null) { if (out[k] !== undefined) out[k] = k === 'duration' ? 30 : 0; continue; }
    const n = Number(out[k]);
    if (!Number.isInteger(n) || n < 0 || n > max) throw bad(`${name} must be a whole number from 0 to ${max}`);
    out[k] = n;
  }
  if (out.discountPercent !== undefined) {
    const n = out.discountPercent === '' || out.discountPercent === null ? 0 : Number(out.discountPercent);
    if (!Number.isFinite(n) || n < 0 || n > 100) throw bad('Discount must be from 0 to 100%');
    out.discountPercent = n;
  }
  for (const k of ['freeDelivery', 'isActive']) if (out[k] !== undefined) out[k] = out[k] === true || out[k] === 'true';
  if (out.description !== undefined) out.description = out.description === null ? null : String(out.description).slice(0, 1000);
  if (out.features !== undefined) {
    if (!Array.isArray(out.features)) throw bad('Features must be a list');
    out.features = out.features.map(f => String(f).trim().slice(0, 120)).filter(Boolean).slice(0, 20);
  }
  return out;
};

/** A custom-days plan needs at least one day (a month or year plan ignores the number) */
const checkDuration = ({ durationType, duration }) => {
  if (durationType === 'days' && !(duration >= 1)) throw Object.assign(new Error('A custom plan needs at least 1 day'), { statusCode: 422 });
};

const planView = (plan, counts = {}) => ({ ...plan.toJSON(), subscribers: counts[plan.id] || { running: 0, total: 0 } });

/** Running (benefits now) and total subscriptions per plan */
const subscriberCounts = async () => {
  const rows = await UserSubscription.findAll({
    attributes: [
      'planId',
      [fn('COUNT', col('id')), 'total'],
      [sequelize.literal(`COUNT(*) FILTER (WHERE status IN ('active','trial','cancelled') AND end_date > NOW())`), 'running'],
    ],
    group: ['planId'],
    raw: true,
  });
  return Object.fromEntries(rows.map(r => [r.planId, { total: Number(r.total), running: Number(r.running) }]));
};

/** GET /api/v1/superadmin/plans — every plan, switched off ones too, with subscriber counts */
const listPlans = async (req, res, next) => {
  try {
    const [plans, counts] = await Promise.all([
      SubscriptionPlan.findAll({ order: [['sortOrder', 'ASC'], ['price', 'ASC']] }),
      subscriberCounts(),
    ]);
    return sendSuccess(res, 200, 'Plans', plans.map(p => planView(p, counts)));
  } catch (error) {
    next(error);
  }
};

/** POST /api/v1/superadmin/plans */
const createPlan = async (req, res, next) => {
  try {
    const values = { duration: 30, durationType: 'month', features: [], isActive: true, ...planInput(req.body || {}, true) };
    checkDuration(values);
    const plan = await SubscriptionPlan.create(values);
    await audit(req, { action: 'plan.create', entity: 'subscription_plan', entityId: plan.id, after: plan });
    return sendSuccess(res, 201, `Plan ${plan.name} created`, planView(plan));
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

/**
 * PUT /api/v1/superadmin/plans/:id — fields left out are kept. Price and length apply to new purchases (current
 * subscribers keep their dates and what they paid); discount and free delivery are read from the plan when an
 * order is priced, so changing them applies to current subscribers' next orders too.
 */
const updatePlan = async (req, res, next) => {
  try {
    const plan = isUuid(req.params.id) && await SubscriptionPlan.findByPk(req.params.id);
    if (!plan) return sendError(res, 404, 'Plan not found');
    const before = plan.toJSON();
    const input = planInput(req.body || {}, false);
    checkDuration({ ...before, ...input });
    await plan.update(input);
    await audit(req, { action: 'plan.update', entity: 'subscription_plan', entityId: plan.id, before, after: plan });
    return sendSuccess(res, 200, `Plan ${plan.name} saved`, planView(plan, await subscriberCounts()));
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

/** DELETE /api/v1/superadmin/plans/:id — only a plan nobody ever subscribed to; otherwise switch it off */
const deletePlan = async (req, res, next) => {
  try {
    const plan = isUuid(req.params.id) && await SubscriptionPlan.findByPk(req.params.id);
    if (!plan) return sendError(res, 404, 'Plan not found');
    const used = await UserSubscription.count({ where: { planId: plan.id } });
    if (used) return sendError(res, 409, `${used} subscription${used === 1 ? '' : 's'} use${used === 1 ? 's' : ''} ${plan.name}, so it can't be deleted. Switch it off instead: customers can't buy it any more and current ones keep their benefits.`);
    const before = plan.toJSON();
    await plan.destroy();
    await audit(req, { action: 'plan.delete', entity: 'subscription_plan', entityId: before.id, before });
    return sendSuccess(res, 200, `Plan ${before.name} deleted`);
  } catch (error) {
    next(error);
  }
};

// ===== Customers' subscriptions (all stores) =====

const DAY = 24 * 60 * 60 * 1000;

/** Where-clause for a view of subscriptions as the customer experiences them (benefits running or not) */
const stateWhere = (state, now = new Date()) => {
  const running = { [Op.gt]: now };
  switch (state) {
    case 'active': return { status: 'active', endDate: running };
    case 'trial': return { status: 'trial', endDate: running };
    case 'cancelled': return { status: 'cancelled', endDate: running }; // cancelled, benefits until the end date
    case 'ended': return { [Op.or]: [{ endDate: { [Op.lte]: now } }, { status: 'expired' }] };
    case 'expiring': return { status: { [Op.in]: ['active', 'trial'] }, endDate: { [Op.gt]: now, [Op.lte]: new Date(now.getTime() + 7 * DAY) } };
    default: return {};
  }
};

/** What the customer has now: active / trial / cancelled (benefits until the end date) / ended */
const stateOf = (s, now = Date.now()) => (s.status === 'expired' || new Date(s.endDate).getTime() <= now ? 'ended' : s.status);

const subscriptionView = (s) => ({
  id: s.id,
  state: stateOf(s),
  status: s.status,
  startDate: s.startDate,
  endDate: s.endDate,
  trialEndsAt: s.trialEndsAt,
  amountPaid: s.amountPaid,
  paymentMethod: s.paymentMethod,
  autoRenew: s.autoRenew,
  cancelledAt: s.cancelledAt,
  createdAt: s.created_at || s.createdAt,
  customer: s.user ? { id: s.user.id, name: s.user.name, phone: s.user.phone, email: s.user.email } : null,
  plan: s.plan ? { id: s.plan.id, name: s.plan.name, price: s.plan.price, durationType: s.plan.durationType } : null,
});

/** Customer search: name or email as typed; mobile when the text looks like one (stored as the last 10 digits) */
const includes = (search) => {
  const q = String(search || '').trim().slice(0, 60);
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const digits = q.replace(/\D/g, '');
  const phoneLike = /^[\d\s()+-]+$/.test(q) && digits.length >= 4 ? [{ phone: { [Op.like]: `%${searchDigits(q)}%` } }] : [];
  const userWhere = q ? { [Op.or]: [{ name: { [Op.iLike]: like } }, { email: { [Op.iLike]: like } }, ...phoneLike] } : undefined;
  return [
    { model: User, as: 'user', attributes: ['id', 'name', 'phone', 'email'], where: userWhere, required: !!userWhere },
    { model: SubscriptionPlan, as: 'plan', attributes: ['id', 'name', 'price', 'durationType'] },
  ];
};

/**
 * GET /api/v1/superadmin/subscriptions?state=active|trial|cancelled|ended|expiring&planId=&search=&page=&limit=
 * Every customer's subscriptions with totals per state.
 */
const listSubscriptions = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const now = new Date();
    const where = { ...stateWhere(req.query.state, now) };
    if (req.query.planId) {
      if (!isUuid(String(req.query.planId))) return sendError(res, 422, 'Unknown plan');
      where.planId = req.query.planId;
    }
    const [{ rows, count }, totals] = await Promise.all([
      UserSubscription.findAndCountAll({
        where, include: includes(req.query.search), order: [['created_at', 'DESC']], limit, offset: (page - 1) * limit, distinct: true,
      }),
      Promise.all(['active', 'trial', 'cancelled', 'expiring', 'ended'].map(s => UserSubscription.count({ where: stateWhere(s, now) }))),
    ]);
    const [active, trial, cancelled, expiring, ended] = totals;
    return sendSuccess(res, 200, 'Subscriptions', {
      subscriptions: rows.map(subscriptionView),
      totals: { active, trial, cancelled, expiring, ended },
      pagination: { page, limit, total: count, pages: Math.ceil(count / limit) },
    });
  } catch (error) {
    next(error);
  }
};

const loadSubscription = (id) => (isUuid(id) ? UserSubscription.findByPk(id, { include: includes() }) : null);

/**
 * POST /api/v1/superadmin/subscriptions/:id/cancel { endNow?: boolean }
 * Cancels renewal; the benefits stay until the end date (as when the customer cancels), or end at once.
 * No refund is made here.
 */
const cancelSubscription = async (req, res, next) => {
  try {
    const s = await loadSubscription(req.params.id);
    if (!s) return sendError(res, 404, 'Subscription not found');
    const endNow = req.body?.endNow === true;
    if (stateOf(s) === 'ended') return sendError(res, 409, 'This subscription has already ended');
    if (s.status === 'cancelled' && !endNow) return sendError(res, 409, 'This subscription is already cancelled');
    const before = subscriptionView(s);
    s.status = 'cancelled';
    s.cancelledAt = s.cancelledAt || new Date();
    s.autoRenew = false;
    if (endNow) s.endDate = new Date();
    await s.save();
    const after = subscriptionView(s);
    await audit(req, { action: endNow ? 'subscription.end' : 'subscription.cancel', entity: 'user_subscription', entityId: s.id, before, after });
    const who = s.user?.name || s.user?.phone || 'The customer';
    return sendSuccess(res, 200, endNow
      ? `Subscription ended now. ${who} no longer gets the ${s.plan?.name || 'plan'} benefits. No refund was made.`
      : `Subscription cancelled. ${who} keeps the ${s.plan?.name || 'plan'} benefits until ${new Date(s.endDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE })}. No refund was made.`, after);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/superadmin/subscriptions/:id/extend { days: 1..365 }
 * Adds days to the end date (from today if it already ended). An ended or expired one runs again.
 */
const extendSubscription = async (req, res, next) => {
  try {
    const days = Number(req.body?.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) return sendError(res, 422, 'Add from 1 to 365 days');
    const s = await loadSubscription(req.params.id);
    if (!s) return sendError(res, 404, 'Subscription not found');
    if (stateOf(s) === 'ended') {
      // Restarting an ended one must not overlap a plan the customer has running now
      const other = await UserSubscription.findOne({
        where: { userId: s.userId, id: { [Op.ne]: s.id }, status: { [Op.in]: ['active', 'trial', 'cancelled'] }, endDate: { [Op.gt]: new Date() } },
      });
      if (other) return sendError(res, 409, 'This customer has another plan running now. Extend that one instead.');
    }
    const before = subscriptionView(s);
    const from = Math.max(new Date(s.endDate).getTime(), Date.now());
    s.endDate = new Date(from + days * DAY);
    if (s.status === 'expired') s.status = 'active';
    await s.save();
    const after = subscriptionView(s);
    await audit(req, { action: 'subscription.extend', entity: 'user_subscription', entityId: s.id, before, after: { ...after, days } });
    return sendSuccess(res, 200, `Extended by ${days} day${days === 1 ? '' : 's'}: now until ${s.endDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE })}.`, after);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  login, me, listPlans, createPlan, updatePlan, deletePlan, listSubscriptions, cancelSubscription, extendSubscription,
  planInput, stateOf, resetLoginLimits,
};
