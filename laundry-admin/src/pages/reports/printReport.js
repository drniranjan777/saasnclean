// Reports: print / Save as PDF. The report is written into a new window as a self-contained A4 page, so the panel's
// global print rules (index.css: the 80 mm receipt layout the POS uses) never touch it, and the whole report prints,
// not just the part of the page on screen.
import { isArabic, tServer } from '../../i18n';
import toast from 'react-hot-toast';
import { businessName } from '../../api/company';
import { formatValue, isBlank, isNumericFormat, reportMeta } from './format';
import { foldPie, hasData, isPie, legendItems } from './chartData';

/** HTML-escapes any value */
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; color: #0f172a; font-size: 11px; line-height: 1.35; }
@media screen { body { max-width: 190mm; margin: 10mm auto; padding: 0 4mm; } }
header.top { border-bottom: 2px solid #00857A; padding-bottom: 8px; margin-bottom: 12px; }
.brand { font-weight: 800; color: #00857A; font-size: 13px; letter-spacing: .02em; }
h1 { margin: 2px 0 3px; font-size: 20px; color: #062C5A; }
h2 { margin: 0 0 4px; font-size: 13px; color: #062C5A; }
.meta { margin: 0; color: #475569; }
.desc { margin: 4px 0 0; color: #334155; }
.kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: 0 0 12px; }
.kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; break-inside: avoid; }
.kpi .l { color: #475569; font-size: 10px; }
.kpi .v { font-size: 14px; font-weight: 800; color: #062C5A; font-variant-numeric: tabular-nums; word-break: break-word; }
.kpi .v.good { color: #047857; } .kpi .v.bad { color: #dc2626; } .kpi .v.warn { color: #b45309; }
.kpi .h { color: #64748b; font-size: 9.5px; }
.charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0 0 12px; }
figure.chart { margin: 0; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; break-inside: avoid; }
figure.chart.wide { grid-column: 1 / -1; }
figure.chart svg { display: block; width: 100% !important; height: auto !important; }
figcaption { font-weight: 700; color: #062C5A; margin-bottom: 4px; font-size: 12px; }
.legend { display: flex; flex-wrap: wrap; gap: 3px 12px; margin: 6px 0 0; padding: 0; list-style: none; color: #334155; font-size: 10px; }
.legend i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-inline-end: 4px; vertical-align: -1px; }
.empty { color: #64748b; font-style: italic; margin: 4px 0; }
section.tbl { margin: 0 0 14px; }
table { width: 100%; border-collapse: collapse; font-size: 9.5px; }
table.wide { font-size: 8px; } table.wider { font-size: 7px; }
thead { display: table-header-group; } tfoot { display: table-row-group; }
tr { break-inside: avoid; }
th, td { border-bottom: 1px solid #e2e8f0; padding: 3px 5px; text-align: start; vertical-align: top; }
thead th { background: #f1f5f9; color: #334155; font-weight: 700; }
.num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
tfoot th, tfoot td { font-weight: 800; border-top: 1.5px solid #94a3b8; background: #f8fafc; }
.note { color: #64748b; margin: 0 0 4px; }
.trunc { color: #92400e; margin: 4px 0 0; }
.notes ul { margin: 0; padding-inline-start: 16px; color: #334155; }
`;

/** The chart's drawing (the SVG recharts drew on the page), found by its data-chart-key */
const chartSvg = (container, key) => {
  const box = [...(container?.querySelectorAll('[data-chart-key]') || [])].find(el => el.getAttribute('data-chart-key') === String(key));
  const svg = box?.querySelector('svg.recharts-surface') || box?.querySelector('svg');
  return svg ? svg.outerHTML : '';
};

const kpiHtml = (k) => `<div class="kpi"><div class="l">${esc(k.label)}</div>`
  + `<div class="v ${['good', 'bad', 'warn'].includes(k.tone) ? k.tone : ''}">${esc(formatValue(k.value, k.format))}</div>`
  + `${k.hint ? `<div class="h">${esc(k.hint)}</div>` : ''}</div>`;

const chartHtml = (chart, container) => {
  // The same slices as the drawing on the page (a pie keeps 8 at most), so the legend matches the copied SVG
  const safe = foldPie({ ...chart, data: Array.isArray(chart.data) ? chart.data : [] });
  const filled = hasData(safe);
  const svg = filled ? chartSvg(container, chart.key) : '';
  const legend = legendItems(safe);
  const wide = !isPie(safe) && safe.data.length > 16;
  const legendHtml = (isPie(safe) || legend.length > 1) && svg
    ? `<ul class="legend">${legend.map(i => `<li><i style="background:${esc(i.color)}"></i>${esc(i.label)}${i.value ? ` ${esc(i.value)}${i.share ? ` (${esc(i.share)})` : ''}` : ''}</li>`).join('')}</ul>`
    : '';
  // A chart with figures whose drawing isn't on the page (not drawn yet) is left out, not called empty
  const placeholder = filled ? 'Chart not included in print' : 'No data for this period';
  return `<figure class="chart${wide ? ' wide' : ''}"><figcaption>${esc(chart.title)}</figcaption>`
    + `${svg || `<p class="empty">${placeholder}</p>`}${legendHtml}</figure>`;
};

const tableHtml = (t) => {
  const cols = Array.isArray(t.columns) ? t.columns : [];
  const rows = Array.isArray(t.rows) ? t.rows : [];
  const cls = (c) => (c.align === 'right' || (!c.align && isNumericFormat(c.format)) ? ' class="num"' : '');
  const size = cols.length > 14 ? ' class="wider"' : cols.length > 10 ? ' class="wide"' : '';
  const head = `<thead><tr>${cols.map(c => `<th scope="col"${cls(c)}>${esc(c.label)}</th>`).join('')}</tr></thead>`;
  const body = `<tbody>${rows.map(r => `<tr>${cols.map(c => `<td${cls(c)}>${esc(formatValue(r?.[c.key], c.format))}</td>`).join('')}</tr>`).join('')}</tbody>`;
  const tot = rows.length && t.totals
    ? `<tfoot><tr>${cols.map((c, i) => {
      const v = t.totals[c.key];
      const text = i === 0 ? (isBlank(v) ? 'Total' : String(v)) : isBlank(v) ? '' : formatValue(v, c.format);
      return `<td${cls(c)}>${esc(text)}</td>`;
    }).join('')}</tr></tfoot>`
    : '';
  const table = rows.length
    ? `<table${size}>${head}${body}${tot}</table>`
    : `<p class="empty">${esc(t.empty || 'Nothing to show for this period.')}</p>`;
  const trunc = t.truncated ? `<p class="trunc">${esc(`Only the first ${rows.length} of ${t.totalRows} rows are included.`)}</p>` : '';
  return `<section class="tbl"><h2>${esc(t.title)}</h2>${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}${table}${trunc}</section>`;
};

/** The whole printable document */
export function reportHtml(report, { container, storeText, periodText }) {
  const kpis = Array.isArray(report.kpis) ? report.kpis : [];
  const charts = Array.isArray(report.charts) ? report.charts : [];
  const tables = Array.isArray(report.tables) ? report.tables : [];
  const notes = Array.isArray(report.notes) ? report.notes.filter(Boolean) : [];
  const title = `${businessName()} – ${report.title} – ${storeText} – ${periodText}`;
  return `<!DOCTYPE html><html lang="${isArabic ? 'ar' : 'en'}" dir="${isArabic ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(title)}</title>`
    + `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style></head><body>`
    + `<header class="top"><div class="brand">${esc(businessName())}</div><h1>${esc(report.title)}</h1>`
    + `<p class="meta">${esc(reportMeta(report, { storeText, periodText }))}</p>`
    + `${report.description ? `<p class="desc">${esc(report.description)}</p>` : ''}</header>`
    + `${kpis.length ? `<section class="kpis">${kpis.map(kpiHtml).join('')}</section>` : ''}`
    + `${charts.length ? `<section class="charts">${charts.map(c => chartHtml(c, container)).join('')}</section>` : ''}`
    + tables.map(tableHtml).join('')
    + `${notes.length ? `<section class="notes"><h2>${isArabic ? tServer('Notes') : 'Notes'}</h2><ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>` : ''}`
    + '</body></html>';
}

/**
 * Opens the print window and prints. Call it straight from the click (the window is opened at once, so browsers
 * don't block it as a pop-up). Returns false when the browser blocked it anyway.
 */
export function printReport(report, { container, storeText, periodText }) {
  const win = window.open('', '_blank');
  if (!win) {
    toast.error('The browser blocked the print window. Allow pop-ups for this site, then try again.');
    return false;
  }
  try { win.opener = null; } catch { /* some browsers don't allow it; the window has no other link back */ }
  win.document.open();
  win.document.write(reportHtml(report, { container, storeText, periodText }));
  win.document.close();
  win.focus();
  // A moment for the new page to lay out before the print dialog opens
  setTimeout(() => {
    try { win.print(); } catch { /* the window was closed */ }
  }, 150);
  return true;
}
