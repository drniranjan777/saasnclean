// Reports: chart colours, "is there anything to draw?" and the spoken summary of a chart (shared by the page and print).
import { formatValue } from './format';

/** Brand palette (primary teal, blue, orange, logo teal, navy, sky) and two slates: at most 8 series */
export const PALETTE = ['#00857A', '#007BCA', '#FB923C', '#05AB9C', '#062C5A', '#02BEFC', '#94A3B8', '#475569'];
// Channels keep the colours the Dashboard gives them
const FIXED = { online: '#007BCA', offline: '#FB923C' };

const num = (v) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const isPie = (chart) => chart?.kind === 'pie';
export const seriesOf = (chart) => (chart?.series?.length ? chart.series : isPie(chart) ? [{ key: 'value', label: chart.title }] : []);

/** A pie never has more slices than the palette has colours */
export const MAX_PIE_SLICES = PALETTE.length;
export const OTHER_LABEL = 'Other';
const isOtherSlice = (d) => String(d?.label ?? '').trim().toLowerCase() === OTHER_LABEL.toLowerCase();

/**
 * A pie with at most 8 slices, so no two slices share a colour: past 8, the 7 biggest stay (in the API's order) and
 * the rest are summed into one 'Other' slice at the end (a slice the API already called 'Other' joins it).
 * The page and the print both draw the pie from this, so the printed legend matches the copied drawing.
 * Anything else (and a pie of 8 or fewer slices) comes back as it was.
 */
export const foldPie = (chart) => {
  if (!isPie(chart) || !Array.isArray(chart.data) || chart.data.length <= MAX_PIE_SLICES) return chart;
  const named = chart.data.map((d, i) => ({ d, i })).filter(x => !isOtherSlice(x.d));
  const keep = new Set(named.sort((a, b) => num(b.d?.value) - num(a.d?.value) || a.i - b.i).slice(0, MAX_PIE_SLICES - 1).map(x => x.i));
  const rest = chart.data.filter((_, i) => !keep.has(i));
  const other = Math.round(rest.reduce((n, d) => n + num(d?.value), 0) * 100) / 100;
  return {
    ...chart,
    data: [...chart.data.filter((_, i) => keep.has(i)), { label: OTHER_LABEL, value: other, folded: rest.length }],
  };
};

/** One colour per series (bars / lines), or per slice (pie: fold it first with foldPie, so colours never repeat) */
export const chartColors = (chart) => {
  if (isPie(chart)) return (chart.data || []).map((_, i) => PALETTE[i % PALETTE.length]);
  const fixedUsed = new Set(seriesOf(chart).map(s => FIXED[s.key]).filter(Boolean));
  const free = PALETTE.filter(c => !fixedUsed.has(c));
  let next = 0;
  return seriesOf(chart).map(s => FIXED[s.key] || free[next++ % free.length]);
};

/** Data points sit on periods (days / months), not on names (stores, staff, garments) */
export const isPeriodChart = (chart) => (chart?.data || []).length > 0 && chart.data.every(r => r && r.bucket !== undefined);

/** Anything but zeros to draw? */
export const hasData = (chart) => {
  const keys = seriesOf(chart).map(s => s.key);
  return (chart?.data || []).some(row => keys.some(k => num(row?.[k]) !== 0));
};

/** Legend entries: the series, or the slices of a pie with their share */
export const legendItems = (chart) => {
  const colors = chartColors(chart);
  if (isPie(chart)) {
    const total = (chart.data || []).reduce((n, d) => n + num(d.value), 0);
    return (chart.data || []).map((d, i) => ({
      key: `${d.label}-${i}`,
      label: String(d.label ?? ''),
      color: colors[i],
      value: formatValue(num(d.value), chart.format),
      share: total > 0 ? `${Math.round((num(d.value) * 1000) / total) / 10}%` : '',
    }));
  }
  return seriesOf(chart).map((s, i) => ({ key: s.key, label: s.label || s.key, color: colors[i] }));
};

/** What a chart shows, in one or two sentences (its aria-label) */
export const chartSummary = (chart) => {
  const f = (v) => formatValue(v, chart.format);
  const data = chart.data || [];
  if (!hasData(chart)) return `${chart.title}: no data for this period.`;
  if (isPie(chart)) {
    const parts = legendItems(chart).filter((_, i) => num(data[i]?.value) !== 0).slice(0, 8)
      .map(d => `${d.label} ${d.value}${d.share ? ` (${d.share})` : ''}`);
    return `${chart.title}, pie chart: ${parts.join(', ')}.`;
  }
  const series = seriesOf(chart);
  const kind = chart.kind === 'line' ? 'line chart' : chart.kind === 'stacked' ? 'stacked bar chart' : 'bar chart';
  const where = isPeriodChart(chart) ? `${data.length} ${data.length === 1 ? 'period' : 'periods'}` : `${data.length} ${data.length === 1 ? 'item' : 'items'}`;
  const additive = chart.format === 'money' || chart.format === 'count';
  const totals = additive
    ? series.map(s => `${s.label} ${f(data.reduce((n, r) => n + num(r[s.key]), 0))}`).join(', ')
    : '';
  // The biggest point (the sum of the series, for stacked bars)
  let top = null;
  for (const r of data) {
    const v = chart.kind === 'stacked' ? series.reduce((n, s) => n + num(r[s.key]), 0) : Math.max(...series.map(s => num(r[s.key])));
    if (!top || v > top.v) top = { label: r.label, v };
  }
  return `${chart.title}, ${kind} over ${where}.${totals ? ` Totals: ${totals}.` : ''}${top ? ` Highest: ${top.label} (${f(top.v)}).` : ''}`;
};
