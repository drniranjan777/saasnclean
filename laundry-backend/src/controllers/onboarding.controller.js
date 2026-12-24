const { sendSuccess } = require('../utils/response');
const storeAccount = require('../services/store-account.service');
const checkout = require('../services/gateway-checkout.service');
const OnboardingSlide = require('../models/onboarding.model');

/**
 * GET /api/v1/onboarding/slides
 * Get all active onboarding slides in order
 */
const getSlides = async (req, res, next) => {
  try {
    const slides = await OnboardingSlide.findAll({
      where: { isActive: true },
      order: [['sortOrder', 'ASC']],
      attributes: ['id', 'title', 'description', 'mediaUrl', 'mediaType', 'sortOrder'],
    });

    return sendSuccess(res, 200, 'Onboarding slides fetched', slides);
  } catch (error) {
    next(error);
  }
};

const storeConfig = async () => {
  const { code, currency, symbol, phone, tax, regions } = storeAccount.countryView(await storeAccount.readAccount());
  return { country: code, currency, currencySymbol: symbol, phone, tax, regions, payment: await checkout.publicGateway() };
};

/**
 * GET /api/v1/onboarding/app-config
 * Get app configuration (version, force update, maintenance mode, etc.)
 */
const getAppConfig = async (req, res, next) => {
  try {
    // Each client runs its own copy of this server: its name and contacts come from that copy's .env
    // A client with a name of its own never gets someone else's contacts: what isn't set stays empty
    const own = (value, old) => value || (process.env.APP_NAME ? null : old);
    const config = {
      appName: process.env.APP_NAME || 'NClean',
      tagline: process.env.APP_TAGLINE || 'Premium Ironing, Delivered to Your Door',
      minimumAppVersion: '1.0.0',
      latestAppVersion: '1.0.0',
      forceUpdate: false,
      maintenanceMode: false,
      supportPhone: own(process.env.SUPPORT_PHONE, '+919999999999'),
      supportEmail: own(process.env.SUPPORT_EMAIL, 'support@tallygen.com'),
      termsUrl: own(process.env.TERMS_URL, 'https://istreecare.com/terms'),
      privacyUrl: own(process.env.PRIVACY_URL, 'https://istreecare.com/privacy'),
      // Prices and online payment follow the business's country and the gateway its owner connected
      ...await storeConfig(),
    };

    return sendSuccess(res, 200, 'App config fetched', config);
  } catch (error) {
    next(error);
  }
};

module.exports = { getSlides, getAppConfig };
