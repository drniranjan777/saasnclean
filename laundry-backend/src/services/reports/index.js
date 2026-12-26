/**
 * Reports module: the catalogue of reports and the runner both panels use.
 *
 * Store panel  GET /api/v1/admin/reports[/:report]       owner (all stores or the store picked in the switcher) and
 *                                                        branch manager (own store only)
 * Super Admin  GET /api/v1/superadmin/reports[/:report]  every store report (?locationId= picks a store) plus the
 *                                                        platform reports (wallet, OTP/SMS, sign-ups)
 *
 * Every report is a definition { key, title, group, description, usesType, usesGroup, openRange, platform, run }.
 * run(ctx) returns { kpis, charts, tables, notes } in the shape described in docs/ENHANCEMENT-DELIVERABLES.md §25,
 * and this file wraps it with the filters and the store it covers. The same SQL serves both panels: only the store
 * (ctx.locationId, null = all stores) differs.
 */
const { parseFilters, badRequest } = require('./range');
const { isUuid } = require('../../utils/location-scope');

const GROUPS = [
  { key: 'sales', title: 'Sales & GST' },
  { key: 'orders', title: 'Orders' },
  { key: 'catalogue', title: 'Services & customers' },
  { key: 'people', title: 'Staff & stores' },
  { key: 'platform', title: 'Platform' },
];

const DEFINITIONS = [
  ...require('./sales'),
  ...require('./orders'),
  ...require('./catalogue'),
  ...require('./people'),
  ...require('./platform'),
];

const BY_KEY = new Map(DEFINITIONS.map((d) => [d.key, d]));

const describe = (d) => ({
  key: d.key,
  title: d.title,
  group: d.group,
  description: d.description,
  usesType: Boolean(d.usesType),
  usesGroup: Boolean(d.usesGroup),
  openRange: Boolean(d.openRange),
  platform: Boolean(d.platform),
});

/** The reports a panel may open, in display order; the platform reports only for the Super Admin */
const catalogue = ({ platform = false } = {}) => ({
  groups: GROUPS.filter((g) => platform || g.key !== 'platform'),
  reports: DEFINITIONS.filter((d) => platform || !d.platform).map(describe),
});

const notFound = () => Object.assign(new Error('Report not found'), { statusCode: 404 });

/**
 * Runs one report.
 *   key         report key from the URL
 *   query       req.query (from, to, group, type)
 *   locationId  the store it covers, null = all stores (already scoped by the caller)
 *   storeName   that store's name for the header ('All stores' when null)
 *   platform    true for the Super Admin (platform reports allowed)
 *   branchView  true when the viewer is a branch user locked to their store (a manager): reports then leave out
 *               what belongs to other stores or to the owner (e.g. sign-in times) and don't suggest picking stores
 */
const runReport = async (key, {
  query = {}, locationId = null, storeName = null, platform = false, branchView = false,
} = {}) => {
  const def = BY_KEY.get(String(key || ''));
  if (!def || (def.platform && !platform)) throw notFound();

  const { range, group, type } = parseFilters(query, { openRange: def.openRange });
  if (query.service && !isUuid(query.service)) throw badRequest('Choose a service');
  const ctx = {
    serviceId: query.service || null, // only the services report uses it
    range, // { from, to, days, fromTs, toTs } or null (all dates, only for openRange reports)
    group, // 'day' | 'month'
    type: def.usesType ? type : null, // 'online' | 'offline' | null
    locationId: def.platform ? null : locationId, // platform figures have no store
    branchView: Boolean(branchView) && !platform, // a manager locked to ctx.locationId
    now: new Date(),
  };

  const out = await def.run(ctx);
  return {
    ...describe(def),
    filters: {
      from: range ? range.from : null,
      to: range ? range.to : null,
      group,
      type: ctx.type,
      locationId: ctx.locationId,
      // A store id that matches no store (e.g. a store deleted while still picked in the panel) filters to nothing,
      // so it must not be labelled as all stores
      storeName: def.platform || !ctx.locationId ? 'All stores' : (storeName || 'Unknown store'),
    },
    ...(out.services && { services: out.services, serviceId: out.serviceId }),
    generatedAt: ctx.now.toISOString(),
    kpis: out.kpis || [],
    charts: out.charts || [],
    tables: out.tables || [],
    notes: out.notes || [],
  };
};

module.exports = { GROUPS, DEFINITIONS, catalogue, runReport };
