/**
 * YourBulkSMS (control.yourbulksms.com) over its HTTP API. We generate the OTP ourselves (sms.service.js keeps
 * only a hash) and this module just delivers the text through a DLT-registered template.
 *
 * The provider only listens on plain HTTP (port 443 is closed), so the auth key AND the OTP in each message
 * travel unencrypted between this server and the provider. Accepted risk for now: keep the balance modest, turn
 * on the panel's IP allow-list if it has one, and rotate the key if it leaks. Errors come back as JSON with
 * HTTP 200: {"Status":"Failed","Code":"025","Description":"Provide valid Authentic Token Key."}. The exact
 * success reply is not documented, so anything that is not a recognisable error counts as accepted and its body
 * is logged (see classifySendReply).
 */
const DEFAULT_BASE_URL = 'http://control.yourbulksms.com';
const TIMEOUT_MS = 15000; // the apps wait 20 s for the API

// DLT templates mark variables as {#var#} or a typed name ({#num#}, {#numeric#}, {#alphanumeric#}…); {otp} is accepted too
const PLACEHOLDER_SOURCE = '\\{#[a-z]+#\\}|\\{otp\\}';
const OTP_PLACEHOLDER = new RegExp(PLACEHOLDER_SOURCE, 'i');
const OTP_PLACEHOLDERS = new RegExp(PLACEHOLDER_SOURCE, 'gi');

// GSM 03.38 basic set + extension table; anything else makes the SMS Unicode (UCS-2)
const GSM7 = new Set(Array.from('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€'));

const bulkSmsError = (statusCode, message, detail) => Object.assign(new Error(message), { statusCode, providerDetail: detail || message });
const UNAVAILABLE = 'OTP service is not available right now. Please try again later.';

/** 91XXXXXXXXXX (country code + 10 digits, no +) from a 10-digit Indian number or one already prefixed */
const toMsisdn = (phone, countryCode = '91') => {
  const digits = String(phone || '').replace(/\D/g, '');
  const cc = String(countryCode || '91').replace(/\D/g, '') || '91';
  if (digits.length === 10) return `${cc}${digits}`;
  if (digits.startsWith(cc) && digits.length === cc.length + 10) return digits;
  return digits;
};

/** Characters of a text outside the GSM-7 set (they force a Unicode SMS) */
const nonGsmChars = (text) => [...new Set(Array.from(String(text || '')).filter(c => !GSM7.has(c)))];

// GSM-7 extension characters take two of the 160 places
const GSM7_EXTENSION = new Set(Array.from('^{}\\[~]|€'));

/**
 * Length and SMS parts (≈ credits) of a message: plain GSM text fits 160 places in one SMS (153 a part when
 * longer), Unicode text 70 (67 a part).
 */
const smsParts = (text) => {
  const chars = Array.from(String(text || ''));
  const unicode = chars.some(c => !GSM7.has(c));
  // UCS-2 counts UTF-16 units (an emoji takes two places)
  const length = unicode ? String(text || '').length : chars.reduce((n, c) => n + (GSM7_EXTENSION.has(c) ? 2 : 1), 0);
  const [single, multi] = unicode ? [70, 67] : [160, 153];
  return { length, unicode, parts: length <= single ? 1 : Math.ceil(length / multi), limit: single };
};

/**
 * Why a template can't be used, or null when it can: it needs exactly one OTP placeholder. Other DLT variables
 * (an app name, say) must be typed into the text as fixed values, because only the OTP is filled in here.
 */
const templateProblem = (template) => {
  const text = String(template || '');
  if (!text.trim()) return 'Enter the message template';
  const count = (text.match(OTP_PLACEHOLDERS) || []).length;
  if (count === 0) return 'The message template must contain {#var#} (or {#num#}) where the OTP goes';
  if (count > 1) return `The message template has ${count} variables. Keep one variable ({#var#} or {#num#}) only where the OTP goes and type the fixed values (e.g. the app name) in place of the others`;
  return null;
};

/** The OTP message from the approved DLT template text */
const renderOtpMessage = (template, otp) => {
  const problem = templateProblem(template);
  if (problem) throw bulkSmsError(503, UNAVAILABLE, problem);
  return String(template).replace(OTP_PLACEHOLDER, String(otp));
};

const baseUrlOf = (creds) => String(creds?.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');

/** Names of the settings a send still needs (empty when complete) */
const missingSettings = (creds) => [
  !creds?.authKey && 'auth key',
  !creds?.senderId && 'sender ID',
  !creds?.dltTemplateId && 'DLT template ID',
  templateProblem(creds?.messageTemplate) && 'a valid message template',
].filter(Boolean);

const assertConfigured = (creds) => {
  const missing = missingSettings(creds);
  if (missing.length) throw bulkSmsError(503, UNAVAILABLE, `Missing ${missing.join(', ')}`);
};

const get = async (creds, path, params) => {
  const url = `${baseUrlOf(creds)}${path}?${new URLSearchParams(params).toString()}`;
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    // Never include the URL: it carries the auth key (and the OTP)
    if (error.name === 'TimeoutError') throw Object.assign(bulkSmsError(504, 'The SMS provider is slow. Please try again.', `No reply from ${baseUrlOf(creds)} within ${TIMEOUT_MS / 1000} s`), { timedOut: true });
    throw bulkSmsError(502, 'Could not reach the SMS provider. Please try again.', `Could not reach ${baseUrlOf(creds)} (network error)`);
  }
  const text = (await response.text().catch(() => '')).trim();
  let json = null;
  try { json = JSON.parse(text); } catch { /* balance.php and some replies are plain text */ }
  return { status: response.status, text, json };
};

