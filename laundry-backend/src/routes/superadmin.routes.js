const express = require('express');
const router = express.Router();
const superadmin = require('../controllers/superadmin.controller');
const settings = require('../controllers/settings.controller');
const otpSettings = require('../controllers/otp-settings.controller');
const reports = require('../controllers/report.controller');
const storeAccount = require('../controllers/store-account.controller');
const websiteAdmin = require('../controllers/website-admin.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/role.middleware');

/**
 * Super Admin (role 'superadmin', its own login): what the store pays us, OTP & SMS, reports and
 * integrations. Store admins and branch managers get 403 here, and the store login
 * (/admin/login) doesn't accept Super Admin accounts.
 */

// Failed sign-ins are limited in the controller (per address + email and per address)
router.post('/login', superadmin.login);
router.post('/pass/login', superadmin.passLogin); // our Super Admin, from the list of stores

router.use(authenticate, authorize('superadmin'));

router.get('/me', superadmin.me);

// Reports: every store report for all stores or one (?locationId=), plus the platform reports
router.get('/locations', reports.superLocations);
router.get('/reports', reports.superCatalogue);
router.get('/reports/:report', reports.superReport);

// The business's own account: country, its Monthly / Yearly plans, trial, end date and payments
router.get('/store-account', storeAccount.getAccount);
router.put('/store-account/country', storeAccount.saveCountry);
router.put('/store-account/plans/:period', storeAccount.savePlan);
router.post('/store-account/trial', storeAccount.startTrial);
router.post('/store-account/end-date', storeAccount.setEndDate);
router.post('/store-account/payments', storeAccount.recordManual);
router.post('/store-account/off', storeAccount.switchOff);
router.post('/store-account/months', storeAccount.giveMonths);
router.put('/store-account/limit', storeAccount.setLimit);

// Our website (ncleanpos.com): pages, articles, menus and sign-ups. Only on the server with WEBSITE_ENABLED=1.
router.get('/website', websiteAdmin.overview);
router.use('/website', websiteAdmin.onlyOurs);
router.get('/website/pages', websiteAdmin.pages);
router.post('/website/pages', websiteAdmin.create);
router.get('/website/pages/:id', websiteAdmin.page);
router.put('/website/pages/:id', websiteAdmin.save);
router.delete('/website/pages/:id', websiteAdmin.remove);
router.post('/website/pages/:id/:step(publish|unpublish|discard)', websiteAdmin.step);
router.put('/website/settings', websiteAdmin.settings);
router.get('/website/images', websiteAdmin.images);
router.post('/website/images', websiteAdmin.addImage);
router.get('/website/icons', websiteAdmin.listIcons);
router.post('/website/icons', websiteAdmin.addIcon);
router.put('/website/icons/:id', websiteAdmin.renameIcon);
router.delete('/website/icons/:id', websiteAdmin.removeIcon);
router.get('/website/demos', websiteAdmin.listDemos);
router.patch('/website/demos/:id', websiteAdmin.updateDemo);
router.delete('/website/demos/:id', websiteAdmin.removeDemo);
router.get('/website/deletions', websiteAdmin.listDeletions);
router.patch('/website/deletions/:id', websiteAdmin.updateDeletion);
router.delete('/website/deletions/:id', websiteAdmin.removeDeletion);
router.get('/website/demo-store', websiteAdmin.demoStore);
router.post('/website/demo-store/reset', websiteAdmin.resetDemoStore);
router.post('/website/demo-store/open', websiteAdmin.openDemoStore);
router.get('/website/stores', websiteAdmin.listStores);
router.post('/website/stores', websiteAdmin.createStore);
router.get('/website/stores/usage', websiteAdmin.storesUsage);
router.get('/website/stores/payments', websiteAdmin.storesPayments);
router.put('/website/stores/prices', websiteAdmin.saveSmsPrices);
router.post('/website/stores/:code/account', websiteAdmin.changeAccount);
router.patch('/website/stores/:code', websiteAdmin.switchStore);
router.post('/website/stores/:code/password', websiteAdmin.storePassword);
router.post('/website/stores/:code/open', websiteAdmin.openStore);
router.get('/website/accounts', websiteAdmin.accounts);
router.patch('/website/accounts/:id', websiteAdmin.updateAccount);

// OTP & SMS: static test OTP (no SMS, fixed code for test numbers) and paid-SMS limits
router.get('/otp-settings', otpSettings.getOtpSettings);
router.put('/otp-settings', otpSettings.saveOtpSettings);

// Integrations: Razorpay, Twilio and YourBulkSMS (secrets encrypted, never returned)
router.get('/integrations', settings.getIntegrations);
router.put('/integrations/platform_razorpay/webhook-address', settings.saveWebhookAddress);
router.put('/integrations/:provider', settings.saveIntegration);
router.post('/integrations/bulksms/import-env', settings.importBulkSmsEnv);
router.post('/integrations/:provider/test', settings.testIntegration);

module.exports = router;
