const { Category, SubCategory, Item } = require('../models/category.model');
const { SubscriptionPlan } = require('../models/subscription.model');
const { WalletPackage } = require('../models/wallet.model');
const { PromoCode } = require('../models/promocode.model');
const Vendor = require('../models/vendor.model');
const ServiceablePincode = require('../models/serviceable-pincode.model');
const { Location } = require('../models/location.model');
const { Content, FAQ } = require('../models/content.model');
const { sendSuccess, sendError } = require('../utils/response');
const { scopedVendorId, canAccessVendor } = require('../utils/vendor-scope');

// Catalogue is per-vendor (MV-2): a merchant's writes are stamped with and limited to their own vendor;
// a platform admin (no vendor scope) creates under the default vendor and may edit any.
// ========== CATEGORIES ==========

const createCategory = async (req, res, next) => {
  try {
    const { name, slug, icon, imageUrl } = req.body;
    if (!name || !slug) return sendError(res, 422, 'Name and slug are required');

    const vendorId = scopedVendorId(req) || await Vendor.getDefaultVendorId();
    const exists = await Category.findOne({ where: { slug, vendorId } });
    if (exists) return sendError(res, 409, 'Category with this slug already exists');

    const category = await Category.create({ name, slug, icon, imageUrl, vendorId });
    return sendSuccess(res, 201, 'Category created', category);
  } catch (error) {
    next(error);
  }
};

const updateCategory = async (req, res, next) => {
  try {
    const category = await Category.findByPk(req.params.id);
    if (!category || !canAccessVendor(req, category.vendorId)) return sendError(res, 404, 'Category not found');

    const { name, slug, icon, imageUrl, isActive } = req.body;
    if (slug && slug !== category.slug) {
      const dup = await Category.findOne({ where: { slug, vendorId: category.vendorId } });
      if (dup) return sendError(res, 409, 'Category with this slug already exists');
    }
    await category.update({ name, slug, icon, imageUrl, isActive });
    return sendSuccess(res, 200, 'Category updated', category);
  } catch (error) {
    next(error);
  }
};

const deleteCategory = async (req, res, next) => {
  try {
    const category = await Category.findByPk(req.params.id);
    if (!category || !canAccessVendor(req, category.vendorId)) return sendError(res, 404, 'Category not found');

    await category.destroy();
    return sendSuccess(res, 200, 'Category deleted');
  } catch (error) {
    next(error);
  }
};

// ========== SUB-CATEGORIES ==========

const createSubCategory = async (req, res, next) => {
  try {
    const { categoryId, name, slug, color } = req.body;
    if (!categoryId || !name || !slug) return sendError(res, 422, 'Category, name, and slug are required');

    const category = await Category.findByPk(categoryId);
    if (!category || !canAccessVendor(req, category.vendorId)) return sendError(res, 404, 'Category not found');

    const subCat = await SubCategory.create({ categoryId, name, slug, color, isActive: true, vendorId: category.vendorId });
    return sendSuccess(res, 201, 'Sub-category created', subCat);
  } catch (error) {
    next(error);
  }
};

const updateSubCategory = async (req, res, next) => {
  try {
    const subCat = await SubCategory.findByPk(req.params.id);
    if (!subCat || !canAccessVendor(req, subCat.vendorId)) return sendError(res, 404, 'Sub-category not found');

    const { name, slug, color, isActive } = req.body;
    await subCat.update({ name, slug, color, isActive });
    return sendSuccess(res, 200, 'Sub-category updated', subCat);
  } catch (error) {
    next(error);
  }
};

const deleteSubCategory = async (req, res, next) => {
  try {
    const subCat = await SubCategory.findByPk(req.params.id);
    if (!subCat || !canAccessVendor(req, subCat.vendorId)) return sendError(res, 404, 'Sub-category not found');

    await subCat.destroy();
    return sendSuccess(res, 200, 'Sub-category deleted');
  } catch (error) {
    next(error);
  }
};

// ========== CATALOGUE (ITEMS) ==========

