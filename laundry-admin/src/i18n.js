import { createElement, Fragment } from 'react';

/**
 * Language, currency, clock and direction of the panel, read once when it opens (changing one reloads the page).
 *
 * Pages are written in plain English with ₹. At build time i18n/transform.js wraps their texts in the functions here;
 * only people who chose Arabic load the dictionary. The Super Admin panel is English only.
 */
const SUPER = window.location.pathname.startsWith('/superadmin');
const LANGUAGE_KEY = 'admin_language';
const COUNTRY_KEY = SUPER ? 'superadmin_country' : 'admin_country';
const INDIA = {
  code: 'IN', currency: 'INR', symbol: '₹', arabic: false, timeZone: 'Asia/Kolkata', utcOffset: '+05:30',
  // Phone numbers, tax and places (laundry-backend/src/config/countries.js); regions: a country without pincodes
  phone: { dial: '91', digits: 10, mobile: '[6-9]\\d{9}', groups: [5, 5] }, tax: { name: 'GST', id: 'GSTIN', rate: 18, split: true }, regions: null,
};

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage may be blocked */ } };

/** The store's country as the server last told it; India until then */
export const country = (() => { try { return { ...INDIA, ...JSON.parse(read(COUNTRY_KEY) || '{}') }; } catch { return INDIA; } })();
export const isArabic = !SUPER && read(LANGUAGE_KEY) === 'ar';
/** Phones and amounts keep their own left-to-right order inside an Arabic line */
export const ltr = (text) => (isArabic ? `\u2066${text}\u2069` : text);
/** The store's own words (garments, notes) keep the order of their own language */
export const own = (text) => (isArabic && text ? `\u2068${text}\u2069` : text);
/** The store's items and services that have a name in Arabic: { name: Arabic name }, as the server last told them */
const NAMES_KEY = 'admin_catalogue_names';
let names = (() => { try { return SUPER ? {} : JSON.parse(read(NAMES_KEY) || '{}') || {}; } catch { return {}; } })();
export const arabicName = (name) => (typeof name === 'string' && Object.hasOwn(names, name.trim()) ? names[name.trim()] : null);
/** An item's or service's name to show in the panel's language. Only to show: what is saved or sent keeps the name itself. */
export const named = (name) => (isArabic && arabicName(name)) || name;
/** opening: the panel was just opened, so a page already drawn with older names may be loaded again */
export const learnNames = (list, opening) => {
  const value = JSON.stringify(Object.fromEntries(Array.isArray(list) ? list : []));
  if (value === JSON.stringify(names)) return;
  names = JSON.parse(value);
  write(NAMES_KEY, value);
  if (isArabic && opening && read(NAMES_KEY) === value) window.location.reload();
};
/** UPI is India's own; other countries' counters don't offer it */
export const hasUpi = country.code === 'IN';
export const _tz = country.timeZone;
export const _off = country.utcOffset;
/** Dates and numbers: Arabic month names with the digits everyone uses at the counter, and our own calendar */
export const _loc = isArabic ? 'ar-AE-u-ca-gregory-nu-latn' : country.code === 'IN' ? 'en-IN' : 'en-GB';

export const setLanguage = (language) => { write(LANGUAGE_KEY, language); window.location.reload(); };

/** Keep what the server says about the country. Reloads (once) when the page was opened with something else. */
export const learnCountry = (c) => {
  if (!c?.code) return;
  const next = { code: c.code, currency: c.currency, symbol: c.symbol, arabic: !!c.arabic, timeZone: c.timeZone, utcOffset: c.utcOffset };
  for (const k of ['phone', 'tax', 'regions']) next[k] = c[k] || INDIA[k]; // a server from before these is an Indian one
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const stale = ['code', 'symbol', 'timeZone', 'utcOffset', 'phone', 'tax', 'regions'].some((k) => !same(next[k], country[k]));
  const value = JSON.stringify(next);
  const known = read(COUNTRY_KEY) === value;
  write(COUNTRY_KEY, value);
  if (isArabic && !next.arabic) { setLanguage('en'); return; } // Arabic was switched off for this store
  if (stale && !known && read(COUNTRY_KEY) === value) window.location.reload();
};

// ===== Texts =====

let words = null;
let patterns = null;
/** Run before any page's code: texts are looked up as the pages load */
export const loadLanguage = async () => {
  document.documentElement.lang = isArabic ? 'ar' : 'en';
  document.documentElement.dir = isArabic ? 'rtl' : 'ltr';
  if (isArabic) words = (await import('virtual:arabic')).default;
};

// Texts are written with ₹, GST and GSTIN; a store elsewhere reads its own currency and tax (VAT and TRN in the UAE)
const { tax } = country;
const TAX_WORDS = tax.name === 'GST' ? null
  : isArabic ? [[/(ضريبة )?\bGST\b/g, 'ضريبة القيمة المضافة'], [/\bGSTIN\b/g, `رقم التسجيل الضريبي (${tax.id})`]]
    : [[/\bGST\b/g, tax.name], [/\bGSTIN\b/g, tax.id]];
