import { country, ltr } from '../i18n';

/**
 * Phone numbers of the store's country, kept as people there write them: 9876543210 in India, 501234567 in the UAE
 * (without +971 or the 0 in front). The server does the same (laundry-backend/src/utils/phone.js).
 */
const { dial, digits, groups, trunk } = country.phone;
const INDIA = country.code === 'IN' && dial === '91';
const MOBILE = new RegExp(`^${country.phone.mobile}$`);

export const PHONE_DIGITS = digits;
/** What a number looks like, for a hint or an empty box */
export const PHONE_EXAMPLE = country.phone.example || '9876543210';

const national = (text) => {
  const typed = String(text || '').trim();
  let d = typed.replace(/\D/g, '');
  const abroad = typed.startsWith('+') || d.startsWith('00');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith(dial) && (abroad || d.length > digits)) d = d.slice(dial.length);
  if (trunk && d.startsWith(trunk)) d = d.slice(trunk.length);
  return d;
};

/** The digits of a phone number, without the country code or a leading 0 */
export const allDigits = (text) => {
  if (!INDIA) return national(text);
  const d = String(text || '').replace(/\D/g, '');
  return /^(91\d{10}|0\d{10})$/.test(d) ? d.slice(-10) : d;
};
/** What may stay in a phone box: a pasted +91…, +971… or 0… number loses its prefix */
export const phoneDigits = (text) => allDigits(text).slice(0, digits);

/** The mobile in a phone, or '' */
export const mobileDigits = (phone) => {
  if (!INDIA) { const d = national(phone); return d.length === digits ? d : ''; }
  const d = String(phone || '').replace(/\D/g, '');
  const ten = d.length > 10 && (d.startsWith('91') || d.startsWith('0')) ? d.slice(-10) : d;
  return ten.length === 10 ? ten : '';
};

const spaced = (d) => { let at = 0; return `+${dial} ${groups.map((n) => d.slice(at, at += n)).join(' ')}`; };
/** +91 98765 43210, +971 50 123 4567 (or the phone as stored when it isn't a whole number) */
export const formatPhone = (phone) => { const m = mobileDigits(phone); return m ? ltr(spaced(m)) : (phone || ''); };
/** The same with only its last part to be seen */
const LAST = INDIA ? 5 : 4;
export const lastDigits = (phone) => phone.slice(-LAST);
export const maskPhone = (phone) => ltr(`+${dial} ${'•'.repeat(digits - LAST)} ${lastDigits(phone)}`);

export const telLink = (mobile) => `tel:+${dial}${mobile}`;
export const waNumber = (mobile) => `${dial}${mobile}`;

/** A mobile number that can sign in */
export const isMobile = (phone) => MOBILE.test(phone);
/** A phone the counter takes: any 10 digits in India, as always; elsewhere a mobile number */
export const isCounterPhone = (phone) => (INDIA ? /^\d{10}$/.test(phone) : isMobile(phone));
export const MOBILE_NEEDED = INDIA ? 'Enter a valid 10-digit mobile number' : `Enter a valid mobile number, like ${PHONE_EXAMPLE}`;
export const COUNTER_NEEDED = INDIA ? 'Enter a 10-digit phone number' : MOBILE_NEEDED;
