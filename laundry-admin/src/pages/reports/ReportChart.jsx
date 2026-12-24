import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { formatValue, shortValue } from './format';
import { chartColors, chartSummary, foldPie, hasData, isPeriodChart, isPie, legendItems, seriesOf } from './chartData';

const AXIS_TICK = { fontSize: 12, fill: '#64748b' };
const AXIS_LINE = { stroke: '#e2e8f0' };
const TOOLTIP_BOX = { borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(15,23,42,0.08)', fontSize: 13 };
const CURSOR = { fill: 'rgba(0,133,122,0.06)' };
const clip = (s, n = 18) => {
  const t = String(s ?? '');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Colour key under a chart (HTML, so it reads well and prints from the same series list) */
function Legend({ chart }) {
  const items = legendItems(chart);
  if (!isPie(chart) && items.length < 2) return null;
  return (
    <ul className={isPie(chart) ? 'space-y-1.5 text-sm' : 'flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-slate-600'} aria-hidden="true">
      {items.map(i => (
        <li key={i.key} className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: i.color }} />
          <span className="truncate text-slate-700">{i.label}</span>
          {isPie(chart) && (
            <span className="ml-auto pl-2 flex-shrink-0 tabular-nums text-slate-600">
              {i.value}{i.share && <span className="text-slate-400"> · {i.share}</span>}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function PieBody({ chart, colors }) {
  const tip = (v, name) => [formatValue(v, chart.format), name];
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center">
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={chart.data} dataKey="value" nameKey="label" innerRadius="55%" outerRadius="88%" paddingAngle={1} stroke="#fff" isAnimationActive={false}>
              {chart.data.map((d, i) => <Cell key={`${d.label}-${i}`} fill={colors[i]} />)}
            </Pie>
            <Tooltip formatter={tip} contentStyle={TOOLTIP_BOX} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <Legend chart={chart} />
    </div>
  );
}

function BarsBody({ chart, colors }) {
  const series = seriesOf(chart);
  const stacked = chart.kind === 'stacked';
  const period = isPeriodChart(chart);
  const tick = (v) => shortValue(v, chart.format);
  const tip = (v, name) => [formatValue(v, chart.format), name];
  const last = series.length - 1;

  // Names (stores, staff, garments) read best as horizontal bars, one row each
  if (!period) {
    const rowH = stacked ? 30 : Math.max(26, 18 * series.length);
    const height = Math.max(160, chart.data.length * rowH + 40);
    return (
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart.data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 4 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
            <XAxis type="number" tickFormatter={tick} tick={AXIS_TICK} axisLine={AXIS_LINE} tickLine={false} allowDecimals={chart.format !== 'count'} />
            <YAxis type="category" dataKey="label" width={120} tickFormatter={(l) => clip(l)} tick={AXIS_TICK} axisLine={AXIS_LINE} tickLine={false} interval={0} />
            <Tooltip formatter={tip} contentStyle={TOOLTIP_BOX} cursor={CURSOR} />
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label || s.key} fill={colors[i]} stackId={stacked ? 'all' : undefined}
                radius={!stacked || i === last ? [0, 4, 4, 0] : 0} maxBarSize={26} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chart.data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="label" tick={AXIS_TICK} axisLine={AXIS_LINE} tickLine={false} minTickGap={8} interval="preserveStartEnd" />
          <YAxis tickFormatter={tick} tick={AXIS_TICK} axisLine={false} tickLine={false} width={58} allowDecimals={chart.format !== 'count'} />
          <Tooltip formatter={tip} contentStyle={TOOLTIP_BOX} cursor={CURSOR} />
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label || s.key} fill={colors[i]} stackId={stacked ? 'all' : undefined}
              radius={!stacked || i === last ? [4, 4, 0, 0] : 0} maxBarSize={40} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function LineBody({ chart, colors }) {
  const series = seriesOf(chart);
  const tick = (v) => shortValue(v, chart.format);
  const tip = (v, name) => [formatValue(v, chart.format), name];
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={chart.data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="label" tick={AXIS_TICK} axisLine={AXIS_LINE} tickLine={false} minTickGap={8} interval="preserveStartEnd" />
          <YAxis tickFormatter={tick} tick={AXIS_TICK} axisLine={false} tickLine={false} width={58} allowDecimals={chart.format !== 'count'} />
          <Tooltip formatter={tip} contentStyle={TOOLTIP_BOX} />
          {series.map((s, i) => (
            <Line key={s.key} type="monotone" dataKey={s.key} name={s.label || s.key} stroke={colors[i]} strokeWidth={2}
              dot={chart.data.length <= 31 ? { r: 2.5 } : false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * One chart of a report (bar, stacked, line or pie), in a card. data-chart-key lets the print view copy its drawing;
 * the drawing has a spoken summary (role="img"). Charts don't animate, so a print taken at once is complete.
 */
export default function ReportChart({ chart, wide = false }) {
  const data = Array.isArray(chart?.data) ? chart.data : [];
  // A pie keeps 8 slices at most (the 7 biggest + 'Other'), as in the print
  const safe = foldPie({ ...chart, data, series: seriesOf(chart) });
  const colors = chartColors(safe);
  const filled = hasData(safe);

  return (
    <section className={`bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 min-w-0 ${wide ? 'lg:col-span-2' : ''}`}>
      <h3 className="font-bold text-secondary mb-3">{chart.title}</h3>
      {!filled ? (
        <p className="h-40 flex items-center justify-center text-sm text-slate-500 bg-slate-50 rounded-xl">No data for this period</p>
      ) : (
        <div data-chart-key={chart.key} role="img" aria-label={chartSummary(safe)}>
          {isPie(safe) ? <PieBody chart={safe} colors={colors} />
            : safe.kind === 'line' ? <LineBody chart={safe} colors={colors} />
              : <BarsBody chart={safe} colors={colors} />}
          {!isPie(safe) && <Legend chart={safe} />}
        </div>
      )}
    </section>
  );
}
