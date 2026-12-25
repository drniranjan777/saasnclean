const express = require('express');
const router = express.Router();
const driverController = require('../controllers/driver.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/role.middleware');
const { body } = require('express-validator');
const { validate } = require('../middlewares/validation.middleware');
const { authValidation } = require('../validations/auth.validation');
const { otpSendLimiter, otpPhoneLimiter, otpVerifyLimiter, passwordLimiters } = require('../middlewares/rate-limit.middleware');

// Public - Driver app login with mobile OTP (only delivery boys created by a store; no sign-up).
// Token refresh and logout use /auth/refresh-token and /auth/logout.
router.post('/send-otp', otpSendLimiter, otpPhoneLimiter, authValidation.sendOtp, validate, driverController.driverSendOtp);
router.post('/verify-otp', otpVerifyLimiter, authValidation.verifyOtp, validate, driverController.driverVerifyOtp);
router.post('/resend-otp', otpSendLimiter, otpPhoneLimiter, authValidation.sendOtp, validate, driverController.driverResendOtp);

// Public - Driver login with email + password (older login, kept while the app moves to OTP)
router.post('/login', passwordLimiters, [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
], validate, driverController.driverLogin);

// Protected - Driver only
router.use(authenticate, authorize('driver'));

router.get('/stats', driverController.getDriverStats);
router.get('/my-orders', driverController.getMyOrders);
router.patch('/orders/:id/status', [
  body('status').isIn(['picked_up', 'in_process', 'out_for_delivery', 'delivered']).withMessage('Invalid status'),
], validate, driverController.updateOrderStatus);
router.post('/orders/:id/start-pickup', driverController.startOwnPickup);
// Services and garments for pickups; what was collected; delivery invoice, balance and collection
const partner = require('../controllers/partner.controller');
router.get('/catalogue', partner.getCatalogue);
router.put('/orders/:id/pickup-items', partner.savePickupItems);
router.get('/orders/:id/summary', partner.orderSummary);
router.post('/orders/:id/payments', partner.collectPayment);
router.get('/orders/:id/invoice-link', partner.invoiceLink);
// A pickup or delivery that couldn't be done (reason required)
router.post('/orders/:id/failed', driverController.reportFailedAttempt);

module.exports = router;
