const { TIME_ZONE } = require('../config/store-time');
const bcrypt = require('bcryptjs');
const User = require('../models/user.model');
const { Booking } = require('../models/booking.model');
const { Wallet } = require('../models/wallet.model');
const { Location } = require('../models/location.model');
const { generateToken, generateRefreshToken, verifyTrialTicket } = require('../config/jwt');
const accountDeletion = require('../services/account-deletion.service');
const { audit } = require('../services/audit.service');
const panelPassword = require('../services/panel-password.service');
const { sendSuccess, sendError } = require('../utils/response');
const { paging } = require('../utils/helpers');
const { locationFilter } = require('../utils/location-scope');
const { IN_INDIA } = require('../config/store-country');
const { searchDigits } = require('../utils/phone');
const { startOfIndiaDay } = require('../utils/booking-filters');
const { STAFF_ROLES: BRANCH_STAFF, isBranchRole } = require('../utils/roles');
const { Op, fn, col, literal, cast, where: sqlWhere } = require('sequelize');

/**
 * POST /api/v1/admin/login
 * Admin login with email + password
 */
const adminLogin = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // The owner and every branch user (manager, counter and workshop staff) share the store panel login
    const user = await panelPassword.findStoreUser(email);
    if (!user) {
      return sendError(res, 401, 'Invalid email or password');
    }

    if (!user.password) {
      return sendError(res, 401, 'Password not set for this account');
    }

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) {
      return sendError(res, 401, 'Invalid email or password');
    }

    if (!user.isActive) {
      return sendError(res, 403, 'Your account has been deactivated');
    }
    if (isBranchRole(user.role) && !user.location?.isActive) { // a branch user works only at an active store
      return sendError(res, 403, 'Your location is not active. Please contact the admin.');
    }

    // Update last login
    user.lastLoginAt = new Date();
    await user.save();

    const token = generateToken({ id: user.id, role: user.role, email: user.email });
    const refreshToken = generateRefreshToken({ id: user.id });

    return sendSuccess(res, 200, 'Login successful', {
      user: panelUser(user),
      token,
      refreshToken,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/trial-login  { ticket }
 * Only in a trial store: the owner comes from ncleanpos.com, already signed in there, with a pass that works once and
 * for a few minutes (made by laundry-trials, which keeps this store's secrets).
 */
const usedTickets = new Set();
const trialLogin = async (req, res, next) => {
  try {
    if (process.env.TRIAL_STORE !== '1') return sendError(res, 404, 'Not found');
    let pass;
    try { pass = verifyTrialTicket(req.body?.ticket); } catch { pass = null; }
    if (!pass || usedTickets.has(pass.jti)) return sendError(res, 401, 'This link has been used or is too old. Log in with your email and password.');
    usedTickets.add(pass.jti);
    const user = await User.findOne({ where: { role: 'admin', isActive: true }, order: [['created_at', 'ASC']] });
    if (!user) return sendError(res, 401, 'Invalid email or password');
    await user.update({ lastLoginAt: new Date() });
    return sendSuccess(res, 200, 'Login successful', { user: panelUser(user), token: generateToken({ id: user.id, role: user.role, email: user.email }), refreshToken: generateRefreshToken({ id: user.id }) });
  } catch (error) { return next(error); }
};

/** POST /api/v1/admin/password/forgot { email, language }: a link to choose a new password, by email */
const forgotPassword = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'If this email has an account, a link is on its way', await panelPassword.ask(req.body));
  } catch (error) { return error.statusCode ? sendError(res, error.statusCode, error.message) : next(error); }
};
/** POST /api/v1/admin/password/reset { token, password }: the link's page */
const resetPassword = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'Password changed', await panelPassword.reset(req.body));
  } catch (error) { return error.statusCode ? sendError(res, error.statusCode, error.message) : next(error); }
};

/** The store panel's copy of the signed-in user (the sign-in's user shape) */
const panelUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  avatar: user.avatar,
  location: user.location ? { id: user.location.id, name: user.location.name, code: user.location.code } : null,
});

/**
 * GET /api/v1/admin/me
 * The signed-in store user as they are now. The panel keeps the copy it got at sign-in and checks it against this
 * (on load and when the tab is shown again), so a level or store the owner changed on the Team page takes effect
 * without signing out. A switched-off account or a closed store never gets here (auth middleware: 403).
 */