// Icon key from the admin panel's cloth icon library; '' or null = pick one from the item's name
const ICON_KEY = /^[a-z0-9_-]{1,40}$/;
const isIconValue = (icon) => icon === undefined || icon === null || icon === '' || (typeof icon === 'string' && ICON_KEY.test(icon));

const createItem = async (req, res, next) => {
  try {
    const { categoryId, subCategoryId, name, brand, description, imageUrl, icon, price, originalPrice, discountPercent, colors, sizes, isAddOn, isLimitedOffer } = req.body;
    if (!categoryId || !name || !price) return sendError(res, 422, 'Category, name, and price are required');
    if (!isIconValue(icon)) return sendError(res, 422, 'Icon must be a key from the icon library');

    const category = await Category.findByPk(categoryId);
    if (!category || !canAccessVendor(req, category.vendorId)) return sendError(res, 404, 'Category not found');

    const item = await Item.create({
      vendorId: category.vendorId,
      categoryId, subCategoryId: subCategoryId || null, name, brand, description, imageUrl,
      icon: icon || null,
      price: parseFloat(price),
      originalPrice: originalPrice ? parseFloat(originalPrice) : null,
      discountPercent: parseInt(discountPercent) || 0,
      colors: colors || null,
      sizes: sizes || null,
      isAddOn: isAddOn || false,
      isLimitedOffer: isLimitedOffer || false,
      isActive: true,
    });
    return sendSuccess(res, 201, 'Item created', item);
  } catch (error) {
    next(error);
  }
};

const updateItem = async (req, res, next) => {
  try {
    const item = await Item.findByPk(req.params.id);
    if (!item || !canAccessVendor(req, item.vendorId)) return sendError(res, 404, 'Item not found');

    const { name, brand, description, imageUrl, icon, price, originalPrice, discountPercent, colors, sizes, isAddOn, isLimitedOffer, isActive, subCategoryId } = req.body;
    if (!isIconValue(icon)) return sendError(res, 422, 'Icon must be a key from the icon library');
    await item.update({
      name, brand, description, imageUrl, subCategoryId,
      icon: icon === undefined ? undefined : (icon || null), // left out = keep the current icon

      price: price ? parseFloat(price) : item.price,
      originalPrice: originalPrice ? parseFloat(originalPrice) : item.originalPrice,
      discountPercent: discountPercent !== undefined ? parseInt(discountPercent) : item.discountPercent,
      colors, sizes, isAddOn, isLimitedOffer, isActive,
    });
    return sendSuccess(res, 200, 'Item updated', item);
  } catch (error) {
    next(error);
  }
};

const deleteItem = async (req, res, next) => {
  try {
    const item = await Item.findByPk(req.params.id);
    if (!item || !canAccessVendor(req, item.vendorId)) return sendError(res, 404, 'Item not found');

    await item.destroy();
    return sendSuccess(res, 200, 'Item deleted');
  } catch (error) {
    next(error);
  }
};

// ========== SUBSCRIPTION PLANS ==========

const createPlan = async (req, res, next) => {
  try {
    const { name, price, duration, durationType, description, features, freeDelivery, discountPercent, trialDays } = req.body;
    if (!name || !price) return sendError(res, 422, 'Name and price are required');

    const plan = await SubscriptionPlan.create({
      // Stamp the caller's vendor; a platform admin (no scope) falls through to NCLEAN via the model hook.
      vendorId: scopedVendorId(req) || undefined,
      name, price, duration: duration || 30, durationType: durationType || 'month',
      description, features: features || [], freeDelivery: freeDelivery || false,
      discountPercent: discountPercent || 0, trialDays: trialDays || 0, isActive: true,
    });
    return sendSuccess(res, 201, 'Plan created', plan);
  } catch (error) {
    next(error);
  }
};

