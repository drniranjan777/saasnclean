const { verifyToken } = require('../config/jwt');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { sendError } = require('../utils/response');
const { isBranchRole, isStoreRole } = require('../utils/roles');
const storeAccount = require('../services/store-account.service');

// What the store's users may still open once the business's subscription has ended: who they are, and renewing it
const OPEN_WHEN_ENDED = /^\/api\/v1\/admin\/(me|store-subscription)(\/|\?|$)/;

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 401, 'Access denied. No token provided.');
  }

  let decoded;
  try {
    decoded = verifyToken(authHeader.split(' ')[1]);
  } catch (error) {
    return sendError(res, 401, 'Invalid or expired token');
  }

  try {
    // Load the user on every request so blocking a user or changing their
    // role takes effect immediately instead of when their token expires.
    const user = await User.findByPk(decoded.id, {
      attributes: ['id', 'role', 'phone', 'email', 'isActive', 'locationId', 'deletedAt'],
    });
    if (!user || user.deletedAt) {
      return sendError(res, 401, 'Invalid or expired token');
    }
    if (!user.isActive) {
      return sendError(res, 403, 'Your account has been blocked. Please contact support.');
    }
    // A branch user (manager, counter or workshop staff) must have a store: without one they'd see no store, or
    // worse, be mistaken for the owner. Their store's removal sets location_id to NULL.
    if (isBranchRole(user.role) && !user.locationId) {
      return sendError(res, 403, 'Your account is not linked to a location. Please contact the admin.');
    }
    // ...and that store must be open: switching a store off ends its staff's sessions now, not when their token
    // expires (the sign-in refuses them too)
    if (isBranchRole(user.role)) {
      const store = await Location.findByPk(user.locationId, { attributes: ['id', 'isActive'] });
      if (!store?.isActive) {
        return sendError(res, 403, 'Your location is not active. Please contact the admin.');
      }
    }

    if (isStoreRole(user.role) && !OPEN_WHEN_ENDED.test(req.originalUrl) && await storeAccount.isLocked()) {
      return res.status(402).json({
        success: false, code: storeAccount.LOCKED_CODE,
        message: user.role === 'admin' ? 'Your subscription has ended. Renew it to continue.' : 'The store\'s subscription has ended. Please ask the owner to renew it.',
      });
    }

    req.user = { id: user.id, role: user.role, phone: user.phone, email: user.email, locationId: user.locationId };
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * For public endpoints that can personalise for a signed-in user (e.g. location prices).
 * Sets req.user = { id } when a valid token is sent; otherwise carries on anonymously.
 */
const optionalAuthenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      req.user = { id: verifyToken(authHeader.split(' ')[1]).id };
    } catch (error) {
      // Invalid or expired token: treat as anonymous
    }
  }
  next();
};

module.exports = { authenticate, optionalAuthenticate };
