const { Op, cast, col, where: sqlWhere } = require('sequelize');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const logger = require('../utils/logger');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { STORE_ROLES, isBranchRole } = require('../utils/roles');
const { audit } = require('./audit.service');
const mail = require('./website-mail.service');
const website = require('./website.service');
const storeSms = require('./store-sms.service');

/**
 * "Forgot password" of the store panel and the owner app: the owner, a manager or a staff member gets an email with a
 * link to choose a new one. Not for the Super Admin, customers (they sign in with an OTP) or delivery partners.
 *
 * Emails go out from our own server, like the SMS (store-sms.service.js): a store asks it, and it writes the email and
 * the link's address itself, so a store can't send anything else in our name.
 *
 * The link's pass is signed with the present password in the key: it is kept nowhere, and it stops working as soon as
 * the password (or the email) has changed, so it works once.
 */
const MINUTES = 30;
const USE = 'panel-password';
const problem = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const UNAVAILABLE = 'We can’t send emails right now. Please try again later, or contact support.';
const EXPIRED = 'This link has been used or is too old. Please ask for a new one.';

/** The owner or a branch user with this email. Compared as text: an unknown role finds nobody instead of failing. */
const findStoreUser = async (email) => {
  const find = (address) => User.findOne({
    where: { [Op.and]: [{ email: address }, sqlWhere(cast(col('User.role'), 'text'), { [Op.in]: STORE_ROLES })] },
    include: [{ model: Location, as: 'location', attributes: ['id', 'name', 'code', 'isActive'] }],
  });
  // Staff emails are saved in lowercase (Team page); a phone keyboard often capitalises the first letter
  const user = await find(email);
  return user || (typeof email === 'string' && email.toLowerCase() !== email ? find(email.toLowerCase()) : null);
};
/** Someone the sign-in would let in: a new password is no use to the others */
const maySignIn = (user) => !!user && user.isActive && !user.deletedAt && (!isBranchRole(user.role) || !!user.location?.isActive);

const keyOf = (user) => `${env.JWT_SECRET}.${USE}.${user.email}.${user.password || ''}`;
const passFor = (user) => jwt.sign({ use: USE }, keyOf(user), { subject: String(user.id), expiresIn: `${MINUTES}m` });

const ready = async () => {
  if (storeSms.central()) {
    try { const res = await storeSms.post('/store-mail/ready', {}, 6000); return res.ok && (await res.json()).data?.ready === true; } catch (e) { logger.error(`NClean email: ${e.message}`); return false; }
  }
  return (mail.configured() && website.enabled()) || env.NODE_ENV !== 'production'; // the link's Company Code is ours
};
const deliverTo = async (user, language) => {
  const message = { to: user.email, pass: passFor(user), store: process.env.APP_NAME || '', language };
  if (!storeSms.central()) return deliver({ code: 'NCLEAN', ...message });
  const res = await storeSms.post('/store-mail/password', message, 20000);
  if (!res.ok) throw new Error(`${res.status} ${(await res.json().catch(() => ({}))).message || ''}`);
  return null;
};

/** The same answer, as fast, for an email we don't know: nobody can ask who works here. So a failure is only logged. */
const ask = async ({ email, language } = {}) => {
  if (process.env.DEMO_STORE === '1') throw problem(403, 'The demo’s password can’t be changed.');
  if (!(await ready())) throw problem(503, UNAVAILABLE);
  const work = (async () => {
    const user = await findStoreUser(String(email).trim());
    if (maySignIn(user)) await deliverTo(user, language === 'ar' ? 'ar' : 'en');
  })().catch((e) => logger.error(`Password link: ${e.message}`));
  if (env.NODE_ENV === 'test') await work;
  return { minutes: MINUTES };
};

const reset = async ({ token, password } = {}) => {
  if (typeof password !== 'string' || password.length < 8) throw problem(422, 'Password must be at least 8 characters');
  if (Buffer.byteLength(password) > 72) throw problem(422, 'The password is too long'); // bcrypt reads no more than 72 bytes
  const id = jwt.decode(String(token || ''))?.sub;
  const user = /^[0-9a-f-]{36}$/i.test(String(id)) ? await User.findByPk(id, { include: [{ model: Location, as: 'location', attributes: ['id', 'isActive'] }] }) : null;
  if (!maySignIn(user) || !STORE_ROLES.includes(user.role)) throw problem(410, EXPIRED);
  try {
    if (jwt.verify(String(token), keyOf(user), { algorithms: ['HS256'], maxAge: `${MINUTES}m` }).use !== USE) throw new Error('Another pass');
  } catch { throw problem(410, EXPIRED); }
  // The link used twice at the same moment: only the first one finds the old password
  const [changed] = await User.update({ password: await bcrypt.hash(password, 12) }, { where: { id: user.id, password: user.password } });
  if (!changed) throw problem(410, EXPIRED);
  await audit({ user: { id: user.id } }, { action: 'staff.password_reset', entity: 'user', entityId: user.id }).catch((e) => logger.error(`Password change not recorded: ${e.message}`));
  return { email: user.email };
};

// ===== On our own server =====

/** The email of a store, `code`, that asked for it with its own token */
const deliver = async ({ code, to, pass, store, language }) => {
  if (typeof to !== 'string' || to.length > 254 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to)) throw problem(422, 'No email');
  if (typeof pass !== 'string' || pass.length > 1000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(pass)) throw problem(422, 'No pass');
  const panel = (await require('./website-account.service').panelLogin()).replace(/\/login$/, '');
  // The pass is after #: browsers keep that part to themselves, so it is in no server's log
  const link = `${panel}/reset-password?code=${encodeURIComponent(code)}${language === 'ar' ? '&lang=ar' : ''}#token=${pass}`;
  await mail.sendPasswordLink({ to, link, store: String(store || '').replace(/\s+/g, ' ').trim().slice(0, 120), minutes: MINUTES, language });
  return { sent: true };
};
const canDeliver = async () => ({ ready: mail.configured() && website.enabled() });

module.exports = { findStoreUser, ask, reset, deliver, canDeliver };