const updatePlan = async (req, res, next) => {
  try {
    const plan = await SubscriptionPlan.findByPk(req.params.id);
    if (!plan || !canAccessVendor(req, plan.vendorId)) return sendError(res, 404, 'Plan not found');

    const { name, price, duration, durationType, description, features, freeDelivery, discountPercent, trialDays, isActive } = req.body;
    await plan.update({ name, price, duration, durationType, description, features, freeDelivery, discountPercent, trialDays, isActive });
    return sendSuccess(res, 200, 'Plan updated', plan);
  } catch (error) {
    next(error);
  }
};

const deletePlan = async (req, res, next) => {
  try {
    const plan = await SubscriptionPlan.findByPk(req.params.id);
    if (!plan || !canAccessVendor(req, plan.vendorId)) return sendError(res, 404, 'Plan not found');

    await plan.destroy();
    return sendSuccess(res, 200, 'Plan deleted');
  } catch (error) {
    next(error);
  }
};

// ========== WALLET PACKAGES ==========

const createPackage = async (req, res, next) => {
  try {
    const { name, payAmount, creditAmount, description } = req.body;
    if (!name || !payAmount || !creditAmount) return sendError(res, 422, 'Name, payAmount, and creditAmount are required');

    const bonusAmount = parseFloat(creditAmount) - parseFloat(payAmount);
    if (bonusAmount < 0) return sendError(res, 422, 'Credit amount must be >= pay amount');

    const pkg = await WalletPackage.create({
      name, payAmount, creditAmount, bonusAmount, description, isActive: true,
      vendorId: scopedVendorId(req) || await Vendor.getDefaultVendorId(),
    });
    return sendSuccess(res, 201, 'Package created', pkg);
  } catch (error) {
    next(error);
  }
};

const updatePackage = async (req, res, next) => {
  try {
    const pkg = await WalletPackage.findByPk(req.params.id);
    if (!pkg || !canAccessVendor(req, pkg.vendorId)) return sendError(res, 404, 'Package not found');

    const { name, payAmount, creditAmount, description, isActive } = req.body;
    const bonusAmount = creditAmount && payAmount ? parseFloat(creditAmount) - parseFloat(payAmount) : pkg.bonusAmount;
    await pkg.update({ name, payAmount, creditAmount, bonusAmount, description, isActive });
    return sendSuccess(res, 200, 'Package updated', pkg);
  } catch (error) {
    next(error);
  }
};

const deletePackage = async (req, res, next) => {
  try {
    const pkg = await WalletPackage.findByPk(req.params.id);
    if (!pkg || !canAccessVendor(req, pkg.vendorId)) return sendError(res, 404, 'Package not found');

    await pkg.destroy();
    return sendSuccess(res, 200, 'Package deleted');
  } catch (error) {
    next(error);
  }
};

// ========== PROMO CODES ==========

const createPromo = async (req, res, next) => {
  try {
    const { code, title, description, discountType, discountValue, maxDiscount, minOrderAmount, validDays, usageLimit, usagePerUser, isUserSpecific, isNewUserOnly, imageUrl, vendorId } = req.body;
    if (!code || !title || !discountValue) return sendError(res, 422, 'Code, title, and discountValue are required');

    const exists = await PromoCode.findOne({ where: { code: code.toUpperCase() } });
    if (exists) return sendError(res, 409, 'Promo code already exists');

    // A vendor-funded coupon (optional). null / omitted = a global NClean code.
    let promoVendorId = null;
    if (vendorId) {
      const vendor = await Vendor.findByPk(vendorId, { attributes: ['id'] });
      if (!vendor) return sendError(res, 404, 'Vendor not found');
      promoVendorId = vendor.id;
    }

    const now = new Date();
    const validUntil = new Date(now.getTime() + (parseInt(validDays) || 30) * 24 * 60 * 60 * 1000);

    const promo = await PromoCode.create({
      code: code.toUpperCase(),
      title,
      description,
      discountType: discountType || 'percentage',
      discountValue: parseFloat(discountValue),
      maxDiscount: maxDiscount ? parseFloat(maxDiscount) : null,
      minOrderAmount: parseFloat(minOrderAmount) || 0,
      validFrom: now,
      validUntil,
      usageLimit: usageLimit ? parseInt(usageLimit) : null,
      usagePerUser: parseInt(usagePerUser) || 1,
      isUserSpecific: isUserSpecific || false,
      isNewUserOnly: isNewUserOnly || false,
      imageUrl,
      vendorId: promoVendorId,
      isActive: true,
    });
    return sendSuccess(res, 201, 'Promo code created', promo);
  } catch (error) {
    next(error);
  }
};

