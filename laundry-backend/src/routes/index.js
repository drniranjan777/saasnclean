const express = require('express');
const router = express.Router();

const authRoutes = require('./auth.routes');
const profileRoutes = require('./profile.routes');
const addressRoutes = require('./address.routes');
const locationRoutes = require('./location.routes');
const onboardingRoutes = require('./onboarding.routes');
const walletRoutes = require('./wallet.routes');
const subscriptionRoutes = require('./subscription.routes');
const promocodeRoutes = require('./promocode.routes');
const categoryRoutes = require('./category.routes');
const cartRoutes = require('./cart.routes');
const bookingRoutes = require('./booking.routes');
const pickupRoutes = require('./pickup.routes');
const reviewRoutes = require('./review.routes');
const contentRoutes = require('./content.routes');
const driverRoutes = require('./driver.routes');
const adminRoutes = require('./admin.routes');
const superadminRoutes = require('./superadmin.routes');
const printController = require('../controllers/print.controller');

router.use('/auth', authRoutes);
router.use('/profile', profileRoutes);
router.use('/addresses', addressRoutes);
router.use('/location', locationRoutes);
router.use('/onboarding', onboardingRoutes);
router.use('/wallet', walletRoutes);
router.use('/subscriptions', subscriptionRoutes);
router.use('/promocodes', promocodeRoutes);
router.use('/categories', categoryRoutes);
router.use('/cart', cartRoutes);
router.use('/bookings', bookingRoutes);
router.use('/pickups', pickupRoutes);
router.use('/reviews', reviewRoutes);
router.use('/content', contentRoutes);
router.use('/drivers', driverRoutes);
router.use('/admin', adminRoutes);
router.use('/payments', require('./payment.routes'));
router.use('/superadmin', superadminRoutes);
router.use('/website', require('./website.routes'));
router.use('/store-sms', require('./store-sms.routes'));
router.use('/store-mail', require('./store-mail.routes'));
router.use('/store-pay', require('./store-pay.routes'));
router.use('/store-icons', require('./store-icons.routes'));

// Printable invoice / tag pages from signed, expiring links (no login)
router.get('/print/invoice/:token', printController.invoicePage);
router.get('/invoice/:link', printController.customerInvoicePage); // links sent to customers before; now it is /invoice/… (app.js)
router.get('/print/tags/:token', printController.tagsPage);

module.exports = router;
