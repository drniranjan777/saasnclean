const bcrypt = require('bcryptjs');
const User = require('../models/user.model');
const { Booking } = require('../models/booking.model');
const { Wallet } = require('../models/wallet.model');
const { Location } = require('../models/location.model');
const Vendor = require('../models/vendor.model');
const { generateToken, generateRefreshToken } = require('../config/jwt');
const { sendSuccess, sendError } = require('../utils/response');
const { locationFilter, isUuid } = require('../utils/location-scope');
const { scopedVendorId } = require('../utils/vendor-scope');
const { startOfIndiaDay } = require('../utils/booking-filters');
const { Op, fn, col, literal } = require('sequelize');

// The user ids that are a merchant's own customers (placed a booking at the merchant's stores), or null for
// a platform admin (no restriction). Lets the merchant panel's Customers list show only the merchant's buyers.
const vendorCustomerIds = async (req) => {
  const vendorId = scopedVendorId(req);
  if (!vendorId) return null;
  const rows = await Booking.findAll({
    where: { vendorId, userId: { [Op.ne]: null } },
    attributes: [[fn('DISTINCT', col('user_id')), 'userId']],
    raw: true,
  });
  return rows.map((r) => r.userId).filter(Boolean);
};

// Walk-in (POS) customers of a merchant: distinct phone numbers on the merchant's bookings that have NO
// linked account. Surfaced as read-only rows (id `guest:<phone>`) so the Customers list shows everyone the
// merchant has served at the counter, not only registered app users. Vendor scope only; [] for an admin.
const vendorGuestCustomers = async (req, { search, role } = {}) => {
  const vendorId = scopedVendorId(req);
  if (!vendorId) return [];
  if (role && role !== 'customer') return []; // walk-ins are always customers
  const where = { vendorId, userId: null, customerPhone: { [Op.ne]: null } };
  if (search) {
    where[Op.or] = [
      { customerName: { [Op.iLike]: `%${search}%` } },
      { customerPhone: { [Op.like]: `%${search}%` } },
    ];
  }
  const rows = await Booking.findAll({
    where,
    attributes: [
      'customerPhone',
      [fn('MAX', col('customer_name')), 'name'],
      [fn('COUNT', col('id')), 'orders'],
      [fn('MAX', col('created_at')), 'lastOrder'],
    ],
    group: ['customerPhone'],
    raw: true,
  });
  return rows.map((r) => ({
    id: `guest:${r.customerPhone}`,
    name: r.name || null,
    email: null,
    phone: r.customerPhone,
    role: 'customer',
    isVerified: false,
    isActive: true,
    isGuest: true,
    lastLoginAt: r.lastOrder || null,
    ordersCount: Number(r.orders),
  }));
};

/**
 * POST /api/v1/admin/login
 * Admin login with email + password
 */