const getMe = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.user.id, {
      attributes: ['id', 'name', 'email', 'phone', 'role', 'avatar'],
      include: [{ model: Location, as: 'location', attributes: ['id', 'name', 'code'] }],
    });
    if (!user) return sendError(res, 401, 'Invalid or expired token');
    return sendSuccess(res, 200, 'Signed-in user', panelUser(user));
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/dashboard
 */
const getDashboardStats = async (req, res, next) => {
  try {
    // Order figures follow the manager's / switcher's location; customers are shared by all locations
    const scope = locationFilter(req);
    const totalUsers = await User.count({ where: { role: 'customer', deletedAt: null } });
    const totalDrivers = await User.count({ where: { role: 'driver', ...scope } });
    const totalOrders = await Booking.count({ where: scope });
    const deliveredOrders = await Booking.count({ where: { ...scope, status: 'delivered' } });
    const pendingOrders = await Booking.count({ where: { ...scope, status: { [Op.in]: ['pending', 'confirmed'] } } });

    // Revenue (sum of paid bookings)
    const { sequelize } = require('../config/db');
    const revenueResult = await Booking.findOne({
      where: { ...scope, paymentStatus: 'paid' },
      attributes: [[sequelize.fn('SUM', sequelize.col('total')), 'totalRevenue']],
      raw: true,
    });

    // Orders placed on each of the last 7 days (India time), online vs store
    const firstDay = startOfIndiaDay();
    firstDay.setDate(firstDay.getDate() - 6);
    const dayExpr = literal(`to_char(("Booking"."created_at" AT TIME ZONE '${TIME_ZONE}')::date, 'YYYY-MM-DD')`);
    const perDay = await Booking.findAll({
      where: { ...scope, created_at: { [Op.gte]: firstDay } },
      attributes: [[dayExpr, 'day'], 'orderType', [fn('COUNT', col('id')), 'count']],
      group: [dayExpr, 'orderType'],
      raw: true,
    });
    const week = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(firstDay.getTime() + i * 86400000);
      const day = d.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
      const label = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', timeZone: TIME_ZONE });
      const count = (type) => Number(perDay.find(r => String(r.day).slice(0, 10) === day && r.orderType === type)?.count || 0);
      week.push({ date: day, label, online: count('online'), offline: count('offline') });
    }

    return sendSuccess(res, 200, 'Dashboard stats fetched', {
      users: totalUsers,
      drivers: totalDrivers,
      orders: totalOrders,
      deliveredOrders,
      pendingOrders,
      revenue: parseFloat(revenueResult?.totalRevenue || 0),
      week,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/users
 */
const getAllUsers = async (req, res, next) => {
  try {
    const { role, search, fromDate, toDate } = req.query;
    const { page, limit, offset } = paging(req.query);

    // Drivers (Delivery Boys) and branch staff (managers, counter and workshop staff: Team page) are managed on their
    // own pages (and the Super Admin isn't one of the store's users). The role is compared as text so the query works
    // whether or not the database has the newer enum values yet (migrations 035, 037), and an unknown ?role= finds nobody.
    // Branch users (the front desk's customer lookup) see customers only: the owner accounts (their store-panel login
    // email, phone, last sign-in) stay with the owner.
    const STAFF_ROLES = ['driver', 'superadmin', ...BRANCH_STAFF, ...(isBranchRole(req.user.role) ? ['admin'] : [])];
    const roleText = cast(col('User.role'), 'text');
    const where = {
      deletedAt: null,
      [Op.and]: [
        sqlWhere(roleText, { [Op.notIn]: STAFF_ROLES }),
        ...(role ? [sqlWhere(roleText, String(role))] : []),
      ],
    };
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { phone: { [Op.like]: `%${(!IN_INDIA && searchDigits(search)) || search}%` } },
        { email: { [Op.iLike]: `%${search}%` } },
      ];
    }
    if (fromDate || toDate) {
      where.created_at = {};
      if (fromDate) where.created_at[Op.gte] = new Date(fromDate);
      if (toDate) where.created_at[Op.lte] = new Date(toDate + 'T23:59:59');
    }

    const { rows, count } = await User.findAndCountAll({
      where,
      attributes: ['id', 'name', 'email', 'phone', 'role', 'isVerified', 'isActive', 'lastLoginAt'],
      order: [['created_at', 'DESC']],
      limit,
      offset,
    });

    return sendSuccess(res, 200, 'Users fetched', {
      users: rows,
      total: count,
      page,
      totalPages: Math.ceil(count / limit),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/drivers
 */
const getAllDrivers = async (req, res, next) => {
  try {
    const drivers = await User.findAll({
      where: { role: 'driver', ...locationFilter(req) },
      attributes: ['id', 'name', 'phone', 'email', 'isActive'],
      order: [['created_at', 'DESC']],
    });

    return sendSuccess(res, 200, 'Drivers fetched', drivers);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/assign-driver
 */
const assignDriver = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'Driver assigned');
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/users/:id
 * Get detailed user profile with orders, wallet, addresses
 */
const getUserDetail = async (req, res, next) => {
  try {
    const Address = require('../models/address.model');
    const Review = require('../models/review.model');
    const { UserSubscription } = require('../models/subscription.model');

    const user = await User.findByPk(req.params.id, {
      attributes: ['id', 'name', 'email', 'phone', 'countryCode', 'role', 'avatar', 'isVerified', 'isActive', 'isProfileComplete', 'lastLoginAt', 'deletedAt'],
    });

    // The Super Admin (platform account) isn't one of the store's users
    if (!user || user.role === 'superadmin' || user.deletedAt) return sendError(res, 404, 'User not found');

    // Get related data
    const [ordersCount, totalSpent, addresses, wallet, reviewsCount, subscription] = await Promise.all([
      Booking.count({ where: { userId: user.id } }),
      Booking.sum('total', { where: { userId: user.id, paymentStatus: 'paid' } }),
      Address.findAll({ where: { userId: user.id }, attributes: ['id', 'fullName', 'addressLine', 'city', 'pincode', 'isDefault'] }),
      Wallet.findOne({ where: { userId: user.id }, attributes: ['balance', 'totalCredited', 'totalDebited'] }),
      Review.count({ where: { userId: user.id } }),
      UserSubscription.findOne({ where: { userId: user.id, status: 'active' }, attributes: ['planId', 'status', 'endDate'] }),
    ]);

    // Recent orders
    const recentOrders = await Booking.findAll({
      where: { userId: user.id },
      attributes: ['id', 'orderNumber', 'total', 'status', 'pickupDate'],
      order: [['created_at', 'DESC']],
      limit: 5,
    });

    return sendSuccess(res, 200, 'User detail fetched', {
      user,
      stats: {
        ordersCount,
        totalSpent: parseFloat(totalSpent || 0),
        reviewsCount,
        walletBalance: wallet ? parseFloat(wallet.balance) : 0,
        walletTotalCredited: wallet ? parseFloat(wallet.totalCredited) : 0,
      },
      addresses,
      recentOrders,
      subscription,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/admin/users/:id/block
 * Block/Unblock a user
 */
const toggleBlockUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user || user.role === 'superadmin' || user.deletedAt) return sendError(res, 404, 'User not found');
    if (user.role === 'admin') return sendError(res, 403, 'Cannot block admin');

    user.isActive = !user.isActive;
    await user.save();

    return sendSuccess(res, 200, user.isActive ? 'User unblocked' : 'User blocked', {
      id: user.id,
      isActive: user.isActive,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/admin/users/:id
 * Delete a customer for good, for a request that came by phone or from our website. The owner only.
 */
const deleteCustomer = async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return sendError(res, 404, 'Customer not found');
    // The log says who deleted an account and when, not whose it was
    await accountDeletion.deleteCustomer(req.params.id, {
      inTransaction: (t) => audit(req, { action: 'customer.delete', entity: 'user', entityId: req.params.id }, t),
    });
    return sendSuccess(res, 200, 'Customer deleted');
  } catch (error) {
    if (error.details && error.statusCode === 409) return res.status(409).json({ success: false, message: error.message, data: error.details });
    next(error);
  }
};

module.exports = { deleteCustomer, adminLogin, forgotPassword, resetPassword, trialLogin, getMe, getDashboardStats, getAllUsers, getAllDrivers, assignDriver, getUserDetail, toggleBlockUser };
