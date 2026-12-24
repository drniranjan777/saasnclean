const crypto = require('crypto');
const { Op } = require('sequelize');
const { IntegrationSetting, AuthAuditLog } = require('../models/billing.model');
const { AdminAuditLog } = require('../models/pickup.model');
const env = require('../config/env');
const logger = require('../utils/logger');
const { IN_INDIA, PHONE } = require('../config/store-country');
const { normalisePhone, isMobile } = require('../utils/phone');

/**
 * OTP settings the Super Admin changes in the admin panel (OTP & SMS page), kept in integration_settings under
 * provider 'otp' (config JSON, no secrets):
 *
 * - staticOtp: a fixed test code (e.g. 1234) accepted instead of a sent one, with no SMS sent. Either for listed
 *   test numbers only (e.g. a Play Store reviewer account) or for every number, which always switches itself off
 *   after a chosen time because anyone who knows the code can then sign in to any account. It is read from the
 *   database on every OTP request, so switching it off takes effect at once on every server, and codes already
 *   issued under it stop working too (as do codes issued before the code was changed). Every number can try 5
 *   codes, so guesses spread over many numbers are limited too: at most WRONG_CODE_LIMIT wrong static codes within
 *   a day, then it switches itself off. For every number, easy codes (1234, 0000, 4321…) are refused.
 * - limits: hourly / daily caps on paid OTP SMS (blank = the server's SMS_HOURLY_LIMIT / SMS_DAILY_LIMIT).
 */
const ROW = 'otp';
const AUTO_OFF_HOURS = [1, 8, 24, 72];
const MAX_STATIC_PHONES = 50;
const MAX_LIMIT = 100000;
const WRONG_CODE_LIMIT = 20;
const WRONG_CODE_WINDOW_MS = 24 * 60 * 60 * 1000;

const settingsError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const DEFAULTS = Object.freeze({
  staticOtp: {
    enabled: false, code: '1234', scope: 'listed', phones: [], autoOffHours: null, expiresAt: null, enabledAt: null,
    offReason: null, offAt: null, // set when it switched itself off ('wrong_codes')
  },
  limits: { hourly: null, daily: null },
});

/** Stored config merged over the defaults (unknown keys dropped) */
const normalise = (config = {}) => ({
  staticOtp: { ...DEFAULTS.staticOtp, phones: [], ...(config.staticOtp || {}) },
  limits: { ...DEFAULTS.limits, ...(config.limits || {}) },
});

const getRow = () => IntegrationSetting.findOne({ where: { provider: ROW } });

// When the row last changed (the model's timestamps are snake_case attributes)
const updatedAtOf = (row) => row?.updated_at || row?.updatedAt || null;

/** Settings now; the defaults (static OTP off) if the row is missing or can't be read */
const loadSettings = async () => {
  try {
    const row = await getRow();
    return { row, settings: normalise(row?.config) };
  } catch (error) {
    logger.warn(`OTP settings not loaded: ${error.message}`);
    return { row: null, settings: normalise() };
  }
};

/** Whether the static OTP is on right now (switched on and its auto-off time not reached) */
const staticOtpActive = (staticOtp, now = Date.now()) => !!staticOtp?.enabled
  && (!staticOtp.expiresAt || Date.parse(staticOtp.expiresAt) > now);

/**
 * Codes anyone would try first: one digit repeated (0000), a straight run (1234, 4321), or two digits repeated
 * (1212, 1122). Refused for every number, where the code is all that protects every account.
 */
const easyCode = (code) => {
  const d = Array.from(String(code)).map(Number);
  const step = d[1] - d[0];
  const run = Math.abs(step) === 1 && d.every((x, i) => i === 0 || x - d[i - 1] === step);
  return /^(\d)\1{3}$/.test(code) || run || /^(\d\d)\1$/.test(code) || /^(\d)\1(\d)\2$/.test(code);
};

/** A random 4-digit code that isn't easy to guess */
const randomCode = () => {
  for (;;) {
    const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
    if (!easyCode(code)) return code;
  }
};

/** The static code for this 10-digit number if the static OTP covers it right now, else null */
const staticCodeFor = async (phone) => {
  const { settings: { staticOtp } } = await loadSettings();
  if (!staticOtpActive(staticOtp) || !/^\d{4}$/.test(String(staticOtp.code || ''))) return null;
  if (staticOtp.scope === 'all' || (staticOtp.phones || []).includes(phone)) return staticOtp.code;
  return null;
};

/** Hourly / daily OTP SMS caps in force (admin values, else the server's .env defaults; 0 = no cap) */
const smsLimits = async () => {
  const { settings: { limits } } = await loadSettings();
  return {
    hourly: Number.isInteger(limits.hourly) ? limits.hourly : env.SMS_HOURLY_LIMIT,
    daily: Number.isInteger(limits.daily) ? limits.daily : env.SMS_DAILY_LIMIT,
  };
};