const updatePromo = async (req, res, next) => {
  try {
    const promo = await PromoCode.findByPk(req.params.id);
    if (!promo) return sendError(res, 404, 'Promo code not found');

    const { title, description, discountType, discountValue, maxDiscount, minOrderAmount, validUntil, usageLimit, usagePerUser, isActive, isNewUserOnly } = req.body;
    await promo.update({
      title, description, discountType, discountValue, maxDiscount, minOrderAmount, validUntil, usageLimit, usagePerUser, isActive, isNewUserOnly,
    });
    return sendSuccess(res, 200, 'Promo code updated', promo);
  } catch (error) {
    next(error);
  }
};

const deletePromo = async (req, res, next) => {
  try {
    const promo = await PromoCode.findByPk(req.params.id);
    if (!promo) return sendError(res, 404, 'Promo code not found');

    await promo.destroy();
    return sendSuccess(res, 200, 'Promo code deleted');
  } catch (error) {
    next(error);
  }
};

// ========== SERVICEABLE PINCODES ==========

// The admin list: every pincode, inactive ones too, with the store that serves it.
// (The public /location/serviceable-areas list leaves out the store and inactive pincodes.)
const listPincodes = async (req, res, next) => {
  try {
    const vendorId = scopedVendorId(req); // merchant sees only its own serviceable areas; admin sees all
    const areas = await ServiceablePincode.findAll({
      where: vendorId ? { vendorId } : {},
      order: [['city', 'ASC'], ['pincode', 'ASC']],
    });
    return sendSuccess(res, 200, 'Serviceable areas fetched', areas);
  } catch (error) {
    next(error);
  }
};

const createPincode = async (req, res, next) => {
  try {
    const { pincode, city, state, area, deliveryDays, minimumOrder, locationId } = req.body;
    if (!pincode || !city) return sendError(res, 422, 'Pincode and city are required');

    // A chosen store must belong to the caller's vendor; the area is stamped with that vendor.
    let location = null;
    if (locationId) {
      location = await Location.findByPk(locationId);
      if (!location) return sendError(res, 404, 'Location not found');
      if (!canAccessVendor(req, location.vendorId)) return sendError(res, 403, 'That store belongs to another vendor');
    }
    const vendorId = scopedVendorId(req) || location?.vendorId || await Vendor.getDefaultVendorId();

    const exists = await ServiceablePincode.findOne({ where: { pincode, vendorId } });
    if (exists) return sendError(res, 409, 'Pincode already exists');

    const record = await ServiceablePincode.create({
      pincode, city, state, area, vendorId,
      locationId: locationId || null,
      deliveryDays: parseInt(deliveryDays) || 2,
      minimumOrder: parseFloat(minimumOrder) || 99,
      isActive: true,
    });
    return sendSuccess(res, 201, 'Pincode added', record);
  } catch (error) {
    next(error);
  }
};

const updatePincode = async (req, res, next) => {
  try {
    const record = await ServiceablePincode.findByPk(req.params.id);
    if (!record || !canAccessVendor(req, record.vendorId)) return sendError(res, 404, 'Pincode not found');

    const { pincode, city, state, area, deliveryDays, minimumOrder, isActive, locationId } = req.body;
    if (locationId) {
      const location = await Location.findByPk(locationId);
      if (!location) return sendError(res, 404, 'Location not found');
      if (!canAccessVendor(req, location.vendorId)) return sendError(res, 403, 'That store belongs to another vendor');
    }
    const changes = { pincode, city, state, area, deliveryDays, minimumOrder, isActive }; // vendorId is never reassigned
    if (locationId !== undefined) changes.locationId = locationId || null;
    await record.update(changes);
    return sendSuccess(res, 200, 'Pincode updated', record);
  } catch (error) {
    next(error);
  }
};