const adminLogin = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Platform owner (super_admin), platform admins, vendor owners and branch managers
    // all share the admin panel login; the frontend routes each role to its own area.
    const user = await User.findOne({
      where: { email, role: { [Op.in]: ['super_admin', 'admin', 'manager', 'vendor'] } },
      include: [
        { model: Location, as: 'location', attributes: ['id', 'name', 'code', 'isActive'] },
        { model: Vendor, as: 'vendor', attributes: ['id', 'name', 'code', 'status', 'isActive'] },
      ],
    });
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
    if (user.role === 'manager' && !user.location?.isActive) {
      return sendError(res, 403, 'Your location is not active. Please contact the admin.');
    }
    if ((user.role === 'vendor' || user.role === 'manager') && user.vendor && (!user.vendor.isActive || user.vendor.status === 'suspended')) {
      return sendError(res, 403, 'Your vendor account is not active. Please contact the platform admin.');
    }

    // Update last login
    user.lastLoginAt = new Date();
    await user.save();

    const token = generateToken({ id: user.id, role: user.role, email: user.email });
    const refreshToken = generateRefreshToken({ id: user.id });

    return sendSuccess(res, 200, 'Login successful', {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        avatar: user.avatar,
        location: user.location ? { id: user.location.id, name: user.location.name, code: user.location.code } : null,
        // Vendor (tenant) context: null for a platform admin (sees all vendors).
        vendor: user.vendor ? { id: user.vendor.id, name: user.vendor.name, code: user.vendor.code, status: user.vendor.status } : null,
      },
      token,
      refreshToken,
    });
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
    const totalUsers = await User.count({ where: { role: 'customer' } });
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
    const dayExpr = literal("to_char((\"Booking\".\"created_at\" AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD')");
    const perDay = await Booking.findAll({
      where: { ...scope, created_at: { [Op.gte]: firstDay } },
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
    const { page = 1, limit = 20, role, search, fromDate, toDate } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    // Drivers (Delivery Boys) and branch managers (Locations) are managed on their own pages
    const STAFF_ROLES = ['driver', 'manager'];
    const where = { role: { [Op.notIn]: STAFF_ROLES } };
    if (role) where.role = { [Op.eq]: role, [Op.notIn]: STAFF_ROLES };
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { phone: { [Op.like]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } },
      ];
    }
    if (fromDate || toDate) {
      where.created_at = {};
      if (fromDate) where.created_at[Op.gte] = new Date(fromDate);
      if (toDate) where.created_at[Op.lte] = new Date(toDate + 'T23:59:59');
    }

    const ATTRS = ['id', 'name', 'email', 'phone', 'role', 'isVerified', 'isActive', 'lastLoginAt'];

    // A merchant sees only its own customers; a platform admin sees everyone.
    const custIds = await vendorCustomerIds(req);

    // Platform admin: straightforward DB-paginated list of accounts.
    if (!custIds) {
      const { rows, count } = await User.findAndCountAll({
        where, attributes: ATTRS, order: [['created_at', 'DESC']], limit: parseInt(limit), offset,
      });
      return sendSuccess(res, 200, 'Users fetched', {
        users: rows, total: count, page: parseInt(page), totalPages: Math.ceil(count / parseInt(limit)),
      });
    }

    // Merchant: merge registered customers with walk-in (POS) customers that have no account, then paginate
    // in memory — a single merchant's customer set is small. Walk-ins are read-only rows (id `guest:<phone>`).
    where.id = { [Op.in]: custIds };
    const registered = (await User.findAll({ where, attributes: ATTRS, order: [['created_at', 'DESC']] }))
      .map((u) => u.toJSON());
    const regPhones = new Set(registered.map((u) => u.phone).filter(Boolean));
    const guests = (await vendorGuestCustomers(req, { search, role })).filter((g) => !regPhones.has(g.phone));
    const merged = registered.concat(guests);

    const total = merged.length;
    const start = (parseInt(page) - 1) * parseInt(limit);
    const paged = merged.slice(start, start + parseInt(limit));
    return sendSuccess(res, 200, 'Users fetched', {
      users: paged, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) || 1,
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
 * GET /api/v1/admin/reports/revenue
 */
const getRevenueReport = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'Revenue report fetched', {});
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

    // Walk-in (POS) customers have no account — their list id is `guest:<phone>`, not a real user id.
    if (!isUuid(req.params.id)) return sendError(res, 404, 'User not found');

    const user = await User.findByPk(req.params.id, {
      attributes: ['id', 'name', 'email', 'phone', 'countryCode', 'role', 'avatar', 'isVerified', 'isActive', 'isProfileComplete', 'lastLoginAt'],
    });

    if (!user) return sendError(res, 404, 'User not found');

    // A merchant may only open its own customer, and sees order stats for its own stores only (the wallet
    // balance is global by design). A platform admin sees everything.
    const vendorId = scopedVendorId(req);
    if (vendorId) {
      const isCustomer = await Booking.count({ where: { userId: user.id, vendorId } });
      if (!isCustomer) return sendError(res, 404, 'User not found');
    }
    const bWhere = vendorId ? { vendorId } : {};

    // Get related data
    const [ordersCount, totalSpent, addresses, wallet, reviewsCount, subscription] = await Promise.all([
      Booking.count({ where: { userId: user.id, ...bWhere } }),
      Booking.sum('total', { where: { userId: user.id, paymentStatus: 'paid', ...bWhere } }),
      Address.findAll({ where: { userId: user.id }, attributes: ['id', 'fullName', 'addressLine', 'city', 'pincode', 'isDefault'] }),
      Wallet.findOne({ where: { userId: user.id }, attributes: ['balance', 'totalCredited', 'totalDebited'] }),
      Review.count({ where: { userId: user.id } }),
      UserSubscription.findOne({ where: { userId: user.id, status: 'active' }, attributes: ['planId', 'status', 'endDate'] }),
    ]);

    // Recent orders
    const recentOrders = await Booking.findAll({
      where: { userId: user.id, ...bWhere },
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
    if (!user) return sendError(res, 404, 'User not found');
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

module.exports = { adminLogin, getDashboardStats, getAllUsers, getAllDrivers, assignDriver, getRevenueReport, getUserDetail, toggleBlockUser };