// Indian mobile numbers (last 10 digits, starting 6-9) from a list or text with commas / new lines. A number may
// contain spaces ("+91 98765 43210"); a line with several full numbers separated by spaces is split.
const mobileOf = (digits) => {
  if (!IN_INDIA) return isMobile(normalisePhone(digits)) ? normalisePhone(digits) : null;
  const phone = digits.slice(-10);
  const prefix = digits.slice(0, -10);
  return /^[6-9]\d{9}$/.test(phone) && (prefix === '' || /^(91|091|0)$/.test(prefix)) ? phone : null;
};

const parsePhones = (input) => {
  const chunks = Array.isArray(input) ? input.map(String) : String(input || '').split(/[\r\n,;]+/);
  const phones = [];
  const add = (phone) => { if (!phones.includes(phone)) phones.push(phone); };
  const bad = (raw) => settingsError(422, `"${String(raw).trim().slice(0, 24)}" is not a ${IN_INDIA ? '10-digit Indian mobile number' : `mobile number of this country (like ${PHONE.example})`}`);
  for (const chunk of chunks) {
    const digits = chunk.replace(/\D/g, '');
    if (!digits) continue;
    const whole = mobileOf(digits);
    if (whole) { add(whole); continue; }
    // Several numbers on one line ("+91 98765 43210 91234 56780"): join the pieces until they make a number
    let buffer = '';
    for (const piece of chunk.trim().split(/\s+/)) {
      buffer += piece.replace(/\D/g, '');
      const phone = buffer.length >= PHONE.digits ? mobileOf(buffer) : null;
      if (phone) { add(phone); buffer = ''; } else if (buffer.length > (IN_INDIA ? 13 : PHONE.digits + 5)) throw bad(chunk);
    }
    if (buffer) throw bad(chunk);
  }
  if (phones.length > MAX_STATIC_PHONES) throw settingsError(422, `Add at most ${MAX_STATIC_PHONES} test numbers`);
  return phones;
};

const parseLimit = (value, name) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > MAX_LIMIT) throw settingsError(422, `${name} must be a whole number from 0 to ${MAX_LIMIT} (0 = no limit), or blank for the server default`);
  return n;
};

/**
 * Save from the admin panel. input: { staticOtp?: { enabled, code, scope, phones, autoOffHours }, limits?: { hourly, daily },
 * updatedAt? }. Parts left out keep their saved values. With updatedAt (as last read), refused (409) if changed since. Returns { before, after } (normalised settings) for the audit log.
 */
const saveOtpSettings = async (input = {}, actorId = null) => {
  const [row, created] = await IntegrationSetting.findOrCreate({ where: { provider: ROW }, defaults: { provider: ROW, config: {} } });
  // The page sends the updatedAt it was showing: if the settings changed since (another admin, or the static OTP
  // switched itself off), saving would overwrite what it doesn't show
  if (input.updatedAt !== undefined) {
    const shown = input.updatedAt ? Date.parse(input.updatedAt) : null;
    const now = created || !updatedAtOf(row) ? null : new Date(updatedAtOf(row)).getTime();
    if (shown !== now) throw settingsError(409, 'These settings changed after this page was opened. The page now shows them: check and save again.');
  }
  const before = normalise(row.config);
  const next = normalise(row.config);

  if (input.staticOtp !== undefined) {
    const s = input.staticOtp || {};
    if (typeof s.enabled !== 'boolean') throw settingsError(422, 'Choose whether the static OTP is on or off');
    const code = s.code === undefined ? before.staticOtp.code : String(s.code).trim();
    if (!/^\d{4}$/.test(code)) throw settingsError(422, 'The static OTP must be 4 digits, like the codes the apps expect');
    const scope = s.scope === undefined ? before.staticOtp.scope : s.scope;
    if (!['listed', 'all'].includes(scope)) throw settingsError(422, 'Choose who the static OTP works for');
    const phones = s.phones === undefined ? before.staticOtp.phones : parsePhones(s.phones);
    // Left out = the saved choice; null / '' = never
    const hours = s.autoOffHours === undefined ? before.staticOtp.autoOffHours ?? null
      : (s.autoOffHours === null || s.autoOffHours === '' ? null : Number(s.autoOffHours));
    if (hours !== null && !AUTO_OFF_HOURS.includes(hours)) throw settingsError(422, `Auto-off must be one of ${AUTO_OFF_HOURS.join(', ')} hours`);
    if (s.enabled) {
      if (scope === 'listed' && !phones.length) throw settingsError(422, 'Add at least one test number, or choose "Every number"');
      // Anyone who knows the code can sign in to any account while this is on: it must switch itself off, and
      // the code must not be one people try first
      if (scope === 'all' && hours === null) throw settingsError(422, 'For every number, choose when the static OTP switches itself off');
      if (scope === 'all' && easyCode(code)) throw settingsError(422, `For every number, use a code that is hard to guess, not ${code} (no 1234, 0000, 4321, 1212…). Try ${randomCode()}.`);
    }
    const now = new Date();
    next.staticOtp = {
      enabled: s.enabled,
      code,
      scope,
      phones,
      autoOffHours: hours,
      expiresAt: s.enabled && hours ? new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString() : null,
      enabledAt: s.enabled ? (staticOtpActive(before.staticOtp) ? before.staticOtp.enabledAt || now.toISOString() : now.toISOString()) : null,
      offReason: null,
      offAt: null,
    };
  }

  if (input.limits !== undefined) {
    const l = input.limits || {};
    next.limits = {
      hourly: l.hourly === undefined ? before.limits.hourly : parseLimit(l.hourly, 'The hourly limit'),
      daily: l.daily === undefined ? before.limits.daily : parseLimit(l.daily, 'The daily limit'),
    };
  }

  row.config = next;
  row.changed('config', true);
  row.enabled = next.staticOtp.enabled;
  row.updatedBy = actorId;
  await row.save();
  if (staticOtpActive(next.staticOtp) && !staticOtpActive(before.staticOtp)) {
    logger.warn(`Static test OTP switched ON for ${next.staticOtp.scope === 'all' ? 'EVERY number' : `${next.staticOtp.phones.length} test number(s)`}${next.staticOtp.expiresAt ? ` until ${next.staticOtp.expiresAt}` : ''}`);
  } else if (!staticOtpActive(next.staticOtp) && staticOtpActive(before.staticOtp)) {
    logger.warn('Static test OTP switched OFF');
  }
  return { row, before, after: next };
};