const deletePincode = async (req, res, next) => {
  try {
    const record = await ServiceablePincode.findByPk(req.params.id);
    if (!record || !canAccessVendor(req, record.vendorId)) return sendError(res, 404, 'Pincode not found');

    await record.destroy();
    return sendSuccess(res, 200, 'Pincode deleted');
  } catch (error) {
    next(error);
  }
};

// ========== CONTENT PAGES (Terms, Privacy, Disclaimer) ==========

const createContent = async (req, res, next) => {
  try {
    const { slug, title, content } = req.body;
    if (!slug || !title || !content) return sendError(res, 422, 'Slug, title, and content are required');

    const exists = await Content.findOne({ where: { slug } });
    if (exists) return sendError(res, 409, 'Content with this slug already exists');

    const record = await Content.create({ slug, title, content, isActive: true });
    return sendSuccess(res, 201, 'Content created', record);
  } catch (error) {
    next(error);
  }
};

const updateContent = async (req, res, next) => {
  try {
    const record = await Content.findByPk(req.params.id);
    if (!record) return sendError(res, 404, 'Content not found');

    const { title, content, isActive } = req.body;
    await record.update({ title, content, isActive });
    return sendSuccess(res, 200, 'Content updated', record);
  } catch (error) {
    next(error);
  }
};

const deleteContent = async (req, res, next) => {
  try {
    const record = await Content.findByPk(req.params.id);
    if (!record) return sendError(res, 404, 'Content not found');

    await record.destroy();
    return sendSuccess(res, 200, 'Content deleted');
  } catch (error) {
    next(error);
  }
};

// ========== FAQs (per-merchant; legal Content pages above stay platform-global) ==========

const listFaqs = async (req, res, next) => {
  try {
    const vendorId = scopedVendorId(req); // merchant manages only its own FAQ; admin sees all
    const faqs = await FAQ.findAll({
      where: vendorId ? { vendorId } : {},
      order: [['sortOrder', 'ASC']],
    });
    return sendSuccess(res, 200, 'FAQs fetched', faqs);
  } catch (error) {
    next(error);
  }
};

const createFaq = async (req, res, next) => {
  try {
    const { question, answer, category } = req.body;
    if (!question || !answer) return sendError(res, 422, 'Question and answer are required');

    const vendorId = scopedVendorId(req) || await Vendor.getDefaultVendorId();
    const maxOrder = await FAQ.max('sortOrder', { where: { vendorId } }) || 0;
    const faq = await FAQ.create({ question, answer, category, vendorId, sortOrder: maxOrder + 1, isActive: true });
    return sendSuccess(res, 201, 'FAQ created', faq);
  } catch (error) {
    next(error);
  }
};

const updateFaq = async (req, res, next) => {
  try {
    const faq = await FAQ.findByPk(req.params.id);
    if (!faq || !canAccessVendor(req, faq.vendorId)) return sendError(res, 404, 'FAQ not found');

    const { question, answer, category, sortOrder, isActive } = req.body;
    await faq.update({ question, answer, category, sortOrder, isActive });
    return sendSuccess(res, 200, 'FAQ updated', faq);
  } catch (error) {
    next(error);
  }
};

const deleteFaq = async (req, res, next) => {
  try {
    const faq = await FAQ.findByPk(req.params.id);
    if (!faq || !canAccessVendor(req, faq.vendorId)) return sendError(res, 404, 'FAQ not found');

    await faq.destroy();
    return sendSuccess(res, 200, 'FAQ deleted');
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createCategory, updateCategory, deleteCategory,
  createSubCategory, updateSubCategory, deleteSubCategory,
  createItem, updateItem, deleteItem,
  createPlan, updatePlan, deletePlan,
  createPackage, updatePackage, deletePackage,
  createPromo, updatePromo, deletePromo,
  listPincodes, createPincode, updatePincode, deletePincode,
  createContent, updateContent, deleteContent,
  listFaqs, createFaq, updateFaq, deleteFaq,
};
