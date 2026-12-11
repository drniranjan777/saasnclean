/**
 * YourBulkSMS (and compatible `sendhttp.php` gateways) over plain HTTP, no SDK.
 *
 * Unlike Twilio Verify, this is a plain SMS gateway: it does NOT generate, send-and-check or expire the code.
 * The OTP is generated and verified by sms.service (a keyed hash is stored; the code itself never is); this
 * module only delivers the already-generated code inside a DLT-approved template.
 *
 * India DLT: the sender header, the template id (DLT_TE_ID) and — where the account requires it — the entity /
 * principal-entity id (DLT_PE_ID) are registered on the DLT portal and entered by the admin in Integrations.
 * The message sent MUST match the approved template text exactly except for the variable, so the template is
 * configurable; `{otp}` (or a DLT `{#var#}` placeholder) is replaced with the code.
 */
const DEFAULT_API_URL = 'https://sms.yourbulksms.com/api/sendhttp.php';
const DEFAULT_TEMPLATE = 'Your NClean OTP is {otp}. Valid for 10 minutes. Do not share it with anyone.';

const smsError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** Bare MSISDN with country code and no plus, e.g. 91XXXXXXXXXX (the gateway wants it in this form) */
const toMsisdn = (phone, countryCode = '91') => {
  const cc = String(countryCode || '91').replace(/\D/g, '') || '91';
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `${cc}${digits}`;
  if (digits.startsWith(cc) && digits.length === cc.length + 10) return digits;
  return digits;
};

/** Fill the OTP into the DLT template ({otp} or a {#var#} placeholder) */
const renderMessage = (template, otp) =>
  String(template || DEFAULT_TEMPLATE).replace(/\{otp\}|\{#\s*var\s*#\}/gi, String(otp));

/** Query parameters for the sendhttp.php-style API */
const buildParams = (creds, mobiles, message) => {
  const p = {
    authkey: creds.authKey,
    mobiles,
    message,
    sender: creds.sender,
    route: String(creds.route || '4'),
    country: String(creds.country || '91'),
  };
  if (creds.dltTemplateId) p.DLT_TE_ID = creds.dltTemplateId;
  if (creds.dltEntityId) p.DLT_PE_ID = creds.dltEntityId;
  return p;
};

/** A 200 body that names an error rather than a message id (these gateways return 200 even on failure) */
const looksLikeFailure = (body) =>
  !!body && /\b(error|invalid|failed?|denied|unauthoriz|insufficient|balance|expired|blocked|not\s*found|rejected)\b/i.test(body) && !/\bsuccess\b/i.test(body);

/** Deliver an arbitrary message; returns the gateway's response text (usually a request/message id) */
const sendSms = async (creds, phone, message) => {
  if (!creds?.authKey || !creds?.sender) throw smsError(503, 'SMS sending is not configured');
  const mobiles = toMsisdn(phone, creds.country);
  const url = `${creds.apiUrl || DEFAULT_API_URL}?${new URLSearchParams(buildParams(creds, mobiles, message)).toString()}`;
  let response;
  try {
    response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined });
  } catch (error) {
    throw smsError(502, 'Could not reach the SMS provider. Please try again.');
  }
  const body = (await response.text().catch(() => '')).trim();
  if (!response.ok) {
    throw smsError(502, response.status === 401 || response.status === 403 ? 'The SMS provider rejected the credentials' : `The SMS provider could not process the request (${response.status})`);
  }
  if (looksLikeFailure(body)) throw smsError(502, `SMS provider error: ${body.slice(0, 160)}`);
  return { ok: true, response: body.slice(0, 200) };
};

/** Deliver an OTP inside the configured DLT template */
const sendOtpSms = (creds, phone, otp) => sendSms(creds, phone, renderMessage(creds.messageTemplate, otp));

/** Config-only check (no SMS sent): the required DLT fields are present and plausible */
const validateConfig = (creds) => {
  const missing = [];
  if (!creds.authKey) missing.push('Auth key');
  if (!creds.sender) missing.push('Sender ID / header');
  if (!creds.dltTemplateId) missing.push('DLT template ID');
  if (missing.length) throw smsError(422, `Enter: ${missing.join(', ')}`);
  if (!/^[A-Za-z0-9]{3,11}$/.test(creds.sender)) throw smsError(422, 'Sender ID should be the approved 3–11 character header (usually 6 letters)');
  if (!/\{otp\}|\{#\s*var\s*#\}/i.test(creds.messageTemplate || DEFAULT_TEMPLATE)) throw smsError(422, 'The message template must contain {otp} (or a {#var#} placeholder) for the code');
  return { ok: true };
};

module.exports = { DEFAULT_API_URL, DEFAULT_TEMPLATE, toMsisdn, renderMessage, buildParams, looksLikeFailure, sendSms, sendOtpSms, validateConfig, smsError };
