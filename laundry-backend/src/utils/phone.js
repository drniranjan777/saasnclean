const { PHONE, IN_INDIA } = require('../config/store-country');

/**
 * Phone numbers of the store's country. They are kept as people there write them, without the country code or the 0
 * dialled in front: 9876543210 in India, 501234567 in the UAE.
 */
const { dial, digits, trunk, groups, example } = PHONE;
const MOBILE = new RegExp(`^${PHONE.mobile}$`);

/** The number as it is kept, from any way of writing it. India: the last 10 digits, as always. */
const normalisePhone = (phone = '') => {
  const raw = String(phone ?? '').trim();
  let d = raw.replace(/\D/g, '');
  if (IN_INDIA) return d.slice(-10);
  const abroad = raw.startsWith('+') || d.startsWith('00');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith(dial) && (abroad || d.length > digits)) d = d.slice(dial.length);
  if (trunk && d.startsWith(trunk)) d = d.slice(trunk.length);
  return d;
};

const isMobile = (phone) => MOBILE.test(phone);

/** Typed at sign-in: a mobile number with or without its country code */
const isMobileInput = (value) => (IN_INDIA ? /^(\+91)?[6-9]\d{9}$/.test(value) : isMobile(normalisePhone(value)));

/** The digits to look for in the numbers kept, from a whole or part of a number */
const searchDigits = (text) => {
  const all = String(text ?? '').replace(/\D/g, '');
  const kept = normalisePhone(text);
  return kept || all;
};

/** '+91 98765 43210', '+971 50 123 4567'; as it is kept when it isn't a whole number */
const formatPhone = (phone) => {
  const d = normalisePhone(phone);
  if (d.length !== digits) return phone || '';
  let at = 0;
  return [`+${dial}`, ...groups.map((n) => d.slice(at, at += n))].join(' ');
};

/** +971501234567, for the SMS providers */
const toE164 = (phone) => `+${dial}${normalisePhone(phone)}`;

const MOBILE_NEEDED = IN_INDIA ? 'Enter a valid 10-digit mobile number' : `Enter a valid mobile number, like ${example}`;

module.exports = { DIAL: `+${dial}`, DIGITS: digits, MOBILE_NEEDED, normalisePhone, isMobile, isMobileInput, searchDigits, formatPhone, toE164 };
