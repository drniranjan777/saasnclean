const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { User } = require('../models');
const { generateToken, generateRefreshToken, verifySuperTicket } = require('../config/jwt');
const { sendSuccess, sendError } = require('../utils/response');

/**
 * Super Admin (role 'superadmin'): its own login at /superadmin/login. The store subscription, OTP & SMS, reports and
 * integrations live in their own controllers; the routes for all of these are in superadmin.routes.js. Store admins and
 * branch managers can't use any of it. Plans a store sells to its customers are the store's own (/admin/plans).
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

const signedIn = (user) => ({
  user: { id: user.id, name: user.name, email: user.email, role: user.role },
  token: generateToken({ id: user.id, role: user.role, email: user.email }),
  refreshToken: generateRefreshToken({ id: user.id }),
});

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
    return sendSuccess(res, 200, 'Login successful', signedIn(user));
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

/**
 * POST /api/v1/superadmin/pass/login { ticket } — only in a client's store made from our Super Admin, which opens it with a
 * pass that works once, for a few minutes. laundry-trials makes it: only that service has this store's secrets.
 */
const usedTickets = new Map(); // jti → when it ends by itself
const passLogin = async (req, res, next) => {
  try {
    if (process.env.CLIENT_STORE !== '1') return sendError(res, 404, 'Not found');
    let pass;
    try { pass = verifySuperTicket(req.body?.ticket); } catch { pass = null; }
    if (!pass || usedTickets.has(pass.jti)) return sendError(res, 401, 'This link has been used or is too old. Open the store again from the list of stores.');
    for (const [jti, end] of usedTickets) if (end < Date.now()) usedTickets.delete(jti);
    usedTickets.set(pass.jti, Date.now() + 10 * 60 * 1000);
    const user = await User.findOne({ where: { role: 'superadmin', isActive: true }, order: [['created_at', 'ASC']] });
    if (!user) return sendError(res, 404, 'This store has no Super Admin');
    await user.update({ lastLoginAt: new Date() });
    return sendSuccess(res, 200, 'Login successful', signedIn(user));
  } catch (error) { return next(error); }
};

/** GET /api/v1/superadmin/me */
const me = (req, res) => sendSuccess(res, 200, 'Super Admin', { id: req.user.id, email: req.user.email, role: req.user.role });

module.exports = { login, passLogin, me, resetLoginLimits };
