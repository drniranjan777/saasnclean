const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const { getRankingWeights } = require('../models/marketplace.model');

// Great-circle distance between two points, in kilometres.
const haversineKm = (lat1, lng1, lat2, lng2) => {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const num = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * Rating summary per store (count + average), from visible reviews joined to the
 * orders placed at that store, plus the platform-wide average (the Bayesian prior).
 */
const ratingsFor = async (storeIds) => {
  const byStore = new Map();
  let globalAvg = 0;
  if (!storeIds.length) return { byStore, globalAvg };

  const rows = await sequelize.query(
    `SELECT b.location_id AS "storeId", AVG(r.rating)::float AS avg, COUNT(r.id)::int AS cnt
       FROM reviews r JOIN bookings b ON r.booking_id = b.id
      WHERE r.is_visible = true AND b.location_id IN (:ids)
      GROUP BY b.location_id`,
    { replacements: { ids: storeIds }, type: sequelize.QueryTypes.SELECT },
  );
  for (const row of rows) byStore.set(row.storeId, { avg: row.avg || 0, count: row.cnt || 0 });

  const [{ avg }] = await sequelize.query(
    `SELECT COALESCE(AVG(r.rating)::float, 0) AS avg
       FROM reviews r JOIN bookings b ON r.booking_id = b.id
      WHERE r.is_visible = true AND b.location_id IS NOT NULL`,
    { type: sequelize.QueryTypes.SELECT },
  );
  globalAvg = avg || 0;
  return { byStore, globalAvg };
};

/** Fulfilment reliability per store: completed orders / non-cancelled orders. */
const reliabilityFor = async (storeIds) => {
  const byStore = new Map();
  if (!storeIds.length) return byStore;
  const rows = await sequelize.query(
    `SELECT location_id AS "storeId",
            COUNT(*) FILTER (WHERE status IN ('delivered','collected'))::int AS completed,
            COUNT(*) FILTER (WHERE status <> 'cancelled')::int AS total
       FROM bookings WHERE location_id IN (:ids) GROUP BY location_id`,
    { replacements: { ids: storeIds }, type: sequelize.QueryTypes.SELECT },
  );
  for (const row of rows) byStore.set(row.storeId, { completed: row.completed, total: row.total });
  return byStore;
};

const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Is the store open now, per its hours JSON? null when hours are unknown. */
const isOpenNow = (hours, now = new Date()) => {
  if (!hours || typeof hours !== 'object') return null;
  const day = hours[DOW[now.getDay()]];
  if (!day || !day.open || !day.close) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
  return mins >= toMin(day.open) && mins <= toMin(day.close);
};

// Bayesian-smoothed rating in 0..1 (shrinks a store with few reviews toward the mean).
const ratingScore = (rating, globalAvg, minReviews) => {
  const v = rating.count;
  const m = Math.max(1, minReviews);
  const smoothed = ((v / (v + m)) * rating.avg) + ((m / (v + m)) * (globalAvg || rating.avg || 0));
  return Math.max(0, Math.min(1, smoothed / 5));
};

/**
 * Rank candidate stores for a customer.
 *
 * @param stores  Location instances (already filtered to active/serviceable).
 * @param origin  { lat, lng } or null (no location → distance is neutral).
 * Returns the stores sorted best-first, each with { distanceKm, rating, reliability,
 * isOpen, isSponsored, score }.
 */
const rankStores = async (stores, origin) => {
  const weights = await getRankingWeights();
  const ids = stores.map((s) => s.id);
  const [{ byStore: ratings, globalAvg }, reliability] = await Promise.all([
    ratingsFor(ids), reliabilityFor(ids),
  ]);

  // Max distance among candidates, so the distance score is relative to the result set.
  let maxDist = 0;
  const distances = new Map();
  if (origin && origin.lat != null && origin.lng != null) {
    for (const s of stores) {
      const lat = num(s.latitude); const lng = num(s.longitude);
      if (lat == null || lng == null) continue;
      const d = haversineKm(origin.lat, origin.lng, lat, lng);
      distances.set(s.id, d);
      if (d > maxDist) maxDist = d;
    }
  }

  const scored = stores.map((s) => {
    const rating = ratings.get(s.id) || { avg: 0, count: 0 };
    const rel = reliability.get(s.id);
    const relScore = rel && rel.total > 0 ? rel.completed / rel.total : 0.6; // neutral prior
    const rScore = ratingScore(rating, globalAvg, weights.minReviewsForFullWeight);

    const dist = distances.has(s.id) ? distances.get(s.id) : null;
    const dScore = dist == null || maxDist === 0 ? 0.5 : 1 - (dist / maxDist); // nearer = higher

    const sponsored = !!s.isSponsored && (!s.sponsoredUntil || new Date(s.sponsoredUntil) > new Date());
    let score = (weights.distance * dScore) + (weights.rating * rScore) + (weights.reliability * relScore);
    if (sponsored) score += weights.sponsoredBoost;

    return {
      store: s,
      distanceKm: dist == null ? null : Math.round(dist * 100) / 100,
      rating: { average: Math.round(rating.avg * 100) / 100, count: rating.count },
      reliability: Math.round(relScore * 100) / 100,
      isOpen: isOpenNow(s.hours),
      isSponsored: sponsored,
      score: Math.round(score * 10000) / 10000,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored;
};

/** Whether a customer at origin is within the store's service radius (if it has one). */
const withinServiceRadius = (store, origin) => {
  const radius = num(store.serviceRadiusKm);
  if (radius == null) return true; // no radius configured → always a candidate
  const lat = num(store.latitude); const lng = num(store.longitude);
  if (lat == null || lng == null || !origin || origin.lat == null || origin.lng == null) return true;
  return haversineKm(origin.lat, origin.lng, lat, lng) <= radius;
};

module.exports = { haversineKm, isOpenNow, rankStores, withinServiceRadius, ratingsFor, reliabilityFor };
