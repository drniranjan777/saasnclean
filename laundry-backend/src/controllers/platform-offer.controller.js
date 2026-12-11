const { Op } = require('sequelize');
const { PromoCode } = require('../models/promocode.model');
const Vendor = require('../models/vendor.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { audit } = require('../services/audit.service');

const CODE_PATTERN = /^[A-Z0-9]{3,20}$/;

const validateOffer = (body, res, { partial = false } = {}) => {
  if (!partial || body.discountType !== undefined) {
    if (!['percentage', 'flat'].includes(body.discountType || 'percentage')) { sendError(res, 422, 'Discount type must be percentage or flat'); return false; }
  }
  if (!partial || body.discountValue !== undefined) {
    const v = Number(body.discountValue);
    if (!(v > 0)) { sendError(res, 422, 'Discount value must be greater than zero'); return false; }
    if ((body.discountType || 'percentage') === 'percentage' && v > 100) { sendError(res, 422, 'A percentage discount cannot exceed 100'); return false; }
  }
  return true;
};

/**
 * GET /admin/platform/offers?scope=global|vendor|all&q=
 * Lists promos across the platform for oversight. Global offers (vendorId null) are
 * platform-funded; vendor-scoped ones are vendor-funded and shown for moderation.
 */
const listOffers = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.scope === 'global') where.vendorId = null;
    else if (req.query.scope === 'vendor') where.vendorId = { [Op.ne]: null };
    if (req.query.q) {
      const q = `%${String(req.query.q).trim()}%`;
      where[Op.or] = [{ code: { [Op.iLike]: q } }, { title: { [Op.iLike]: q } }];
    }
    const offers = await PromoCode.findAll({ where, order: [['created_at', 'DESC']], limit: 500 });
    const vendorIds = [...new Set(offers.map((o) => o.vendorId).filter(Boolean))];
    const vendors = vendorIds.length ? await Vendor.findAll({ where: { id: vendorIds }, attributes: ['id', 'name'] }) : [];
    const vmap = Object.fromEntries(vendors.map((v) => [v.id, v.name]));
    return sendSuccess(res, 200, 'Offers', offers.map((o) => ({ ...o.toJSON(), vendorName: o.vendorId ? (vmap[o.vendorId] || null) : null, fundedBy: o.vendorId ? 'vendor' : 'platform' })));
  } catch (error) {
    next(error);
  }
};

/** POST /admin/platform/offers — create a GLOBAL, platform-funded offer (vendorId null). */
const createGlobalOffer = async (req, res, next) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const title = String(req.body.title || '').trim();
    if (!CODE_PATTERN.test(code)) return sendError(res, 422, 'Code must be 3–20 chars: A–Z, 0–9');
    if (!title) return sendError(res, 422, 'Title is required');
    if (!validateOffer(req.body, res)) return undefined;

    const clash = await PromoCode.findOne({ where: { code } });
    if (clash) return sendError(res, 409, `Code ${code} already exists`);

    const now = new Date();
    const validFrom = req.body.validFrom ? new Date(req.body.validFrom) : now;
    const validUntil = req.body.validUntil ? new Date(req.body.validUntil) : new Date(now.getTime() + 30 * 86400000);
    if (!(validUntil > validFrom)) return sendError(res, 422, 'The end date must be after the start date');

    const offer = await PromoCode.create({
      code, title, description: req.body.description || null,
      discountType: req.body.discountType || 'percentage',
      discountValue: Number(req.body.discountValue),
      maxDiscount: req.body.maxDiscount ? Number(req.body.maxDiscount) : null,
      minOrderAmount: Number(req.body.minOrderAmount) || 0,
      validFrom, validUntil,
      usageLimit: req.body.usageLimit ? parseInt(req.body.usageLimit, 10) : null,
      usagePerUser: parseInt(req.body.usagePerUser, 10) || 1,
      isNewUserOnly: !!req.body.isNewUserOnly,
      isUserSpecific: false,
      imageUrl: req.body.imageUrl || null,
      vendorId: null, // platform-funded, valid at any vendor
      isActive: req.body.isActive === undefined ? true : !!req.body.isActive,
    });
    await audit(req, { action: 'offer.create', entity: 'promo_code', entityId: offer.id, after: offer.toJSON() });
    return sendSuccess(res, 201, 'Global offer created', offer);
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /admin/platform/offers/:id — edit a global offer, or moderate any offer. For a
 * vendor-funded offer only moderation fields (isActive) are honoured; its economics stay
 * the vendor's. vendorId is immutable (funding source cannot be switched).
 */
const updateOffer = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid offer');
    const offer = await PromoCode.findByPk(req.params.id);
    if (!offer) return sendError(res, 404, 'Offer not found');
    const before = offer.toJSON();
    const b = req.body;

    if (offer.vendorId) {
      // Vendor-funded: moderation only.
      if (b.isActive !== undefined) offer.isActive = !!b.isActive;
    } else {
      if (!validateOffer(b, res, { partial: true })) return undefined;
      if (b.title !== undefined) { const t = String(b.title).trim(); if (!t) return sendError(res, 422, 'Title is required'); offer.title = t; }
      if (b.description !== undefined) offer.description = b.description || null;
      if (b.discountType !== undefined) offer.discountType = b.discountType;
      if (b.discountValue !== undefined) offer.discountValue = Number(b.discountValue);
      if (b.maxDiscount !== undefined) offer.maxDiscount = b.maxDiscount ? Number(b.maxDiscount) : null;
      if (b.minOrderAmount !== undefined) offer.minOrderAmount = Number(b.minOrderAmount) || 0;
      if (b.validFrom !== undefined) offer.validFrom = new Date(b.validFrom);
      if (b.validUntil !== undefined) offer.validUntil = new Date(b.validUntil);
      if (b.usageLimit !== undefined) offer.usageLimit = b.usageLimit ? parseInt(b.usageLimit, 10) : null;
      if (b.usagePerUser !== undefined) offer.usagePerUser = parseInt(b.usagePerUser, 10) || 1;
      if (b.isNewUserOnly !== undefined) offer.isNewUserOnly = !!b.isNewUserOnly;
      if (b.imageUrl !== undefined) offer.imageUrl = b.imageUrl || null;
      if (b.isActive !== undefined) offer.isActive = !!b.isActive;
      if (offer.validUntil <= offer.validFrom) return sendError(res, 422, 'The end date must be after the start date');
    }
    await offer.save();
    await audit(req, { action: 'offer.update', entity: 'promo_code', entityId: offer.id, before, after: offer.toJSON() });
    return sendSuccess(res, 200, 'Offer updated', offer);
  } catch (error) {
    next(error);
  }
};

module.exports = { listOffers, createGlobalOffer, updateOffer };
