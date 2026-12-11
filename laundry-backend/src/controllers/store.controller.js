const { Op } = require('sequelize');
const { Location } = require('../models/location.model');
const Vendor = require('../models/vendor.model');
const { Category, Item } = require('../models/category.model');
const { Service } = require('../models/billing.model');
const { PromoCode } = require('../models/promocode.model');
const ServiceablePincode = require('../models/serviceable-pincode.model');
const { FavoriteStore } = require('../models/marketplace.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { rankStores, withinServiceRadius, ratingsFor, isOpenNow } = require('../services/store-discovery.service');

const VENDOR_FIELDS = ['id', 'name', 'code', 'status'];
const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));

const parseOrigin = (req) => {
  const lat = num(req.query.lat);
  const lng = num(req.query.lng);
  if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
};

// Which of these store ids the signed-in customer has favourited.
const favoriteSet = async (req, storeIds) => {
  if (!req.user || !storeIds.length) return new Set();
  const rows = await FavoriteStore.findAll({ where: { userId: req.user.id, locationId: storeIds }, attributes: ['locationId'] });
  return new Set(rows.map((r) => r.locationId));
};

// A compact storefront card for discovery/search/favourites lists.
const toCard = (scored, favSet) => {
  const s = scored.store;
  return {
    id: s.id,
    name: s.name,
    code: s.code,
    vendor: s.vendor ? { id: s.vendor.id, name: s.vendor.name } : null,
    logoUrl: s.logoUrl,
    bannerUrl: s.bannerUrl,
    city: s.city,
    addressLine: s.addressLine,
    rating: scored.rating,
    distanceKm: scored.distanceKm,
    isOpen: scored.isOpen,
    isSponsored: scored.isSponsored,
    isFavorite: favSet.has(s.id),
  };
};

/**
 * GET /api/v1/stores/discover?lat&lng&limit
 * Nearby active stores, ranked (distance, rating, reliability, sponsored). Without
 * lat/lng it returns all active stores ranked by rating and reliability.
 */
