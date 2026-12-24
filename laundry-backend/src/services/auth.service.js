const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { isBranchRole } = require('../utils/roles');
const { generateToken, generateRefreshToken } = require('../config/jwt');
const smsService = require('./sms.service');
const otpSettings = require('./otp-settings.service');

const OTP_EXPIRY_MINUTES = 5;
const MAX_OTP_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_SECONDS = 30;
const OTP_LOCK_MINUTES = 30;

/**
 * Who may sign in through each app's OTP endpoints. The customer app (/auth) serves customers and
 * registers new numbers; the driver app (/drivers) only serves delivery boys the store has created.
 */
const AUDIENCES = {
  customer: {
    role: 'customer',
    autoRegister: true,
    otherRoleStatus: 403,
    otherRoleMessage: "This number belongs to a staff account and can't be used in the customer app.",
    notFoundMessage: 'User not found. Please request OTP first.',
  },
  driver: {
    role: 'driver',
    autoRegister: false,
    otherRoleStatus: 404, // don't reveal that the number has some other account
    otherRoleMessage: "This number isn't registered as a delivery partner. Please contact your store.",
    notFoundMessage: "This number isn't registered as a delivery partner. Please contact your store.",
  },
};

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** OTP audit trail: masked number, outcome and IP (never the code). Failures to log never block sign-in. */
const authAudit = (meta, { userId = null, phone, action, outcome, provider = null }) => {
  const { AuthAuditLog } = require('../models/billing.model');
  return AuthAuditLog.create({ userId, phoneMasked: smsService.maskPhone(phone), action, outcome, provider, ip: meta?.ip ? String(meta.ip).slice(0, 64) : null })
    .catch(() => null);
};

const audienceFor = (name) => {
  const audience = AUDIENCES[name];
  if (!audience) throw new Error(`Unknown OTP audience: ${name}`);
  return audience;
};

// Indian mobile number as stored on users.phone: the last 10 digits
const normalisePhone = (phone = '') => String(phone).replace(/\D/g, '').slice(-10);

const assertActive = (user) => {
  if (!user.isActive) {
    throw httpError(403, 'Your account has been blocked. Please contact support.');
  }
};

/** The account behind a number for this app, or an error that this app may show */
const findAccount = async (cleanPhone, audience) => {
  const user = await User.findOne({ where: { phone: cleanPhone } });
  if (user && user.role !== audience.role) throw httpError(audience.otherRoleStatus, audience.otherRoleMessage);
  return user;
};

/**
 * Send OTP to mobile number
 * The customer app creates the account if it doesn't exist (auto-registration); the driver app never does.
 */
