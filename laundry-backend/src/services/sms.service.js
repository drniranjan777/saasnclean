const crypto = require('crypto');
const env = require('../config/env');
const logger = require('../utils/logger');
const { activeTwilio, activeBulkSms, activeInfobip, PAID_SMS, SMS_LABELS } = require('./integration.service');
const infobip = require('./infobip.service');
const { toE164 } = require('../utils/phone');
const twilio = require('./twilio.service');
const bulkSms = require('./yourbulksms.service');
const otpSettings = require('./otp-settings.service');
const storeSms = require('./store-sms.service');

/**
 * OTP delivery. A store sends its codes through NClean's own server (store-sms.service.js); what follows about providers is
 * that server, and stores set up before it. A number covered by the static test OTP (Super Admin → OTP & SMS) gets no SMS: the fixed code is
 * stored as a keyed hash marked 'static:', and stops working as soon as the static OTP is switched off. With
 * Twilio Verify enabled, Twilio sends and checks the code and the database only marks that a verification is
 * pending. Otherwise a 4-digit code is generated here and stored only as a keyed hash: YourBulkSMS delivers it
 * through the DLT template when configured (OTP & SMS page, or .env as a fallback), Infobip outside India, and in development without a
 * provider it is written to the server log. In production without a provider, sending fails loudly.
 */
const PROVIDER_MARK = 'provider:twilio';
const STATIC_PREFIX = 'static:';

/** Generate a 4-digit OTP (as per UI design) from a secure random source */
const generateOtp = () => String(crypto.randomInt(1000, 10000));

/** Keyed hash of an OTP for one number (the code itself is never stored) */
const hashOtp = (phone, otp) => crypto.createHmac('sha256', env.JWT_SECRET).update(`otp:${phone}:${otp}`).digest('hex');

