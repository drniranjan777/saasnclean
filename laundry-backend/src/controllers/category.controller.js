const { Category, SubCategory, Item } = require('../models/category.model');
const { sendSuccess, sendError } = require('../utils/response');
const User = require('../models/user.model');
const { STORE_ROLES } = require('../utils/roles');
const { paging } = require('../utils/helpers');
const { Op } = require('sequelize');
const { resolveCatalogueLocationId, getUnavailableItemIds, applyLocationPrices } = require('../services/location.service');

/** Someone of the store: the panel also lists the items that only have a price per service */
const isStaff = async (req) => Boolean(req.user?.id && await User.count({ where: { id: req.user.id, isActive: true, role: STORE_ROLES } }));

/**
 * GET /api/v1/categories
 * Get all categories with sub-categories
 */
const getCategories = async (req, res, next) => {
  try {
    const categories = await Category.findAll({
      where: { isActive: true },
      include: [{
        model: SubCategory,
        as: 'subCategories',
        where: { isActive: true },
        required: false,
        order: [['sortOrder', 'ASC']],
      }],
      order: [['sortOrder', 'ASC']],
    });

    return sendSuccess(res, 200, 'Categories fetched', categories);
  } catch (error) {
    next(error);
  }
};

const ORDERABLE = { servicePricesOnly: false, perKg: false }; // what customers can put in the cart: it has a price for one piece

/**
 * GET /api/v1/categories/:categoryId/items
 * Get items by category with optional sub-category filter and search; categoryId 'all': of every category
 */
const getItems = async (req, res, next) => {
  try {
    const { categoryId } = req.params;
    const { subCategoryId, search, sort } = req.query;
    const { page, limit, offset } = paging(req.query);

    const locationId = await resolveCatalogueLocationId(req);
    const staff = await isStaff(req);
    const all = categoryId === 'all';
    const where = { ...(!all && { categoryId }), isActive: true, ...(!staff && ORDERABLE) };
    if (subCategoryId) where.subCategoryId = subCategoryId;
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { nameAr: { [Op.iLike]: `%${search}%` } },
        { brand: { [Op.iLike]: `%${search}%` } },
      ];
    }
    // Leave out items the location doesn't offer (in the query, so paging stays right)
    const hidden = await getUnavailableItemIds(locationId);
    if (hidden.length) where.id = { [Op.notIn]: hidden };

    // Sort options (price sorts use the catalogue base price)
    let order = [['sortOrder', 'ASC']];
    if (sort === 'price_low') order = [['price', 'ASC']];
    if (sort === 'price_high') order = [['price', 'DESC']];
    if (sort === 'rating') order = [['avgRating', 'DESC']];
    if (sort === 'discount') order = [['discountPercent', 'DESC']];
    if (all && !sort) order = [[{ model: Category, as: 'category' }, 'sortOrder', 'ASC'], [{ model: Category, as: 'category' }, 'name', 'ASC'], ...order, ['name', 'ASC'], ['id', 'ASC']];

    const { rows, count } = await Item.findAndCountAll({
      where,
      order,
      limit,
      offset,
      include: [
        { model: SubCategory, as: 'subCategory', attributes: ['id', 'name'] },
        ...(all ? [{ model: Category, as: 'category', attributes: ['id', 'name', 'icon'], where: { isActive: true } }] : []),
      ],
    });

    return sendSuccess(res, 200, 'Items fetched', {
      locationId,
      items: await applyLocationPrices(rows, locationId, { servicePriced: staff }),
      total: count,
      page,
      totalPages: Math.ceil(count / limit),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/categories/items/:itemId
 * Get single item detail
 */
const getItemById = async (req, res, next) => {
  try {
    const item = await Item.findOne({
      where: { id: req.params.itemId, isActive: true },
      include: [
        { model: Category, as: 'category', attributes: ['id', 'name'] },
        { model: SubCategory, as: 'subCategory', attributes: ['id', 'name'] },
      ],
    });

    if (!item) return sendError(res, 404, 'Item not found');

    const [priced] = await applyLocationPrices([item], await resolveCatalogueLocationId(req), { servicePriced: await isStaff(req) });
    if (!priced) return sendError(res, 404, 'This item is not available at your nearest store');
    return sendSuccess(res, 200, 'Item fetched', priced);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/categories/items/search
 * Search items across all categories
 */
const searchItems = async (req, res, next) => {
  try {
    const { q } = req.query;
    if (!q) return sendError(res, 400, 'Search query is required');

    const { page, limit, offset } = paging(req.query);

    const locationId = await resolveCatalogueLocationId(req);
    const staff = await isStaff(req);
    const where = {
      isActive: true,
      ...(!staff && ORDERABLE),
      [Op.or]: [
        { name: { [Op.iLike]: `%${q}%` } },
        { nameAr: { [Op.iLike]: `%${q}%` } },
        { brand: { [Op.iLike]: `%${q}%` } },
      ],
    };
    const hidden = await getUnavailableItemIds(locationId);
    if (hidden.length) where.id = { [Op.notIn]: hidden };

    const { rows, count } = await Item.findAndCountAll({
      where,
      include: [
        { model: Category, as: 'category', attributes: ['id', 'name'] },
        { model: SubCategory, as: 'subCategory', attributes: ['id', 'name'] },
      ],
      limit,
      offset,
      order: [['avgRating', 'DESC']],
    });

    return sendSuccess(res, 200, 'Search results', {
      locationId,
      items: await applyLocationPrices(rows, locationId, { servicePriced: staff }),
      total: count,
      page,
      totalPages: Math.ceil(count / limit),
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { getCategories, getItems, getItemById, searchItems };
