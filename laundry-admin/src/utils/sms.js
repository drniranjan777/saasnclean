// SMS length and credits, matching the server (laundry-backend/src/services/yourbulksms.service.js)

// GSM 03.38 basic set + extension table; anything else makes the SMS Unicode
const GSM7 = new Set(Array.from('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€'));
const GSM7_EXTENSION = new Set(Array.from('^{}\\[~]|€'));

// DLT variables ({#var#}, {#num#}, …) and {otp}: exactly one is filled with the OTP
const PLACEHOLDERS = /\{#[a-z]+#\}|\{otp\}/gi;

/** { length, unicode, parts, limit }: plain text fits 160 in one SMS (153 a part), Unicode 70 (67 a part) */
export const smsParts = (text) => {
  const chars = Array.from(String(text || ''));
  const unicode = chars.some(c => !GSM7.has(c));
  const length = unicode ? String(text || '').length : chars.reduce((n, c) => n + (GSM7_EXTENSION.has(c) ? 2 : 1), 0);
  const [single, multi] = unicode ? [70, 67] : [160, 153];
  return { length, unicode, parts: length <= single ? 1 : Math.ceil(length / multi), limit: single };
};

/** The message an OTP template produces with a sample code, and what's wrong with the template (or null) */
export const previewOtpMessage = (template, code = '1234') => {
  const text = String(template || '');
  const count = (text.match(PLACEHOLDERS) || []).length;
  const problem = !text.trim() ? null
    : count === 0 ? 'Add {#var#} (or {#num#}) where the OTP goes'
      : count > 1 ? `${count} variables: keep one for the OTP and type the fixed values in place of the others`
        : null;
  return { message: text.replace(/\{#[a-z]+#\}|\{otp\}/i, code), problem };
};

// Fired after the OTP settings change, so the static-OTP banner refreshes at once
export const OTP_SETTINGS_CHANGED = 'otp-settings-changed';

/** Codes anyone would try first (as the server judges them): 0000, 1234, 4321, 1212, 1122 */
export const easyCode = (code) => {
  const s = String(code || '');
  if (!/^\d{4}$/.test(s)) return false;
  const d = Array.from(s).map(Number);
  const step = d[1] - d[0];
  const run = Math.abs(step) === 1 && d.every((x, i) => i === 0 || x - d[i - 1] === step);
  return /^(\d)\1{3}$/.test(s) || run || /^(\d\d)\1$/.test(s) || /^(\d)\1(\d)\2$/.test(s);
};

/** A random 4-digit code that isn't easy to guess */
export const randomCode = () => {
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const code = String(buf[0] % 10000).padStart(4, '0');
    if (!easyCode(code)) return code;
  }
};