/** Whether an entered OTP matches the stored hash (4-character values are codes stored before hashing) */
const otpMatches = (phone, otp, stored) => {
  if (!stored || !otp) return false;
  const expected = stored.length === 4 ? Buffer.from(stored) : Buffer.from(stored, 'hex');
  const actual = stored.length === 4 ? Buffer.from(String(otp)) : Buffer.from(hashOtp(phone, otp), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

const maskPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 4 ? `••••••${digits.slice(-4)}` : '••••';
};

/**
 * Paid-SMS budget: refuse to send once the hourly or daily number of paid OTP SMS is reached, so scripted
 * sign-up attempts can't drain the balance (and lock out real customers) unnoticed. Counts successful sends
 * recorded in auth_audit_logs (indexed by created_at), so it holds across restarts and server instances.
 */
const assertWithinSmsBudget = async () => {
  const { AuthAuditLog } = require('../models/billing.model');
  const { Op } = require('sequelize');
  const { hourly, daily } = await otpSettings.smsLimits();
  const limits = [['hour', 60 * 60 * 1000, hourly], ['day', 24 * 60 * 60 * 1000, daily]];
  for (const [label, ms, limit] of limits) {
    if (!(limit > 0)) continue;
    const used = await AuthAuditLog.count({ where: { action: 'otp_send', outcome: 'sent', provider: PAID_SMS, created_at: { [Op.gte]: new Date(Date.now() - ms) } } });
    if (used >= limit) {
      logger.error(`OTP SMS budget reached: ${used} sent in the last ${label} (limit ${limit}; Super Admin → OTP & SMS → SMS limits). Check for abuse before raising it.`);
      throw Object.assign(new Error('OTP service is busy right now. Please try again later.'), { statusCode: 503 });
    }
  }
};

/**
 * Send an OTP to a 10-digit number. Returns { provider, storedValue } where storedValue goes in users.otp.
 */
const dispatchOtp = async (phone) => {
  // Static test OTP: no SMS, the app accepts the fixed code (every use is logged and audited)
  const staticCode = await otpSettings.staticCodeFor(phone);
  if (staticCode) {
    logger.warn(`Static test OTP issued for ${maskPhone(phone)}: no SMS sent (Super Admin → OTP & SMS)`);
    return { provider: 'static', storedValue: `${STATIC_PREFIX}${hashOtp(phone, staticCode)}` };
  }
  if (storeSms.central()) {
    const code = generateOtp();
    try {
      const { provider, checks } = await storeSms.send(phone, code);
      logger.info(`OTP for ${maskPhone(phone)} sent by NClean's SMS service`);
      return { provider, storedValue: checks ? PROVIDER_MARK : hashOtp(phone, code) };
    } catch (error) {
      if (!error.timedOut) throw error;
      return { provider: PAID_SMS, storedValue: hashOtp(phone, code) }; // the SMS may still arrive
    }
  }
  const creds = activeTwilio();
  if (creds) {
    await twilio.startVerification(creds, phone);
    logger.info(`OTP sent via Twilio Verify to ${maskPhone(phone)}`);
    return { provider: 'twilio', storedValue: PROVIDER_MARK };
  }
  const otp = generateOtp();
  // YourBulkSMS in India, Infobip elsewhere
  const bulk = activeBulkSms();
  const abroad = activeInfobip();
  if (bulk || abroad) {
    const name = SMS_LABELS[PAID_SMS];
    await assertWithinSmsBudget();
    try {
      const { messageId, recognised, raw } = await (bulk ? bulkSms.sendOtp(bulk, phone, otp) : infobip.sendOtp(abroad, toE164(phone), otp));
      if (recognised) logger.info(`OTP sent via ${name} to ${maskPhone(phone)}${messageId ? ` (id ${messageId})` : ''}`);
      // The success reply isn't documented: keep its shape in the log so it can be confirmed
      else logger.warn(`OTP to ${maskPhone(phone)} accepted by ${name} with an unrecognised reply: ${raw || '(empty)'}`);
    } catch (error) {
      if (!error.timedOut) {
        logger.error(`${name} OTP to ${maskPhone(phone)} failed: ${error.providerDetail || error.message}`);
        throw error;
      }
      // No reply in time: the SMS may still arrive, so keep its hash usable (the customer can resend after the cooldown)
      logger.warn(`${name} OTP to ${maskPhone(phone)} may not have been sent: ${error.providerDetail}`);
    }
    return { provider: PAID_SMS, storedValue: hashOtp(phone, otp) };
  }
  if (env.NODE_ENV !== 'production') {
    // Development only: the code is shown in the server log instead of being sent
    logger.info(`[DEV] OTP for ${phone}: ${otp}`);
    return { provider: 'console', storedValue: hashOtp(phone, otp) };
  }
  logger.error('OTP requested but no SMS provider is enabled (Super Admin → OTP & SMS)');
  throw Object.assign(new Error('OTP service is not available right now. Please try again later.'), { statusCode: 503 });
};

/** Whether a stored OTP was issued by the static test OTP */
const isStaticStored = (stored) => String(stored || '').startsWith(STATIC_PREFIX);

/**
 * Whether a static OTP issued earlier may still be used: the static OTP still covers this number and its code is
 * still the one it was issued with. Switching it off, removing the number or changing the code ends it.
 */
const staticStillValid = async (phone, stored) => {
  const code = await otpSettings.staticCodeFor(phone);
  return !!code && otpMatches(phone, code, String(stored).slice(STATIC_PREFIX.length));
};

/** Check an entered code against what dispatchOtp stored (Twilio checks its own codes) */
const verifyStoredOtp = async (phone, otp, stored) => {
  if (isStaticStored(stored)) {
    if (!(await staticStillValid(phone, stored))) {
      throw Object.assign(new Error('This OTP is no longer valid. Please request a new OTP.'), { statusCode: 410 });
    }
    return otpMatches(phone, otp, stored.slice(STATIC_PREFIX.length));
  }
  if (stored === PROVIDER_MARK) {
    if (storeSms.central()) return storeSms.check(phone, otp);
    const creds = activeTwilio();
    if (!creds) throw Object.assign(new Error('OTP service is not available right now. Please request a new OTP.'), { statusCode: 503 });
    return twilio.checkVerification(creds, phone, otp);
  }
  return otpMatches(phone, otp, stored);
};

// Kept for older callers: sends a code generated elsewhere (development log only)
const sendOtp = async (phone, otp) => {
  if (env.NODE_ENV !== 'production') {
    logger.info(`[DEV] OTP for ${phone}: ${otp}`);
    return { success: true, provider: 'console' };
  }
  throw Object.assign(new Error('Use dispatchOtp: codes must not be generated outside the SMS service'), { statusCode: 500 });
};

module.exports = {
  PROVIDER_MARK, STATIC_PREFIX, generateOtp, hashOtp, otpMatches, maskPhone, dispatchOtp, isStaticStored, staticStillValid,
  verifyStoredOtp, sendOtp,
};
