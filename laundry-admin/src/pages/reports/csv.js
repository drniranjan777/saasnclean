// Reports: a table as a CSV file, built in the browser from the report the page already has (the API's auth and
// store travel in headers, so a plain download link would arrive signed out).
//   UTF-8 with a BOM (Excel then shows ₹ and Indian names), CRLF line ends, every field in double quotes.
//   Money as plain numbers with 2 decimals, dates as YYYY-MM-DD, times as 'YYYY-MM-DD HH:MM' India time.
//   Text that starts with = + - @ (or a tab / CR) gets a leading ' so a spreadsheet never runs it as a formula:
//   customers type their own names in the app.
//   Text of digits only that starts with 0 (POS order numbers like 0012) or has 16+ digits is written as ="0012",
//   so Excel / Sheets keep it as text (no lost zeros, no rounding of long numbers). Digits only, so nothing can run.
//   Hours and percent columns say so in their header ("Late by (hours)", "Share (%)"); values stay plain numbers.
import { statusLabel } from '../../utils/orderStatus';
import { mobileDigits } from '../orders/helpers';
import { isBlank, istDayOf, istStamp } from './format';

const BOM = '﻿';
const EOL = '\r\n';
const FORMULA = /^[=+\-@\t\r]/;
const DIGITS = /^\d+$/;

/** Text for a spreadsheet: a leading ' when it would otherwise be read as a formula */
export const guardText = (s) => (FORMULA.test(s) ? `'${s}` : s);

/** A spreadsheet would read it as a number and lose something: leading zeros, or digits past the 15th */
const losesAsNumber = (s) => DIGITS.test(s) && ((s.length > 1 && s[0] === '0') || s.length >= 16);

/** Free text for a spreadsheet: kept as text when it is digits a spreadsheet would mangle, else formula-guarded */
export const csvText = (s) => (losesAsNumber(s) ? `="${s}"` : guardText(s));

/** A column's header: its label, with the unit for hours and percent (the values are plain numbers) */
export const csvHeader = (c) => {
  const label = String(c?.label ?? c?.key ?? '');
  if (c?.format === 'hours' && !/\bhours?\b/i.test(label)) return label ? `${label} (hours)` : 'Hours';
  if (c?.format === 'percent' && !label.includes('%')) return label ? `${label} (%)` : '%';
  return label;
};

/** One field, in double quotes with inner quotes doubled */
const quote = (s) => `"${String(s).replace(/"/g, '""')}"`;

const plainNumber = (v, decimals) => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  return decimals === undefined ? String(n) : n.toFixed(decimals);
};

/** A value as it goes in the CSV (before quoting) */
export function csvValue(v, format) {
  if (isBlank(v)) return '';
  switch (format) {
    case 'money': return plainNumber(v, 2) ?? guardText(String(v));
    case 'count':
    case 'percent':
    case 'hours': return plainNumber(v) ?? guardText(String(v));
    case 'date': return istDayOf(v);
    case 'datetime': return istStamp(v);
    case 'status': return guardText(statusLabel(String(v)) || String(v));
    case 'phone': return csvText(mobileDigits(v) || String(v));
    default: return csvText(String(v));
  }
}

/**
 * The CSV text of a report table.
 *   columns  [{ key, label, format }]
 *   rows     [{ [key]: value }]
 *   totals   a row with the same keys (its first column 'Total'), or null
 */
export function toCsv(columns = [], rows = [], totals = null) {
  const cols = columns || [];
  const line = (cells) => cells.map(quote).join(',');
  const out = [line(cols.map(c => guardText(csvHeader(c))))];
  for (const row of rows || []) out.push(line(cols.map(c => csvValue(row?.[c.key], c.format))));
  if (totals) out.push(line(cols.map((c, i) => (i === 0 && isBlank(totals[c.key]) ? 'Total' : csvValue(totals[c.key], c.format)))));
  return BOM + out.join(EOL) + EOL;
}

/** lower-case words joined by '-' ("byPeriod" → "by-period", "Main Store" → "main-store") */
export const slug = (s) => String(s || '')
  .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 40)
  .replace(/-+$/g, '');

/** nclean-<report>-<table>-<store|all-stores>-<from>_<to>.csv ('all-dates' when the report covers every date) */
export function csvFilename(report, table) {
  const f = report?.filters || {};
  const store = f.locationId ? (slug(f.storeName) || 'store') : 'all-stores';
  const dates = f.from && f.to ? `${f.from}_${f.to}` : 'all-dates';
  return `nclean-${slug(report?.key) || 'report'}-${slug(table?.key) || 'table'}-${store}-${dates}.csv`;
}

/** Saves text as a file through a Blob link (no server round trip) */
export function downloadCsv(filename, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
