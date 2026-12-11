const { getRankingWeights, setRankingWeights, DEFAULT_RANKING_WEIGHTS } = require('../models/marketplace.model');
const { sendSuccess, sendError } = require('../utils/response');
const { audit } = require('../services/audit.service');

// Platform-admin-only. The store ranking weights used by discovery/search.

const NUMERIC_KEYS = ['distance', 'rating', 'reliability', 'sponsoredBoost', 'minReviewsForFullWeight'];

const getRanking = async (req, res, next) => {
  try {
    const weights = await getRankingWeights();
    return sendSuccess(res, 200, 'Ranking weights fetched', { weights, defaults: DEFAULT_RANKING_WEIGHTS });
  } catch (error) {
    next(error);
  }
};

const updateRanking = async (req, res, next) => {
  try {
    const patch = {};
    for (const key of NUMERIC_KEYS) {
      if (req.body[key] === undefined) continue;
      const value = Number(req.body[key]);
      if (Number.isNaN(value) || value < 0) return sendError(res, 422, `${key} must be a number ≥ 0`);
      patch[key] = value;
    }
    if (!Object.keys(patch).length) return sendError(res, 422, 'No valid weights to update');

    const before = await getRankingWeights();
    const weights = await setRankingWeights(patch);
    await audit(req, { action: 'marketplace.ranking_weights', entity: 'marketplace_settings', before, after: weights });
    return sendSuccess(res, 200, 'Ranking weights saved', { weights });
  } catch (error) {
    next(error);
  }
};

module.exports = { getRanking, updateRanking };
