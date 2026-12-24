/**
 * Reports: date ranges, India-time buckets and the filters every report shares.
 *
 * All periods are India days (Asia/Kolkata). `from` and `to` are inclusive 'YYYY-MM-DD' days; in SQL the range is
 * `col >= :fromTs AND col < :toTs` where toTs is the start of the day after `to` (India time). Day and month buckets
 * are built in SQL with to_char(col AT TIME ZONE 'Asia/Kolkata', …) and filled in here, so empty days show as 0.
 */

const { TIME_ZONE: IST, UTC_OFFSET } = require('../../config/store-time');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 1096; // three years
const DAY_GROUP_LIMIT = 92; // longer ranges than this are grouped by month unless the caller asks for days

/** 'YYYY-MM-DD' of a moment in India */
const istDay = (date = new Date()) => date.toLocaleDateString('en-CA', { timeZone: IST });

/** Start of an India day as a Date */
const dayStart = (day) => new Date(`${day}T00:00:00${UTC_OFFSET}`);

/** Day arithmetic on 'YYYY-MM-DD' (works at India noon, so it never slips a day) */
const addDays = (day, n) => {
  const d = new Date(`${day}T12:00:00${UTC_OFFSET}`);
  d.setUTCDate(d.getUTCDate() + n);
  return istDay(d);
};

/** A real calendar day in 'YYYY-MM-DD' form */
const validDay = (value) => typeof value === 'string' && DAY.test(value) && istDay(new Date(`${value}T12:00:00${UTC_OFFSET}`)) === value;

const daysBetween = (from, to) => Math.round((dayStart(to) - dayStart(from)) / 86400000) + 1;

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 422 });

/**
 * Reads and checks the shared report filters.
 *   from, to   'YYYY-MM-DD' (India days, inclusive). Both are needed unless the report allows an open range
 *              (`openRange`), where leaving both out means "all dates".
 *   group      'day' | 'month'; by default day for ranges up to 92 days, else month.
 *   type       '' | 'online' | 'offline' (order channel; ignored by reports that don't use it).
 * Throws a 422 error for bad input (never 403: the Super Admin client signs out on 403).
 */
const parseFilters = (query = {}, { openRange = false } = {}) => {
  const from = query.from ? String(query.from) : '';
  const to = query.to ? String(query.to) : '';
  let range = null;

  if (!from && !to && openRange) {
    range = null; // all dates
  } else {
    if (!from || !to) throw badRequest('Pick a date range (from and to)');
    if (!validDay(from) || !validDay(to)) throw badRequest('Dates must be YYYY-MM-DD');
    // A real business range (a year like 9999 would build an invalid end time and crash the query)
    if (from < '2000-01-01' || to > '2099-12-31') throw badRequest('Pick dates between 2000 and 2099');
    if (from > to) throw badRequest('The start date is after the end date');
    const days = daysBetween(from, to);
    if (days > MAX_DAYS) throw badRequest('Pick a range of 3 years or less');
    range = { from, to, days, fromTs: dayStart(from), toTs: dayStart(addDays(to, 1)) };
  }

  const groupIn = query.group ? String(query.group) : '';
  if (groupIn && !['day', 'month'].includes(groupIn)) throw badRequest('Group must be day or month');
  const group = groupIn || (range && range.days <= DAY_GROUP_LIMIT ? 'day' : 'month');

  const typeIn = query.type ? String(query.type) : '';
  if (typeIn && !['online', 'offline'].includes(typeIn)) throw badRequest('Type must be online or offline');

  return { range, group, type: typeIn || null };
};

/** SQL expression for the India day / month of a timestamptz column, as text */
const bucketSql = (column, group) => `to_char((${column}) AT TIME ZONE '${IST}', '${group === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD'}')`;

/** Every bucket key in the range, in order ('YYYY-MM-DD' or 'YYYY-MM') */
const bucketKeys = (range, group) => {
  if (!range) return [];
  const keys = [];
  if (group === 'month') {
    let [y, m] = range.from.slice(0, 7).split('-').map(Number);
    const [ty, tm] = range.to.slice(0, 7).split('-').map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      keys.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
    return keys;
  }
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) keys.push(d);
  return keys;
};

// Fixed short month names: the en-IN locale writes September as "Sept"
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A short label for a bucket key: '3 Dec' for a day ('3 Dec 2026' with withYear), 'Dec 2026' for a month */
const bucketLabel = (key, group, withYear = false) => {
  const [y, m, d] = key.split('-').map(Number);
  if (group === 'month') return `${MONTHS[m - 1]} ${y}`;
  return withYear ? `${d} ${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]}`;
};

/** Day labels need the year when the range covers more than one year (else '3 Dec' would repeat) */
const labelsNeedYear = (range) => Boolean(range) && range.from.slice(0, 4) !== range.to.slice(0, 4);

/**
 * Zero-fills a series. `rows` are SQL rows with a `bucket` column; `fields` are the numeric fields to carry.
 * Returns [{ bucket, label, ...fields }] for every bucket in the range.
 */
const fillSeries = (rows, range, group, fields) => {
  const byKey = new Map();
  for (const r of rows) byKey.set(r.bucket, r);
  const withYear = labelsNeedYear(range);
  return bucketKeys(range, group).map((bucket) => {
    const r = byKey.get(bucket) || {};
    const out = { bucket, label: bucketLabel(bucket, group, withYear) };
    for (const f of fields) out[f] = Number(r[f]) || 0;
    return out;
  });
};

module.exports = {
  IST, MAX_DAYS, DAY_GROUP_LIMIT, istDay, dayStart, addDays, validDay, daysBetween, badRequest,
  parseFilters, bucketSql, bucketKeys, bucketLabel, labelsNeedYear, fillSeries,
};
