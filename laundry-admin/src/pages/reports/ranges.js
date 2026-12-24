// Reports: date ranges as India days ('YYYY-MM-DD', both ends included), the quick choices and their labels.
import { IST } from './format';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Longest range the API accepts (3 years) */
export const MAX_DAYS = 1096;

/** 'YYYY-MM-DD' of a moment in India */
export const istDay = (date = new Date()) => new Date(date).toLocaleDateString('en-CA', { timeZone: IST });
/** Day arithmetic at India noon, so it never slips a day */
export const addDays = (day, n) => {
  const d = new Date(`${day}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + n);
  return istDay(d);
};
/** The day if it is a real calendar day in 'YYYY-MM-DD' form, else '' */
export const validDay = (v) => (typeof v === 'string' && DAY_RE.test(v) && istDay(new Date(`${v}T12:00:00+05:30`)) === v ? v : '');
/** Days in a range, both ends included */
export const daysIn = (from, to) => Math.round((new Date(`${to}T12:00:00+05:30`) - new Date(`${from}T12:00:00+05:30`)) / 86400000) + 1;

const monthYear = (day) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: IST });

/**
 * The quick choices of the date filter. "All dates" only for reports that allow an open range (unpaid dues).
 * The financial year runs April to March.
 */
export const reportPresets = ({ openRange = false } = {}, today = istDay()) => {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const lastMonthStart = `${lastMonthEnd.slice(0, 8)}01`;
  const fy = m >= 4 ? y : y - 1; // the year this financial year started
  const fyStart = `${fy}-04-01`;
  const lastFyStart = `${fy - 1}-04-01`;
  const lastFyEnd = `${fy}-03-31`;
  return [
    ...(openRange ? [{ key: 'all', label: 'All dates', from: '', to: '' }] : []),
    { key: 'today', label: 'Today', from: today, to: today },
    { key: 'yesterday', label: 'Yesterday', from: addDays(today, -1), to: addDays(today, -1) },
    { key: '7d', label: 'Last 7 days', from: addDays(today, -6), to: today },
    { key: '30d', label: 'Last 30 days', from: addDays(today, -29), to: today },
    { key: 'month', label: 'This month', from: monthStart, to: today },
    { key: 'lastMonth', label: 'Last month', from: lastMonthStart, to: lastMonthEnd },
    { key: 'fy', label: 'This financial year', hint: `${monthYear(fyStart)} – today`, from: fyStart, to: today },
    { key: 'lastFy', label: 'Last financial year', hint: `${monthYear(lastFyStart)} – ${monthYear(lastFyEnd)}`, from: lastFyStart, to: lastFyEnd },
  ];
};

/** The range a report opens with: this month so far */
export const defaultRange = (today = istDay()) => ({ from: `${today.slice(0, 8)}01`, to: today });

const dayMonth = (day) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST });
const dayMonthYear = (day) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST });

/** The dates themselves: "3 Dec 2026", "1 Dec – 20 Dec 2026", "1 Apr 2025 – 31 Mar 2026", or "All dates" */
export const rangeText = (from, to) => {
  if (!from || !to) return 'All dates';
  if (from === to) return dayMonthYear(from);
  if (from.slice(0, 4) === to.slice(0, 4)) return `${dayMonth(from)} – ${dayMonthYear(to)}`;
  return `${dayMonthYear(from)} – ${dayMonthYear(to)}`;
};

/** The date button's label: a quick choice's name when the range is one, else the dates */
export const rangeLabel = (from, to, { openRange = false } = {}) => {
  const preset = reportPresets({ openRange }).find(p => p.from === (from || '') && p.to === (to || ''));
  return preset ? preset.label : rangeText(from, to);
};
