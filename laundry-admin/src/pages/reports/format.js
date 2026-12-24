// Reports: how a figure is shown, by the `format` the API gives it (see the report contract in
// laundry-backend/docs/ENHANCEMENT-DELIVERABLES.md §25). Every date and time is India time.
import { ltr, isArabic } from '../../i18n';
import { rupee } from '../../utils/billing';
import { statusLabel } from '../../utils/orderStatus';
import { formatPhone } from '../orders/helpers';

export const IST = 'Asia/Kolkata';
export const DASH = '—';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Formats whose values are numbers (right-aligned, tabular figures) */
export const NUMERIC_FORMATS = new Set(['money', 'count', 'percent', 'hours']);
export const isNumericFormat = (format) => NUMERIC_FORMATS.has(format);

/** No value to show: null, undefined, '' or a number that isn't one */
export const isBlank = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v));
const asNumber = (v) => (typeof v === 'number' ? v : Number(v));
const isNum = (v) => !isBlank(v) && Number.isFinite(asNumber(v));
const oneDecimal = (n) => (Math.round(n * 10) / 10).toLocaleString('en-IN', { maximumFractionDigits: 1 });

/** ₹1,23,456.00 */
/** ₹1,234.50; a minus sits before the ₹ (−₹2,500.00), not inside it */
export const fmtMoney = (v) => { const n = asNumber(v); return n < 0 ? ltr(`-${rupee(-n)}`) : rupee(n); };
/** 1,23,456 */
export const fmtCount = (v) => asNumber(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
/** 82.5% */
export const fmtPercent = (v) => `${oneDecimal(asNumber(v))}%`;
/** "< 1 h", "5.5 h", or "2 d 4 h" from 48 hours on */
export const fmtHours = (v) => {
  const h = asNumber(v);
  if (h < 0) return `${oneDecimal(h)} h`;
  if (h < 1) return '< 1 h';
  if (h >= 48) {
    let days = Math.floor(h / 24);
    let rest = Math.round(h - days * 24);
    if (rest === 24) { days += 1; rest = 0; }
    return rest ? `${days} d ${rest} h` : `${days} d`;
  }
  return `${oneDecimal(h)} h`;
};

/** A Date for an API value: 'YYYY-MM-DD' is an India day (read at noon, so it never slips a day), else an ISO time */
const asDate = (v) => {
  if (v instanceof Date) return v;
  const s = String(v);
  return DAY_RE.test(s) ? new Date(`${s}T12:00:00+05:30`) : new Date(s);
};
const valid = (d) => !Number.isNaN(d.getTime());

/** "3 Dec 2026" */
export const fmtDate = (v) => {
  const d = asDate(v);
  return valid(d) ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST }) : String(v);
};

const TIME = new Intl.DateTimeFormat('en-US', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true });
/** "4:05 PM" */
export const fmtTime = (v) => {
  const d = asDate(v);
  if (!valid(d)) return String(v);
  if (isArabic) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: IST });
  const p = Object.fromEntries(TIME.formatToParts(d).map(x => [x.type, x.value]));
  return `${p.hour}:${p.minute} ${String(p.dayPeriod || '').toUpperCase()}`.trim();
};

/** "3 Dec 2026, 4:05 PM" */
export const fmtDateTime = (v) => {
  const d = asDate(v);
  return valid(d) ? `${fmtDate(d)}, ${fmtTime(d)}` : String(v);
};

const STAMP = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
/** 'YYYY-MM-DD' of a moment, in India */
export const istDayOf = (v) => {
  const d = asDate(v);
  return valid(d) ? d.toLocaleDateString('en-CA', { timeZone: IST }) : String(v);
};
/** 'YYYY-MM-DD HH:MM' (24-hour), in India */
export const istStamp = (v) => {
  const d = asDate(v);
  if (!valid(d)) return String(v);
  const p = Object.fromEntries(STAMP.formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
};

/** A table cell or tooltip value, as people read it; "—" when there is none */
export function formatValue(v, format) {
  if (isBlank(v)) return DASH;
  switch (format) {
    case 'money': return isNum(v) ? fmtMoney(v) : String(v);
    case 'count': return isNum(v) ? fmtCount(v) : String(v);
    case 'percent': return isNum(v) ? fmtPercent(v) : String(v);
    case 'hours': return isNum(v) ? fmtHours(v) : String(v);
    case 'date': return fmtDate(v);
    case 'datetime': return fmtDateTime(v);
    case 'status': return statusLabel(String(v)) || String(v);
    case 'phone': return formatPhone(String(v)) || DASH;
    default: return String(v);
  }
}

/** A KPI tile's value: exactly as in the tables (money keeps its paise: GST and collections must match to the paisa) */
export function formatKpi(v, format) {
  return formatValue(v, format);
}

const short1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-IN', { maximumFractionDigits: 1 });
/** Short amounts for chart axes: ₹950, ₹1.2k, ₹3.4L, ₹1.2Cr */
export const shortMoney = (v) => {
  const n = asNumber(v) || 0;
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a >= 1e7) return `${sign}₹${short1(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${short1(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${short1(a / 1e3)}k`;
  return `${sign}₹${short1(a)}`;
};

/** A chart axis tick for any format */
export const shortValue = (v, format) => {
  const n = asNumber(v) || 0;
  if (format === 'money') return shortMoney(n);
  if (format === 'percent') return `${short1(n)}%`;
  if (format === 'hours') return `${short1(n)} h`;
  const a = Math.abs(n);
  if (a >= 1e7) return `${short1(n / 1e7)}Cr`;
  if (a >= 1e5) return `${short1(n / 1e5)}L`;
  if (a >= 1e3) return `${short1(n / 1e3)}k`;
  return short1(n);
};

/** Online / Offline as the reports call them */
export const TYPE_LABELS = { online: 'App & pickup orders only', offline: 'Counter (POS) orders only' };

/** Where a report's figures come from: "<store> · <dates> · <channel> · generated <India time>" */
export const reportMeta = (report, { storeText, periodText }) => {
  const parts = [storeText, periodText];
  if (report.usesType && report.filters?.type && TYPE_LABELS[report.filters.type]) parts.push(TYPE_LABELS[report.filters.type]);
  if (report.generatedAt) parts.push(`generated ${fmtDateTime(report.generatedAt)}`);
  return parts.filter(Boolean).join(' · ');
};