const sendOtp = async ({ phone, countryCode = '+91' }, audienceName = 'customer', meta = {}) => {
  const audience = audienceFor(audienceName);

  // Validate Indian mobile number (10 digits)
  const cleanPhone = normalisePhone(phone);
  if (cleanPhone.length !== 10) {
    throw httpError(422, 'Please enter a valid mobile number');
  }

  let user = await findAccount(cleanPhone, audience);

  if (user) {
    assertActive(user);

    const lastSentAt = user.otpExpiresAt ? new Date(user.otpExpiresAt.getTime() - OTP_EXPIRY_MINUTES * 60 * 1000) : null;

    // Check resend cooldown
    if (lastSentAt && new Date() < new Date(lastSentAt.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000)) {
      throw httpError(429, `Please wait ${OTP_RESEND_COOLDOWN_SECONDS} seconds before requesting a new OTP`);
    }

    // Too many wrong OTPs locks the number for OTP_LOCK_MINUTES after the last OTP was sent
    if (user.otpAttempts >= MAX_OTP_ATTEMPTS && lastSentAt && new Date() < new Date(lastSentAt.getTime() + OTP_LOCK_MINUTES * 60 * 1000)) {
      throw httpError(429, `Too many OTP attempts. Please try again after ${OTP_LOCK_MINUTES} minutes.`);
    }
  } else if (audience.autoRegister) {
    // Auto-register new user (two first requests at once: the loser uses the row the other created)
    try {
      user = await User.create({
        phone: cleanPhone,
        countryCode,
        role: audience.role,
      });
    } catch (error) {
      if (error.name !== 'SequelizeUniqueConstraintError') throw error;
      user = await findAccount(cleanPhone, audience);
      if (!user) throw error;
    }
  } else {
    throw httpError(404, audience.notFoundMessage);
  }

  // Claim the send slot atomically: two overlapping requests (a double-tapped "Resend") would otherwise both
  // pass the cooldown check and each text a different code. Wrong guesses carry over a resend and only reset
  // once a lock has run its course (or on a successful sign-in), so resending can't buy fresh guesses.
  const previous = { otp: user.otp, otpExpiresAt: user.otpExpiresAt };
  const otpExpiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
  const cooldownPassed = new Date(Date.now() + (OTP_EXPIRY_MINUTES * 60 - OTP_RESEND_COOLDOWN_SECONDS) * 1000);
  const [claimed] = await User.update(
    { otp: null, otpExpiresAt, otpAttempts: user.otpAttempts >= MAX_OTP_ATTEMPTS ? 0 : user.otpAttempts },
    { where: { id: user.id, [Op.or]: [{ otpExpiresAt: null }, { otpExpiresAt: { [Op.lte]: cooldownPassed } }] } },
  );
  if (!claimed) {
    throw httpError(429, `Please wait ${OTP_RESEND_COOLDOWN_SECONDS} seconds before requesting a new OTP`);
  }

  // Send the OTP (Twilio Verify, or a locally generated code), then keep only a hash or the provider marker
  let delivery;
  try {
    delivery = await smsService.dispatchOtp(cleanPhone);
  } catch (error) {
    // Give the slot back so the customer can retry straight away
    await User.update(previous, { where: { id: user.id, otpExpiresAt } }).catch(() => null);
    await authAudit(meta, { userId: user.id, phone: cleanPhone, action: 'otp_send', outcome: 'failed' });
    throw error;
  }
  await User.update({ otp: delivery.storedValue }, { where: { id: user.id, otpExpiresAt } });
  await authAudit(meta, { userId: user.id, phone: cleanPhone, action: 'otp_send', outcome: 'sent', provider: delivery.provider });

  return {
    message: 'OTP sent successfully',
    phone: cleanPhone,
    expiresIn: OTP_EXPIRY_MINUTES * 60, // seconds
    isNewUser: !user.isVerified,
  };
};

/**
 * Verify OTP and return JWT tokens
 */
