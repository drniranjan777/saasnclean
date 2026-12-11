const crypto = require('crypto');
const env = require('../config/env');
const logger = require('../utils/logger');
const { activeTwilio, activeYourbulk } = require('./integration.service');
const twilio = require('./twilio.service');
const yourbulksms = require('./yourbulksms.service');

/**
 * OTP delivery (Settings → Integrations). With Twilio Verify enabled, Twilio sends and checks the code and the
 * database only marks that a verification is pending. With YourBulkSMS (DLT) enabled instead, a 4-digit code is
 * generated here, delivered via that gateway's DLT template, and stored only as a keyed hash (checked locally).
 * With neither, the code is generated here and in development written to the server log. In production without a
 * provider, sending fails loudly (it used to report success without sending anything).
 */
const PROVIDER_MARK = 'provider:twilio';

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
 * Send an OTP to a 10-digit number. Returns { provider, storedValue } where storedValue goes in users.otp.
 */
const dispatchOtp = async (phone) => {
  const creds = activeTwilio();
  if (creds) {
    await twilio.startVerification(creds, phone);
    logger.info(`OTP sent via Twilio Verify to ${maskPhone(phone)}`);
    return { provider: 'twilio', storedValue: PROVIDER_MARK };
  }
  // YourBulkSMS (DLT): a plain gateway, so the code is generated here and only the keyed hash is stored;
  // verifyStoredOtp checks it locally (the stored value is not the Twilio provider mark).
  const yb = activeYourbulk();
  if (yb) {
    const otp = generateOtp();
    await yourbulksms.sendOtpSms(yb, phone, otp);
    logger.info(`OTP sent via YourBulkSMS to ${maskPhone(phone)}`);
    return { provider: 'yourbulksms', storedValue: hashOtp(phone, otp) };
  }
  const otp = generateOtp();
  if (env.NODE_ENV !== 'production') {
    // Development only: the code is shown in the server log instead of being sent
    logger.info(`[DEV] OTP for ${phone}: ${otp}`);
    return { provider: 'console', storedValue: hashOtp(phone, otp) };
  }
  logger.error('OTP requested but no SMS provider is enabled (Settings → Integrations → Twilio)');
  throw Object.assign(new Error('OTP service is not available right now. Please try again later.'), { statusCode: 503 });
};

/** Check an entered code against what dispatchOtp stored (Twilio checks its own codes) */
const verifyStoredOtp = async (phone, otp, stored) => {
  if (stored === PROVIDER_MARK) {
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

module.exports = { PROVIDER_MARK, generateOtp, hashOtp, otpMatches, maskPhone, dispatchOtp, verifyStoredOtp, sendOtp };
