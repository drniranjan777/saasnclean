/**
 * Twilio Verify over its REST API (no SDK). Twilio generates, sends, expires and rate-limits the codes; we
 * never see or store them. Set the Verify service's code length to 4 to match the apps' 4-box OTP screen.
 */
const { IN_INDIA } = require('../config/store-country');
const { DIAL, normalisePhone } = require('../utils/phone');

const VERIFY_API = 'https://verify.twilio.com/v2';

const twilioError = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, providerCode: code });

/** +91XXXXXXXXXX from a 10-digit Indian number, +971XXXXXXXXX from a UAE one (or any number already in + form) */
const toE164 = (phone, defaultCountryCode = DIAL) => {
  const raw = String(phone || '').trim();
  if (raw.startsWith('+')) return `+${raw.replace(/\D/g, '')}`;
  if (!IN_INDIA) return `+${String(defaultCountryCode || DIAL).replace(/\D/g, '')}${normalisePhone(raw)}`;
  const digits = raw.replace(/\D/g, '');
  const cc = String(defaultCountryCode || '+91').replace(/\D/g, '');
  if (digits.length === 10) return `+${cc}${digits}`;
  if (digits.startsWith(cc) && digits.length === cc.length + 10) return `+${digits}`;
  return `+${digits}`;
};

const call = async (creds, path, form) => {
  if (!creds?.accountSid || !creds?.authToken || !creds?.verifyServiceSid) throw twilioError(503, 'SMS verification is not configured');
  let response;
  try {
    response = await fetch(`${VERIFY_API}/Services/${encodeURIComponent(creds.verifyServiceSid)}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
    });
  } catch (error) {
    throw twilioError(502, 'Could not reach the SMS provider. Please try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Map Twilio errors to messages that don't reveal account details
    const code = data.code;
    if (response.status === 404) throw twilioError(410, 'OTP has expired. Please request a new one.', code);
    if (code === 60200 || code === 21211 || code === 21614) throw twilioError(422, 'Please enter a valid mobile number', code);
    if (code === 60202) throw twilioError(429, 'Too many failed attempts. Please request a new OTP.', code);
    if (code === 60203 || response.status === 429) throw twilioError(429, 'Too many OTP requests. Please try again later.', code);
    if (response.status === 401 || code === 20003) throw twilioError(502, 'The SMS provider rejected the credentials', code);
    throw twilioError(502, 'The SMS provider could not process the request', code);
  }
  return data;
};

/** Send a verification code by SMS; returns Twilio's status ('pending') */
const startVerification = async (creds, phone) => {
  const data = await call(creds, '/Verifications', { To: toE164(phone, creds.defaultCountryCode), Channel: 'sms' });
  return data.status;
};

/** true when the code is approved for this number */
const checkVerification = async (creds, phone, code) => {
  const data = await call(creds, '/VerificationCheck', { To: toE164(phone, creds.defaultCountryCode), Code: String(code) });
  return data.status === 'approved' || data.valid === true;
};

/** Connection test: fetch the Verify service (checks the SID, token and service id without sending an SMS) */
const fetchService = async (creds) => {
  if (!creds?.accountSid || !creds?.authToken || !creds?.verifyServiceSid) throw twilioError(422, 'Enter the Account SID, Auth Token and Verify Service SID');
  let response;
  try {
    response = await fetch(`${VERIFY_API}/Services/${encodeURIComponent(creds.verifyServiceSid)}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString('base64')}` },
    });
  } catch (error) {
    throw twilioError(502, 'Could not reach Twilio');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw twilioError(422, response.status === 401 ? 'Twilio rejected the Account SID or Auth Token' : (response.status === 404 ? 'Verify Service SID not found' : `Twilio error ${data.code || response.status}`));
  return { friendlyName: data.friendly_name, codeLength: data.code_length };
};

module.exports = { toE164, startVerification, checkVerification, fetchService, twilioError };
