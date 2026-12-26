const User = require('../models/user.model');
const Address = require('../models/address.model');
const Review = require('../models/review.model');
const { Wallet } = require('../models/wallet.model');
const { Booking } = require('../models/booking.model');
const { Location } = require('../models/location.model');
const accountDeletion = require('../services/account-deletion.service');
const authService = require('../services/auth.service');
const { sendSuccess, sendError } = require('../utils/response');

/**
 * GET /api/v1/profile
 * Get full profile with summary counts (for profile screen)
 */
const getProfile = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const user = await User.findByPk(userId, {
      attributes: ['id', 'name', 'email', 'phone', 'countryCode', 'avatar', 'role', 'isProfileComplete', 'isVerified'],
      // Staff (drivers, managers) see the store they work for; null for customers
      include: [{ model: Location, as: 'location', attributes: ['id', 'name', 'code', 'phone', 'addressLine', 'city', 'pincode'] }],
    });

    if (!user) return sendError(res, 404, 'User not found');

    // Get counts
    const [ordersCount, addressCount, reviewCount, wallet] = await Promise.all([
      Booking.count({ where: { userId } }),
      Address.count({ where: { userId } }),
      Review.count({ where: { userId } }),
      Wallet.findOne({ where: { userId }, attributes: ['balance'] }),
    ]);

    return sendSuccess(res, 200, 'Profile fetched', {
      user,
      summary: {
        ordersCount,
        addressCount,
        reviewCount,
        walletBalance: wallet ? parseFloat(wallet.balance) : 0,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/profile
 * Update profile
 */
const updateProfile = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) return sendError(res, 404, 'User not found');

    const { name, email, avatar } = req.body;

    if (name) user.name = name;
    if (email) user.email = email;
    if (avatar) user.avatar = avatar;

    // Mark profile as complete if name is set
    if (name && !user.isProfileComplete) {
      user.isProfileComplete = true;
    }

    await user.save();

    return sendSuccess(res, 200, 'Profile updated', {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatar: user.avatar,
      isProfileComplete: user.isProfileComplete,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/profile/device-token
 * Update device token for push notifications
 */
const updateDeviceToken = async (req, res, next) => {
  try {
    const { deviceToken } = req.body;
    await User.update({ deviceToken }, { where: { id: req.user.id } });
    return sendSuccess(res, 200, 'Device token updated');
  } catch (error) {
    next(error);
  }
};

/** Refused because something is open: the app shows what (data), older apps the message */
const refuseDeletion = (res, error, next) => {
  if (!error.details || error.statusCode !== 409) return next(error);
  return res.status(409).json({ success: false, message: error.message, data: error.details });
};

/**
 * GET /api/v1/profile/deletion
 * Can the account be deleted now, and what is in the way
 */
const getDeletion = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'Account deletion', await accountDeletion.check(req.user.id));
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/profile/deletion/otp
 * Text a code to the account's own number, to confirm the deletion with
 */
const sendDeletionOtp = async (req, res, next) => {
  try {
    await accountDeletion.assertDeletable(req.user.id);
    return sendSuccess(res, 200, 'OTP sent successfully', await authService.sendOtp({ phone: req.user.phone }, 'customer', { ip: req.ip }));
  } catch (error) {
    refuseDeletion(res, error, next);
  }
};

/**
 * DELETE /api/v1/profile
 * Delete the account for good, with the code just texted to its number
 */
const deleteProfile = async (req, res, next) => {
  try {
    await accountDeletion.assertDeletable(req.user.id); // before the code is used up
    try {
      await authService.verifyOtp({ phone: req.user.phone, otp: req.body.otp }, 'customer', { ip: req.ip });
    } catch (error) {
      // 401 would tell the app that its session ended
      if (error.statusCode === 401) error.statusCode = 422;
      throw error;
    }
    await accountDeletion.deleteCustomer(req.user.id);
    return sendSuccess(res, 200, 'Your account has been deleted');
  } catch (error) {
    refuseDeletion(res, error, next);
  }
};

module.exports = { getProfile, updateProfile, updateDeviceToken, getDeletion, sendDeletionOtp, deleteProfile };
