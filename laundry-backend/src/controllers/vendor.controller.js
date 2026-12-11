const { Op, fn, col, literal } = require('sequelize');
const Vendor = require('../models/vendor.model');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { Booking, BookingItem, TimeSlot } = require('../models/booking.model');
const { PromoCode } = require('../models/promocode.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid, locationFilter } = require('../utils/location-scope');
const { vendorFilter, canAccessVendor } = require('../utils/vendor-scope');
const { staffOrderFilters, startOfIndiaDay } = require('../utils/booking-filters');
const { Withdrawal } = require('../models/finance.model');
const settlement = require('../services/settlement.service');
const withdrawalService = require('../services/withdrawal.service');
const entitlements = require('../services/entitlement.service');

// Every handler here runs for a vendor owner ('vendor') or their branch manager
// ('manager'), and is scoped to the caller's vendor (and, for a manager, their store).
const scopeWhere = (req) => ({ ...locationFilter(req), ...vendorFilter(req) });

const STAFF_FIELDS = ['id', 'name', 'email', 'phone', 'isActive', 'lastLoginAt', 'locationId'];
const ACTIVE_STATUSES = ['pending', 'confirmed', 'pickup_scheduled', 'picked_up', 'in_process', 'ready', 'out_for_delivery', 'ready_for_pickup'];

/** GET /api/v1/vendor/me — the acting vendor, role and (for a manager) store. */
const getMe = async (req, res, next) => {
  try {
    const vendor = await Vendor.findByPk(req.user.vendorId, { attributes: ['id', 'name', 'code', 'status', 'commissionPercent'] });
    const location = req.user.locationId
      ? await Location.findByPk(req.user.locationId, { attributes: ['id', 'name', 'code'] })
      : null;
    return sendSuccess(res, 200, 'Vendor context', { role: req.user.role, vendor, location });
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/vendor/entitlements — the vendor's plan, limits, features and current usage. */
const getEntitlements = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'Entitlements', await entitlements.usage(req.user.vendorId));
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/vendor/dashboard — KPIs scoped to the vendor (and store, for a manager). */
const getDashboard = async (req, res, next) => {
  try {
    const where = scopeWhere(req);
    const today = startOfIndiaDay();

    const [totalOrders, todayOrders, pendingOrders, paid, refunds, byStatusRows, customersRow, drivers] = await Promise.all([
      Booking.count({ where }),
      Booking.count({ where: { ...where, created_at: { [Op.gte]: today } } }),
      Booking.count({ where: { ...where, status: { [Op.in]: ACTIVE_STATUSES } } }),
      Booking.findOne({ where: { ...where, paymentStatus: 'paid' }, attributes: [[fn('COALESCE', fn('SUM', col('total')), 0), 'sum'], [fn('COUNT', col('id')), 'count']], raw: true }),
      Booking.findOne({ where: { ...where, paymentStatus: 'refunded' }, attributes: [[fn('COALESCE', fn('SUM', col('total')), 0), 'sum'], [fn('COUNT', col('id')), 'count']], raw: true }),
      Booking.findAll({ where, attributes: ['status', [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
      // Total Users = distinct customers who have ordered from this merchant — registered accounts (by user
      // id) plus walk-in POS customers that have no account (by phone), matching the Customers list.
      Booking.findOne({ where, attributes: [[fn('COUNT', fn('DISTINCT', literal('COALESCE("Booking"."user_id"::text, "Booking"."customer_phone")'))), 'n']], raw: true }),
      // Active Drivers = this merchant's delivery boys.
      User.count({ where: { role: 'driver', isActive: true, ...vendorFilter(req) } }),
    ]);

    const byStatus = {};
    for (const row of byStatusRows) byStatus[row.status] = Number(row.count);
    const customers = Number(customersRow?.n || 0);

    // Orders placed on each of the last 7 days (India time), online vs store — vendor-scoped, matching the
    // admin dashboard's trend so the merchant panel has the same view of its own volume.
    const firstDay = startOfIndiaDay();
    firstDay.setDate(firstDay.getDate() - 6);
    const dayExpr = literal("to_char((\"Booking\".\"created_at\" AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD')");
    const perDay = await Booking.findAll({
      where: { ...where, created_at: { [Op.gte]: firstDay } },
      attributes: [[dayExpr, 'day'], 'orderType', [fn('COUNT', col('id')), 'count']],
      group: [dayExpr, 'orderType'],
      raw: true,
    });
    const week = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(firstDay.getTime() + i * 86400000);
      const day = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const label = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' });
      const count = (type) => Number(perDay.find(r => String(r.day).slice(0, 10) === day && r.orderType === type)?.count || 0);
      week.push({ date: day, label, online: count('online'), offline: count('offline') });
    }

    return sendSuccess(res, 200, 'Dashboard', {
      orders: { total: totalOrders, today: todayOrders, pending: pendingOrders },
      revenue: Math.round(Number(paid.sum) * 100) / 100,
      paidOrders: Number(paid.count),
      customers,
      drivers,
      refunds: { count: Number(refunds.count), amount: Math.round(Number(refunds.sum) * 100) / 100 },
      byStatus,
      week,
    });
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/vendor/orders — vendor-scoped order list (reuses the staff filters). */
const getOrders = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const filters = staffOrderFilters(req);
    if (filters.error) return sendError(res, 422, filters.error);

    const { rows, count } = await Booking.findAndCountAll({
      where: filters.where,
      include: [
        { model: BookingItem, as: 'items' },
        { model: TimeSlot, as: 'timeSlot', attributes: ['label'] },
      ],
      distinct: true,
      order: [['created_at', 'DESC']],
      limit,
      offset: (page - 1) * limit,
    });

    return sendSuccess(res, 200, 'Orders fetched', {
      orders: rows, total: count, page, totalPages: Math.ceil(count / limit),
    });
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/vendor/orders/:id — one order, refused if it is another vendor's. */
const getOrderDetail = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid order');
    const booking = await Booking.findOne({
      where: { id: req.params.id, ...vendorFilter(req), ...locationFilter(req) },
      include: [{ model: BookingItem, as: 'items' }, { model: TimeSlot, as: 'timeSlot', attributes: ['label'] }],
    });
    if (!booking) return sendError(res, 404, 'Order not found');
    return sendSuccess(res, 200, 'Order', booking);
  } catch (error) {
    next(error);
  }
};

// ===== Promotions (vendor-funded coupons) =====

const listPromos = async (req, res, next) => {
  try {
    const promos = await PromoCode.findAll({ where: { vendorId: req.user.vendorId }, order: [['created_at', 'DESC']] });
    return sendSuccess(res, 200, 'Promotions fetched', promos);
  } catch (error) {
    next(error);
  }
};

const createPromo = async (req, res, next) => {
  try {
    const { code, title, description, discountType, discountValue, maxDiscount, minOrderAmount, validDays, usageLimit, usagePerUser } = req.body;
    if (!code || !title || discountValue === undefined) return sendError(res, 422, 'Code, title and discountValue are required');
    if (!['percentage', 'flat'].includes(discountType || 'percentage')) return sendError(res, 422, 'Unknown discount type');

    const exists = await PromoCode.findOne({ where: { code: String(code).toUpperCase() } });
    if (exists) return sendError(res, 409, 'Promo code already exists');

    await entitlements.assertCanAdd(req.user.vendorId, 'maxPromos'); // plan cap on promotions

    const now = new Date();
    const validUntil = new Date(now.getTime() + (parseInt(validDays, 10) || 30) * 24 * 60 * 60 * 1000);
    const promo = await PromoCode.create({
      code: String(code).toUpperCase(),
      title,
      description,
      discountType: discountType || 'percentage',
      discountValue: parseFloat(discountValue),
      maxDiscount: maxDiscount ? parseFloat(maxDiscount) : null,
      minOrderAmount: parseFloat(minOrderAmount) || 0,
      validFrom: now,
      validUntil,
      usageLimit: usageLimit ? parseInt(usageLimit, 10) : null,
      usagePerUser: parseInt(usagePerUser, 10) || 1,
      isUserSpecific: false,
      vendorId: req.user.vendorId, // always this vendor's coupon
      isActive: true,
    });
    return sendSuccess(res, 201, 'Promotion created', promo);
  } catch (error) {
    next(error);
  }
};

const updatePromo = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid promotion');
    const promo = await PromoCode.findByPk(req.params.id);
    if (!promo) return sendError(res, 404, 'Promotion not found');
    if (!canAccessVendor(req, promo.vendorId) || !promo.vendorId) {
      return sendError(res, 403, 'This promotion belongs to another vendor');
    }

    const { title, description, discountType, discountValue, maxDiscount, minOrderAmount, validUntil, usageLimit, usagePerUser, isActive } = req.body;
    await promo.update({ title, description, discountType, discountValue, maxDiscount, minOrderAmount, validUntil, usageLimit, usagePerUser, isActive });
    return sendSuccess(res, 200, 'Promotion updated', promo);
  } catch (error) {
    next(error);
  }
};

// ===== Staff =====

/** GET /api/v1/vendor/staff — branch managers in this vendor (a manager sees only themselves). */
const getStaff = async (req, res, next) => {
  try {
    const where = { role: 'manager', vendorId: req.user.vendorId };
    if (req.user.role === 'manager') where.id = req.user.id;
    const staff = await User.findAll({ where, attributes: STAFF_FIELDS, order: [['name', 'ASC']] });
    return sendSuccess(res, 200, 'Staff fetched', staff);
  } catch (error) {
    next(error);
  }
};

// ===== Finance (balance & payouts) =====

/** GET /api/v1/vendor/balance — pending / available / reserved / paid. */
const getBalance = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'Balance', await settlement.getVendorBalance(req.user.vendorId));
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/vendor/withdrawals — this vendor's payout requests. */
const listWithdrawals = async (req, res, next) => {
  try {
    const rows = await Withdrawal.findAll({ where: { vendorId: req.user.vendorId }, order: [['created_at', 'DESC']], limit: 200 });
    return sendSuccess(res, 200, 'Withdrawals', rows);
  } catch (error) {
    next(error);
  }
};

/** POST /api/v1/vendor/withdrawals — request a payout (owner only); reserves the amount. */
const requestWithdrawal = async (req, res, next) => {
  try {
    const { withdrawal, duplicate } = await withdrawalService.requestWithdrawal({
      vendorId: req.user.vendorId,
      amountRupees: req.body.amount,
      requestedBy: req.user.id,
      idempotencyKey: req.body.idempotencyKey || null,
      note: req.body.note || null,
    });
    return sendSuccess(res, duplicate ? 200 : 201, duplicate ? 'Existing request' : 'Withdrawal requested', withdrawal);
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

module.exports = { getMe, getEntitlements, getDashboard, getOrders, getOrderDetail, listPromos, createPromo, updatePromo, getStaff, getBalance, listWithdrawals, requestWithdrawal };
