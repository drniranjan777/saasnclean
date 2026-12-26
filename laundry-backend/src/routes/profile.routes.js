const express = require('express');
const router = express.Router();
const profileController = require('../controllers/profile.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { body } = require('express-validator');
const { validate } = require('../middlewares/validation.middleware');
const { otpSendLimiter, otpPhoneLimiter, otpVerifyLimiter } = require('../middlewares/rate-limit.middleware');

router.use(authenticate);

router.get('/', profileController.getProfile);

router.put('/', [
  body('name').optional().trim().notEmpty().withMessage('Name cannot be empty'),
  body('email').optional().trim().isEmail().withMessage('Valid email is required'),
], validate, profileController.updateProfile);

router.put('/device-token', [
  body('deviceToken').notEmpty().withMessage('Device token is required'),
], validate, profileController.updateDeviceToken);

// Delete my account (services/account-deletion.service.js)
const ownPhone = (req, res, next) => { req.body = { phone: req.user.phone }; next(); }; // the limit per number counts the account's own
router.get('/deletion', profileController.getDeletion);
router.post('/deletion/otp', ownPhone, otpSendLimiter, otpPhoneLimiter, profileController.sendDeletionOtp);
router.delete('/', otpVerifyLimiter, [
  body('otp').trim().matches(/^\d{4,8}$/).withMessage('Enter the code we sent you'),
], validate, profileController.deleteProfile);

module.exports = router;