/*
 * Guesses spread over many numbers. Each number has 5 tries, but with the static OTP on for every number someone
 * could try codes on many numbers. So every static code checked first takes one of WRONG_CODE_LIMIT tries shared
 * by all numbers (a 'try' row in auth_audit_logs, written BEFORE counting, so parallel requests can't all slip
 * under the limit: at most WRONG_CODE_LIMIT codes are ever checked per window). A right code gives its try back;
 * a wrong one keeps it. At the limit it switches itself off. The window is the last day, since it was switched on.
 */
const triesSince = (s) => new Date(Math.max(Date.parse(s.enabledAt || '') || 0, Date.now() - WRONG_CODE_WINDOW_MS));

const countTries = (since) => AuthAuditLog.count({
  where: { action: 'otp_verify', provider: 'static', outcome: ['try', 'invalid'], created_at: { [Op.gte]: since } },
});

/**
 * OTP settings as written to the audit log: the static code itself is left out (it is a working sign-in code while
 * the static OTP is on); codeChanged says whether this change set a new one.
 */
const auditView = (settings, previous) => {
  if (!settings) return settings;
  const { code, ...staticOtp } = settings.staticOtp || {};
  const out = { ...settings, staticOtp };
  if (previous) out.staticOtp.codeChanged = code !== previous.staticOtp?.code;
  return out;
};

const switchOffStatic = async (count, since) => {
  const row = await getRow();
  const before = normalise(row?.config);
  if (!row || !staticOtpActive(before.staticOtp)) return;
  const after = { ...before, staticOtp: { ...before.staticOtp, enabled: false, expiresAt: null, enabledAt: null, offReason: 'wrong_codes', offAt: new Date().toISOString() } };
  row.config = after;
  row.changed('config', true);
  row.enabled = false;
  await row.save();
  await AdminAuditLog.create({ actorId: null, action: 'otp.static.auto_off', entity: 'otp_settings', entityId: ROW, before: auditView(before), after: auditView(after, before) }).catch(() => null);
  logger.error(`Static test OTP switched itself OFF: ${count} wrong static codes since ${since.toISOString()} (someone may be guessing it)`);
};

/** Take one of the shared static tries before checking a code; null = none left (it is switched off now) */
const reserveStaticTry = async ({ userId = null, phoneMasked = null, ip = null } = {}) => {
  const { settings: { staticOtp } } = await loadSettings();
  if (!staticOtpActive(staticOtp)) return null;
  const since = triesSince(staticOtp);
  const entry = await AuthAuditLog.create({ userId, phoneMasked, action: 'otp_verify', outcome: 'try', provider: 'static', ip });
  const used = await countTries(since); // includes this try and every one written before it
  if (used <= WRONG_CODE_LIMIT) return entry;
  await entry.update({ outcome: 'refused' });
  await switchOffStatic(used - 1, since);
  return null;
};

/** After the check: a right code gives the try back; a wrong one keeps it. Returns true if that switched it off. */
const settleStaticTry = async (entry, correct) => {
  if (correct) { await entry.destroy(); return false; }
  await entry.update({ outcome: 'invalid' });
  const { settings: { staticOtp } } = await loadSettings();
  if (!staticOtpActive(staticOtp)) return true;
  const since = triesSince(staticOtp);
  const used = await countTries(since);
  if (used < WRONG_CODE_LIMIT) return false;
  await switchOffStatic(used, since);
  return true;
};

/** The check didn't happen (error): give the try back */
const releaseStaticTry = (entry) => entry.destroy().catch(() => null);

module.exports = {
  ROW, AUTO_OFF_HOURS, MAX_STATIC_PHONES, WRONG_CODE_LIMIT, DEFAULTS, normalise, getRow, updatedAtOf, loadSettings, staticOtpActive,
  staticCodeFor, smsLimits, parsePhones, easyCode, randomCode, saveOtpSettings, reserveStaticTry, settleStaticTry,
  releaseStaticTry, settingsError, auditView,
};