const verifyOtp = async ({ phone, otp }, audienceName = 'customer', meta = {}) => {
  const audience = audienceFor(audienceName);
  const cleanPhone = normalisePhone(phone);

  // An OTP sent by one app can't sign in to the other: the account must have this app's role
  const user = await findAccount(cleanPhone, audience);
  if (!user) {
    throw httpError(404, audience.notFoundMessage);
  }

  assertActive(user);

  // Check if OTP exists
  if (!user.otp || !user.otpExpiresAt) {
    const error = new Error('No OTP requested. Please request a new OTP.');
    error.statusCode = 400;
    throw error;
  }

  // Check max attempts
  if (user.otpAttempts >= MAX_OTP_ATTEMPTS) {
    const error = new Error('Too many failed attempts. Please request a new OTP.');
    error.statusCode = 429;
    throw error;
  }

  // Check OTP expiry
  if (new Date() > user.otpExpiresAt) {
    await User.update({ otp: null, otpExpiresAt: null }, { where: { id: user.id, otp: user.otp } });
    const error = new Error('OTP has expired. Please request a new one.');
    error.statusCode = 410;
    throw error;
  }

  // A static test OTP ends when the static OTP is switched off, no longer covers this number or its code
  // changed: say so without using up a try, and drop it
  const isStatic = smsService.isStaticStored(user.otp);
  if (isStatic && !(await smsService.staticStillValid(cleanPhone, user.otp))) {
    await User.update({ otp: null, otpExpiresAt: null }, { where: { id: user.id, otp: user.otp } });
    await authAudit(meta, { userId: user.id, phone: cleanPhone, action: 'otp_verify', outcome: 'expired', provider: 'static' });
    throw httpError(410, 'This OTP is no longer valid. Please request a new OTP.');
  }

  // Count this attempt atomically before checking the code, so parallel guesses can't all read the same
  // count and slip past the limit (the row must still hold this OTP and have attempts left)
  const [reserved, rows] = await User.update(
    { otpAttempts: sequelize.literal('otp_attempts + 1') },
    { where: { id: user.id, otp: user.otp, otpAttempts: { [Op.lt]: MAX_OTP_ATTEMPTS } }, returning: true },
  );
  if (!reserved) {
    throw httpError(429, 'Too many failed attempts. Please request a new OTP.');
  }
  const attemptsUsed = rows[0].otpAttempts;

  // A static code also takes one of the tries shared by all numbers (it switches itself off when they run out)
  let staticTry = null;
  if (isStatic) {
    staticTry = await otpSettings.reserveStaticTry({ userId: user.id, phoneMasked: smsService.maskPhone(cleanPhone), ip: meta?.ip ? String(meta.ip).slice(0, 64) : null });
    if (!staticTry) throw httpError(410, 'This OTP is no longer valid. Please request a new OTP.');
  }

  // Verify OTP (against the stored hash, or with Twilio Verify)
  let matches;
  try {
    matches = await smsService.verifyStoredOtp(cleanPhone, String(otp), user.otp);
  } catch (error) {
    if (staticTry) await otpSettings.releaseStaticTry(staticTry);
    throw error;
  }
  if (staticTry) {
    const switchedOff = await otpSettings.settleStaticTry(staticTry, matches);
    // Switched off (or changed) while this code was checked: it no longer signs in
    if (switchedOff || (matches && !(await smsService.staticStillValid(cleanPhone, user.otp)))) {
      throw httpError(410, 'This OTP is no longer valid. Please request a new OTP.');
    }
  }
  if (!matches) {
    if (!staticTry) await authAudit(meta, { userId: user.id, phone: cleanPhone, action: 'otp_verify', outcome: 'invalid' });
    const remainingAttempts = Math.max(0, MAX_OTP_ATTEMPTS - attemptsUsed);
    const error = new Error(`Invalid OTP. ${remainingAttempts} attempts remaining.`);
    error.statusCode = 401;
    throw error;
  }

  // OTP verified - use it up atomically (two requests with the right code can't both sign in)
  const isFirstLogin = !user.isVerified;
  const lastLoginAt = new Date();
  const [consumed] = await User.update(
    { otp: null, otpExpiresAt: null, otpAttempts: 0, isVerified: true, lastLoginAt },
    { where: { id: user.id, otp: user.otp } },
  );
  if (!consumed) {
    throw httpError(400, 'This OTP has already been used. Please request a new one.');
  }
  await authAudit(meta, { userId: user.id, phone: cleanPhone, action: 'otp_verify', outcome: 'verified' });
  user.set({ otp: null, otpExpiresAt: null, otpAttempts: 0, isVerified: true, lastLoginAt });

  // Generate tokens
  const token = generateToken({ id: user.id, role: user.role, phone: user.phone });
  const refreshToken = generateRefreshToken({ id: user.id });

  return {
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      countryCode: user.countryCode,
      email: user.email,
      role: user.role,
      avatar: user.avatar,
      isProfileComplete: user.isProfileComplete,
      isVerified: user.isVerified,
    },
    token,
    refreshToken,
    isNewUser: isFirstLogin,
  };
};

/**
 * Resend OTP (same as sendOtp but with explicit intent)
 */
const resendOtp = async ({ phone, countryCode = '+91' }, audienceName = 'customer', meta = {}) => {
  return sendOtp({ phone, countryCode }, audienceName, meta);
};

/**
 * Refresh access token
 */
const refreshAccessToken = async (refreshToken) => {
  const { verifyRefreshToken } = require('../config/jwt');
  try {
    const decoded = verifyRefreshToken(refreshToken);
    const user = await User.findByPk(decoded.id);
    if (!user || !user.isActive) {
      const error = new Error('User not found or inactive');
      error.statusCode = 401;
      throw error;
    }
    // A branch user (manager, counter or workshop staff) gets a new token only while linked to an active store,
    // the same rule as the store panel's sign-in and every request (auth.middleware)
    if (isBranchRole(user.role)) {
      const store = user.locationId ? await Location.findByPk(user.locationId, { attributes: ['id', 'isActive'] }) : null;
      if (!store?.isActive) {
        const error = new Error('Your location is not active');
        error.statusCode = 401;
        throw error;
      }
    }
    const token = generateToken({ id: user.id, role: user.role, phone: user.phone });
    return { token };
  } catch (err) {
    const error = new Error('Invalid or expired refresh token');
    error.statusCode = 401;
    throw error;
  }
};

/**
 * Logout - clear device token
 */
const logout = async (userId) => {
  const user = await User.findByPk(userId);
  if (user) {
    user.deviceToken = null;
    await user.save();
  }
  return { message: 'Logged out successfully' };
};

module.exports = { sendOtp, verifyOtp, resendOtp, refreshAccessToken, logout, normalisePhone };