const taxWords = (text) => (TAX_WORDS && text.includes('GST') ? TAX_WORDS.reduce((t, [from, to]) => t.replace(from, to), text) : text);
const money = (text) => taxWords(country.symbol === '₹' || !text.includes('₹') ? text : text.split('₹').join(country.symbol));
/** A server's text as it is in the dictionary: with ₹ and GST again */
const asWritten = (text) => {
  let out = country.symbol === '₹' ? text : text.split(country.symbol).join('₹');
  if (TAX_WORDS) out = out.replace(new RegExp(`\\b${tax.name}\\b`, 'g'), 'GST').replace(new RegExp(`\\b${tax.id}\\b`, 'g'), 'GSTIN');
  return out;
};
const lookup = (text) => {
  if (!words) return text;
  const known = text.trim();
  const arabic = Object.hasOwn(words, known) ? words[known] : undefined;
  return arabic === undefined ? text : text.replace(known, () => arabic.replace(/#\{\d+\}/g, (m) => `\u2066${m}\u2069`) + (known.endsWith('#') ? '\u00a0' : '')); // an order's # stays before its number
};

/** A text, with {0}, {1}… filled in */
export const _t = (text, values) => {
  const out = money(lookup(text));
  return values ? out.replace(/\{(\d+)\}/g, (m, i) => (i < values.length ? String(values[i]) : m)) : out;
};

/** The same between JSX tags, where a value may also be an element */
export const _tx = (text, values) => {
  const out = money(lookup(text));
  const plain = (v) => v === null || v === undefined || typeof v !== 'object';
  if (values.every(plain)) return out.replace(/\{(\d+)\}/g, (m, i) => { const v = values[i]; return v === null || v === undefined || typeof v === 'boolean' ? '' : String(v); });
  return createElement(Fragment, null, ...out.split(/(\{\d+\})/).filter((x) => x !== '').map((x) => { const m = x.match(/^\{(\d+)\}$/); return m ? values[m[1]] : x; }));
};

/** A message made by the server: a known one, or one that fits a known text with values in it ("Order {0} billed") */
export const tServer = (said) => {
  if (!words || typeof said !== 'string' || !said) return said;
  if (arabicName(said)) return arabicName(said); // an item in a message
  const message = asWritten(said);
  if (Object.hasOwn(words, message.trim())) return money(lookup(message));
  if (!patterns) {
    const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    patterns = Object.keys(words).filter((k) => /\{\d+\}/.test(k) && k.replace(/\{\d+\}/g, '').trim().length > 5)
      .map((k) => ({ order: [...k.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])), size: k.replace(/\{\d+\}/g, '').length, re: new RegExp(`^${k.split(/\{\d+\}/).map(escape).join('([\\s\\S]*?)')}$`), arabic: words[k] }))
      .sort((a, b) => b.size - a.size);
  }
  for (const p of patterns) {
    const m = message.match(p.re);
    if (m) {
      const values = [];
      p.order.forEach((n, i) => { values[n] = money(tServer(m[i + 1])); }); // a value may be a known text itself
      return money(p.arabic).replace(/\{(\d+)\}/g, (x, i) => values[i] ?? '');
    }
  }
  return said;
};

// one, two, 3 to 10, more (and 0)
const NOUNS = {
  item: ['صنف واحد', 'صنفان', 'أصناف', 'صنفًا'], garment: ['قطعة واحدة', 'قطعتان', 'قطع', 'قطعة'],
  tag: ['بطاقة واحدة', 'بطاقتان', 'بطاقات', 'بطاقة'], bill: ['فاتورة واحدة', 'فاتورتان', 'فواتير', 'فاتورة'],
  order: ['طلب واحد', 'طلبان', 'طلبات', 'طلبًا'], digit: ['رقم واحد', 'رقمان', 'أرقام', 'رقمًا'],
};
/** "1 garment", "3 garments" */
export const countOf = (n, word) => {
  const forms = isArabic && NOUNS[word];
  if (!forms) return `${n} ${word}${n === 1 ? '' : 's'}`;
  if (n === 1 || n === 2) return forms[n - 1];
  const rest = n % 100;
  return `${n} ${rest >= 3 && rest <= 10 ? forms[2] : forms[3]}`;
};

/** A report from the server: its titles, labels and notes (not the names of customers or items) */
const REPORT_TEXT = new Set(['title', 'label', 'description', 'hint', 'note', 'empty', 'name', 'unit', 'subtitle', 'sub', 'text', 'emptyText', 'caption']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PERIOD = new RegExp(`^(?:(\\d{1,2}) )?(${MONTHS.join('|')})(?: (\\d{4}))?$`);
/** "3 Dec", "3 Dec 2026" and "Dec 2026" under a chart or in a table */
const periodLabel = ([, day, month, year]) => new Date(Date.UTC(Number(year) || 2000, MONTHS.indexOf(month), Number(day) || 1))
  .toLocaleDateString(_loc, { timeZone: 'UTC', month: 'short', ...(day && { day: 'numeric' }), ...(year && { year: 'numeric' }) });
export const tReport = (value, key) => {
  if (!words) return value;
  if (typeof value === 'string') {
    const period = value.match(PERIOD);
    if (period && (period[1] || period[3])) return periodLabel(period);
    if (REPORT_TEXT.has(key) || key === 'notes') return tServer(value);
    if (!['key', 'id', 'type'].includes(key) && arabicName(value)) return arabicName(value);
    // A cell such as a status or "Walk-in"; codes (lower case) and ids stay
    const written = asWritten(value);
    return /^[A-Z]/.test(value) && Object.hasOwn(words, written) && !['key', 'id', 'type'].includes(key) ? money(lookup(written)) : value;
  }
  if (Array.isArray(value)) return value.map((v) => tReport(v, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tReport(v, k)]));
  return value;
};