const discover = async (req, res, next) => {
  try {
    const origin = parseOrigin(req);
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);

    const stores = await Location.findAll({
      where: { isActive: true },
      include: [{ model: Vendor, as: 'vendor', attributes: VENDOR_FIELDS, where: { isActive: true, status: 'active' }, required: false }],
    });
    // A store with a suspended / missing vendor is not shown in the marketplace.
    const candidates = stores
      .filter((s) => s.vendor && s.vendor.status === 'active')
      .filter((s) => withinServiceRadius(s, origin));

    const ranked = await rankStores(candidates, origin);
    const favSet = await favoriteSet(req, ranked.map((r) => r.store.id));
    return sendSuccess(res, 200, 'Stores fetched', ranked.slice(0, limit).map((r) => toCard(r, favSet)));
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/stores/search?q&lat&lng
 * Stores by name / vendor / city, plus catalogue categories and services whose name
 * matches (basic substring, case-insensitive; recent searches are kept by the app).
 */
const search = async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return sendError(res, 422, 'Type at least 2 characters to search');
    const like = `%${q}%`;
    const origin = parseOrigin(req);

    const stores = await Location.findAll({
      where: {
        isActive: true,
        [Op.or]: [
          { name: { [Op.iLike]: like } },
          { city: { [Op.iLike]: like } },
          { '$vendor.name$': { [Op.iLike]: like } },
        ],
      },
      include: [{ model: Vendor, as: 'vendor', attributes: VENDOR_FIELDS, where: { isActive: true, status: 'active' }, required: true }],
    });
    const ranked = await rankStores(stores.filter((s) => withinServiceRadius(s, origin)), origin);
    const favSet = await favoriteSet(req, ranked.map((r) => r.store.id));

    const [categories, services] = await Promise.all([
      Category.findAll({ where: { isActive: true, name: { [Op.iLike]: like } }, attributes: ['id', 'name', 'imageUrl'], limit: 10 }),
      Service.findAll({ where: { isActive: true, name: { [Op.iLike]: like } }, attributes: ['id', 'name'], limit: 10 }),
    ]);

    return sendSuccess(res, 200, 'Search results', {
      stores: ranked.map((r) => toCard(r, favSet)),
      categories,
      services,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/stores/:id
 * One store's storefront: branding, address, hours/open, rating, catalogue summary,
 * services, eligible offers and minimum order.
 */
const storefront = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid store');
    const store = await Location.findOne({
      where: { id: req.params.id, isActive: true },
      include: [{ model: Vendor, as: 'vendor', attributes: VENDOR_FIELDS }],
    });
    if (!store || !store.vendor || store.vendor.status !== 'active') return sendError(res, 404, 'Store not found');

    const { byStore } = await ratingsFor([store.id]);
    const rating = byStore.get(store.id) || { avg: 0, count: 0 };

    const now = new Date();
    const [categories, services, pincodes, offers, favSet] = await Promise.all([
      Category.findAll({ where: { isActive: true }, attributes: ['id', 'name', 'imageUrl', 'sortOrder'], order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
      Service.findAll({ where: { isActive: true }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
      ServiceablePincode.findAll({ where: { locationId: store.id, isActive: true }, attributes: ['minimumOrder', 'deliveryDays'] }),
      PromoCode.findAll({
        where: {
          isActive: true, isUserSpecific: false,
          validFrom: { [Op.lte]: now }, validUntil: { [Op.gt]: now },
          [Op.or]: [{ vendorId: null }, { vendorId: store.vendorId }],
        },
        attributes: ['id', 'code', 'title', 'discountType', 'discountValue', 'minOrderAmount', 'vendorId'],
        order: [['discountValue', 'DESC']],
      }),
      favoriteSet(req, [store.id]),
    ]);

    const minimumOrder = pincodes.length ? Math.min(...pincodes.map((p) => Number(p.minimumOrder))) : null;

    return sendSuccess(res, 200, 'Storefront fetched', {
      id: store.id,
      name: store.name,
      code: store.code,
      vendor: store.vendor ? { id: store.vendor.id, name: store.vendor.name } : null,
      logoUrl: store.logoUrl,
      bannerUrl: store.bannerUrl,
      description: store.description,
      address: { line: store.addressLine, city: store.city, state: store.state, pincode: store.pincode },
      phone: store.phone,
      hours: store.hours,
      isOpen: isOpenNow(store.hours, now),
      rating: { average: Math.round(rating.avg * 100) / 100, count: rating.count },
      isSponsored: !!store.isSponsored && (!store.sponsoredUntil || new Date(store.sponsoredUntil) > now),
      isFavorite: favSet.has(store.id),
      minimumOrder,
      categories,
      services,
      offers: offers.map((o) => ({ ...o.toJSON(), scope: o.vendorId ? 'store' : 'global' })),
    });
  } catch (error) {
    next(error);
  }
};

// ===== Store favourites =====

const listFavorites = async (req, res, next) => {
  try {
    const favs = await FavoriteStore.findAll({
      where: { userId: req.user.id },
      include: [{
        model: Location, as: 'location', where: { isActive: true }, required: true,
        include: [{ model: Vendor, as: 'vendor', attributes: VENDOR_FIELDS }],
      }],
      order: [['created_at', 'DESC']],
    });
    const stores = favs.map((f) => f.location);
    const ranked = await rankStores(stores, null);
    // Everything here is a favourite.
    return sendSuccess(res, 200, 'Favourite stores fetched', ranked.map((r) => toCard(r, new Set(stores.map((s) => s.id)))));
  } catch (error) {
    next(error);
  }
};

const addFavorite = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid store');
    const store = await Location.findOne({ where: { id: req.params.id, isActive: true }, attributes: ['id'] });
    if (!store) return sendError(res, 404, 'Store not found');
    const [fav, created] = await FavoriteStore.findOrCreate({
      where: { userId: req.user.id, locationId: store.id },
      defaults: { userId: req.user.id, locationId: store.id },
    });
    return sendSuccess(res, created ? 201 : 200, created ? 'Added to favourites' : 'Already a favourite', { id: fav.id, storeId: store.id });
  } catch (error) {
    next(error);
  }
};

const removeFavorite = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid store');
    const deleted = await FavoriteStore.destroy({ where: { userId: req.user.id, locationId: req.params.id } });
    if (!deleted) return sendError(res, 404, 'Store not in favourites');
    return sendSuccess(res, 200, 'Removed from favourites');
  } catch (error) {
    next(error);
  }
};

module.exports = { discover, search, storefront, listFavorites, addFavorite, removeFavorite };