/** Map a failed send to a message the apps may show; the provider's own description stays in providerDetail */
const sendFailure = (code, description) => {
  const detail = `YourBulkSMS error ${code || '?'}: ${description || 'unknown error'}`;
  const d = String(description || '').toLowerCase();
  if (/mobile|number/.test(d)) return bulkSmsError(422, 'Please enter a valid mobile number', detail);
  if (code === '024' || code === '025' || /token|auth/.test(d)) return bulkSmsError(502, UNAVAILABLE, detail);
  return bulkSmsError(502, 'Could not send the OTP. Please try again later.', detail);
};

const ERROR_TEXT = /fail|error|invalid|provide|insufficient|unauthori[sz]ed|denied|blank|not\s+found|expired|blocked|reject|low balance|no balance/i;

/**
 * Decide whether sendhttp.php accepted a message. Only a recognisable error counts as a failure (an SMS the
 * provider accepted but we misread would leave the customer with a code that can't be used); anything else is
 * accepted, and `recognised` says whether the reply looked like a known success shape.
 */
const classifySendReply = ({ status, text, json }) => {
  if (status >= 400) return { ok: false, error: bulkSmsError(502, 'Could not send the OTP. Please try again later.', `YourBulkSMS HTTP ${status}: ${text.slice(0, 120)}`) };
  const body = Array.isArray(json) ? json[0] : json;
  if (body && typeof body === 'object') {
    const state = String(body.Status ?? body.status ?? body.type ?? '').toLowerCase();
    const code = body.Code ?? body.code ?? body.ErrorCode ?? body.errorCode;
    const description = body.Description || body.description || body.message || body.Message || body.ErrorMessage || '';
    // Seen live 2026-12-15: {"Status":"Success","Code":"000","Message-Id":"MTAzMzM4MjA=","Description":"SMS submission has been accepted successfully."}
    const id = body['Message-Id'] || body['Message-ID'] || body['message-id'] || body.MessageId || body.messageId || body.message_id || body.JobId || body.jobId || body.RequestId || body.requestId || body.Data || body.data;
    if (/fail|error|reject|invalid|block|denied|insufficient/.test(state)) return { ok: false, error: sendFailure(code === undefined ? '' : String(code), description || text) };
    if (/success|sent|submit|ok|accept|queue|done/.test(state)) return { ok: true, recognised: true, messageId: String(id || '') };
    if (!state && ERROR_TEXT.test(String(description)) && !/success/i.test(String(description))) return { ok: false, error: sendFailure(code === undefined ? '' : String(code), description) };
    return { ok: true, recognised: false, messageId: String(id || '') };
  }
  if (/^[a-z0-9-]{10,64}$/i.test(text) && /\d/.test(text)) return { ok: true, recognised: true, messageId: text }; // MSG91-style bare request id
  if (!text || (ERROR_TEXT.test(text) && !/success/i.test(text))) return { ok: false, error: sendFailure('', text.slice(0, 200) || 'empty reply') };
  return { ok: true, recognised: false, messageId: '' };
};

/**
 * Send one SMS. Resolves { messageId, recognised, raw } once the provider accepts it (raw is the reply, for the
 * log, when it wasn't a known success shape). Throws (statusCode, message for the apps, providerDetail for the
 * log / admin panel) when it doesn't; a timeout throws with timedOut: true because the SMS may still go out.
 */
const sendSms = async (creds, phone, message) => {
  assertConfigured(creds);
  const params = {
    authkey: creds.authKey,
    mobiles: toMsisdn(phone, creds.countryCode),
    message,
    sender: creds.senderId,
    route: String(creds.route || '2'),
    country: '0', // numbers already carry the country code
    DLT_TE_ID: creds.dltTemplateId,
  };
  // MSG91-style panels need unicode=1 for text outside GSM-7 (the DLT template must be registered as Unicode)
  if (nonGsmChars(message).length) params.unicode = '1';
  const reply = await get(creds, '/api/sendhttp.php', params);
  const result = classifySendReply(reply);
  if (!result.ok) throw result.error;
  return { messageId: result.messageId, recognised: result.recognised, raw: result.recognised ? undefined : reply.text.slice(0, 200) };
};

/** Send the OTP through the DLT template */
const sendOtp = (creds, phone, otp) => {
  assertConfigured(creds);
  return sendSms(creds, phone, renderOtpMessage(creds.messageTemplate, otp));
};

/**
 * Connection test: read the balance for the route (checks the auth key without sending an SMS).
 * Resolves { balance } (a number), throws when the key is rejected.
 */
const fetchBalance = async (creds) => {
  if (!creds?.authKey) throw bulkSmsError(422, 'Enter the auth key');
  const { status, text, json } = await get(creds, '/api/balance.php', { authkey: creds.authKey, route: String(creds.route || '2') });
  if (status >= 400) throw bulkSmsError(502, `YourBulkSMS HTTP ${status}`);
  const match = text.match(/balance\s*:?\s*(-?\d+(?:\.\d+)?)/i);
  if (match) return { balance: Number(match[1]) };
  if (json && (json.Status || json.status)) throw bulkSmsError(422, json.Description || json.description || 'YourBulkSMS rejected the auth key');
  if (/valid token|token key/i.test(text)) throw bulkSmsError(422, 'YourBulkSMS rejected the auth key');
  throw bulkSmsError(502, `Unexpected reply from YourBulkSMS: ${text.slice(0, 120) || 'empty'}`);
};

module.exports = {
  DEFAULT_BASE_URL, OTP_PLACEHOLDER, toMsisdn, nonGsmChars, smsParts, templateProblem, missingSettings, renderOtpMessage,
  classifySendReply, sendSms, sendOtp, fetchBalance, bulkSmsError,
};
