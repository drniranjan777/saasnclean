const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// A customer's favourited store (separate from the existing item favourites).
const FavoriteStore = sequelize.define('FavoriteStore', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: false,
    field: 'user_id',
  },
  locationId: {
    type: DataTypes.UUID,
    allowNull: false,
    field: 'location_id',
  },
}, {
  tableName: 'favorite_stores',
  timestamps: true,
  indexes: [{ unique: true, fields: ['user_id', 'location_id'] }],
});

// Single-row platform settings for the marketplace. For now it holds the store
// ranking weights, so they are configurable rather than hard-coded.
const MarketplaceSetting = sequelize.define('MarketplaceSetting', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  rankingWeights: {
    type: DataTypes.JSONB,
    allowNull: false,
    field: 'ranking_weights',
  },
}, {
  tableName: 'marketplace_settings',
  timestamps: true,
});

const DEFAULT_RANKING_WEIGHTS = {
  distance: 0.45,
  rating: 0.30,
  reliability: 0.25,
  sponsoredBoost: 0.15,
  minReviewsForFullWeight: 5,
};

// Returns the stored ranking weights (merged over the defaults), caching the row.
let cachedWeights = null;
const getRankingWeights = async () => {
  if (cachedWeights) return cachedWeights;
  const row = await MarketplaceSetting.findOne({ order: [['created_at', 'ASC']] });
  cachedWeights = { ...DEFAULT_RANKING_WEIGHTS, ...(row ? row.rankingWeights : {}) };
  return cachedWeights;
};

// Writes new weights (partial merge) and refreshes the cache.
const setRankingWeights = async (patch) => {
  let row = await MarketplaceSetting.findOne({ order: [['created_at', 'ASC']] });
  const next = { ...DEFAULT_RANKING_WEIGHTS, ...(row ? row.rankingWeights : {}), ...patch };
  if (row) await row.update({ rankingWeights: next });
  else row = await MarketplaceSetting.create({ rankingWeights: next });
  cachedWeights = next;
  return next;
};

module.exports = {
  FavoriteStore,
  MarketplaceSetting,
  DEFAULT_RANKING_WEIGHTS,
  getRankingWeights,
  setRankingWeights,
};
