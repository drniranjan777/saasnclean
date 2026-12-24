const { sendError } = require('../utils/response');
const account = require('../services/store-account.service');

/** Once the business's subscription has ended its staff can't see orders, so customers can't place or pay for new ones */
const storeOpen = async (req, res, next) => {
  try {
    if (await account.isLocked()) return sendError(res, 403, 'We are not taking new orders in the app right now. Please contact the store.');
    return next();
  } catch (error) { return next(error); }
};

module.exports = { storeOpen };
