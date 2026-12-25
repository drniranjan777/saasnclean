const { TIME_ZONE } = require('../config/store-time');
const { Op } = require('sequelize');
const env = require('../config/env');
const { PHONE } = require('../config/store-country');
const User = require('../models/user.model');
const { AuthAuditLog } = require('../models/billing.model');
const { sendSuccess, sendError } = require('../utils/response');
const { audit } = require('../services/audit.service');
const otpSettings = require('../services/otp-settings.service');
const integrations = require('../services/integration.service');
const storeSms = require('../services/store-sms.service');

/**
 * Super Admin → OTP & SMS: the static test OTP, the paid-SMS limits, and which provider delivers OTPs now.
 * Admin-only routes (role 'admin'); branch managers can't read or change them.
 */

/** Who delivers OTP codes right now (for numbers the static OTP doesn't cover) */
const deliveryNow = () => {
  if (storeSms.central()) return { provider: 'nclean', source: null };
  if (integrations.activeTwilio()) return { provider: 'twilio', source: 'admin' };
  if (integrations.activeBulkSms()) return { provider: 'bulksms', source: integrations.bulkSmsSource() };
  if (integrations.activeInfobip()) return { provider: 'infobip', source: 'admin' };
  return env.NODE_ENV === 'production' ? { provider: 'none', source: null } : { provider: 'console', source: null };
};

const countSince = (ms, provider, action = 'otp_send', outcome = 'sent') => AuthAuditLog.count({
  where: { action, outcome, provider, created_at: { [Op.gte]: new Date(Date.now() - ms) } },
});

const HOUR = 60 * 60 * 1000;

const settingsView = async () => {
  const { row, settings } = await otpSettings.loadSettings();
  const [smsLastHour, smsLast24h, staticLast24h, staticWrong24h, inForce, updatedBy] = await Promise.all([
    countSince(HOUR, integrations.PAID_SMS),
    countSince(24 * HOUR, integrations.PAID_SMS),
    countSince(24 * HOUR, 'static'),
    countSince(24 * HOUR, 'static', 'otp_verify', 'invalid'),
    otpSettings.smsLimits(),
    row?.updatedBy ? User.findByPk(row.updatedBy, { attributes: ['name', 'email'] }) : null,
  ]);
  return {
    staticOtp: { ...settings.staticOtp, active: otpSettings.staticOtpActive(settings.staticOtp) },
    autoOffHours: otpSettings.AUTO_OFF_HOURS,
    maxStaticPhones: otpSettings.MAX_STATIC_PHONES,
    wrongCodeLimit: otpSettings.WRONG_CODE_LIMIT,
    limits: { ...settings.limits, inForce, serverDefault: { hourly: env.SMS_HOURLY_LIMIT, daily: env.SMS_DAILY_LIMIT } },
    usage: { smsLastHour, smsLast24h, staticLast24h, staticWrong24h },
    delivery: deliveryNow(),
    // On our own server: the SMS sent for every store, and what sends them by country (null: nothing is switched on)
    ...(integrations.ALL_COUNTRIES && { stores: await storeSms.usage(), providers: { IN: integrations.smsFor('IN').provider, abroad: integrations.smsFor('AE').provider } }),
    phone: PHONE, // what a number looks like in the store's country
    updatedAt: otpSettings.updatedAtOf(row),
    updatedBy: updatedBy ? (updatedBy.name || updatedBy.email || null) : null,
  };
};

/** GET /superadmin/otp-settings */
const getOtpSettings = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'OTP settings', await settingsView());
  } catch (error) {
    next(error);
  }
};

/** PUT /superadmin/otp-settings { staticOtp?: { enabled, code, scope, phones, autoOffHours }, limits?: { hourly, daily } } */
const saveOtpSettings = async (req, res, next) => {
  if (storeSms.central() && req.body?.limits !== undefined) return sendError(res, 422, 'The SMS limits are set in NClean’s own Super Admin');
  try {
    const { before, after } = await otpSettings.saveOtpSettings(req.body || {}, req.user.id);
    await audit(req, { action: 'otp.settings.update', entity: 'otp_settings', entityId: otpSettings.ROW, before: otpSettings.auditView(before), after: otpSettings.auditView(after, before) });
    const s = after.staticOtp;
    let message = 'Saved';
    if (req.body?.staticOtp !== undefined) {
      message = s.enabled
        ? `Static OTP ${s.code} is ON for ${s.scope === 'all' ? 'every number' : `${s.phones.length} test number${s.phones.length === 1 ? '' : 's'}`}${s.expiresAt ? `, until ${new Date(s.expiresAt).toLocaleString('en-IN', { timeZone: TIME_ZONE })}` : ''}. No SMS is sent to ${s.scope === 'all' ? 'anyone' : 'those numbers'} while it is on.`
        : 'Static OTP is OFF. Codes it already issued no longer work.';
    }
    return sendSuccess(res, 200, message, await settingsView());
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

module.exports = { getOtpSettings, saveOtpSettings };
