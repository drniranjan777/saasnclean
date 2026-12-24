const { templateProblem, renderOtpMessage, bulkSmsError: smsError } = require('./yourbulksms.service');

/**
 * Infobip SMS over its HTTP API, for stores outside India (YourBulkSMS needs an Indian DLT template). As with
 * YourBulkSMS we make the code ourselves and keep only its hash; this module sends the text. The sender ID and the
 * text must be registered with Infobip for the country before its networks deliver them.
 */
const TIMEOUT_MS = 15000; // the apps wait 20 s for the API
const DEFAULT_TEMPLATE = 'Your verification code is {otp}';
const UNAVAILABLE = 'OTP service is not available right now. Please try again later.';

// Each account has its own address, like abc123.api.infobip.com. The API key is only ever sent to Infobip.
const HOST = /^[a-z0-9-]+\.api(-[a-z0-9]+)?\.infobip\.com$/i;
const hostOf = (baseUrl) => String(baseUrl || '').trim().replace(/^https:\/\//i, '').replace(/\/+$/, '');

/** Names of the settings a send still needs (empty when complete) */
const missingSettings = (creds) => [
  !creds?.apiKey && 'API key',
  !HOST.test(hostOf(creds?.baseUrl)) && 'the account address (like abc123.api.infobip.com)',
  !creds?.senderId && 'sender ID',
  templateProblem(creds?.messageTemplate || DEFAULT_TEMPLATE) && 'a valid message text',
].filter(Boolean);

// Groups of a message's status: 1 waiting to be sent on, 3 delivered; the others mean it won't arrive
const ACCEPTED = [1, 3];

/** What a reply means: { ok, messageId } or { ok: false, error } */
const classifyReply = (status, data) => {
  const message = data?.messages?.[0];
  if (status < 300 && message) {
    const { groupId, groupName, description } = message.status || {};
    if (groupId === undefined || ACCEPTED.includes(Number(groupId))) return { ok: true, messageId: String(message.messageId || '') };
    const detail = `Infobip did not accept the SMS: ${groupName || groupId}${description ? ` (${description})` : ''}`;
    return { ok: false, error: smsError(502, 'Could not send the OTP. Please try again later.', detail) };
  }
  const old = data?.requestError?.serviceException;
  const reason = data?.description || old?.text || data?.errorCode || old?.messageId || 'unknown reply';
  return { ok: false, error: smsError(502, UNAVAILABLE, `Infobip error ${status}: ${String(reason).slice(0, 160)}`) };
};

/** Send the OTP; phone is a full number (+971501234567). Resolves like yourbulksms.service sendSms. */
const sendOtp = async (creds, phone, otp) => {
  const missing = missingSettings(creds);
  if (missing.length) throw smsError(503, UNAVAILABLE, `Missing ${missing.join(', ')}`);
  let response;
  try {
    response = await fetch(`https://${hostOf(creds.baseUrl)}/sms/3/messages`, {
      method: 'POST',
      headers: { Authorization: `App ${creds.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        messages: [{ sender: creds.senderId, destinations: [{ to: phone.replace(/\D/g, '') }], content: { text: renderOtpMessage(creds.messageTemplate || DEFAULT_TEMPLATE, otp) } }],
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error.name === 'TimeoutError') throw Object.assign(smsError(504, 'The SMS provider is slow. Please try again.', `No reply from Infobip within ${TIMEOUT_MS / 1000} s`), { timedOut: true });
    throw smsError(502, 'Could not reach the SMS provider. Please try again.', 'Could not reach Infobip (network error)');
  }
  const result = classifyReply(response.status, await response.json().catch(() => null));
  if (!result.ok) throw result.error;
  return { messageId: result.messageId, recognised: true };
};

module.exports = { DEFAULT_TEMPLATE, missingSettings, classifyReply, sendOtp };
