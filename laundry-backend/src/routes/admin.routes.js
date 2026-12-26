const express = require('express');
const router = express.Router();
const adminController = require('../controllers/admin.controller');
const adminManage = require('../controllers/admin-manage.controller');
const driverController = require('../controllers/driver.controller');
const adminWallet = require('../controllers/admin-wallet.controller');
const gstController = require('../controllers/gst.controller');
const posController = require('../controllers/pos.controller');
const posDrafts = require('../controllers/pos-draft.controller');
const locationAdmin = require('../controllers/location-admin.controller');
const orderWorkflow = require('../controllers/order-workflow.controller');
const pickupAdmin = require('../controllers/pickup-admin.controller');
const billing = require('../controllers/billing.controller');
const receiving = require('../controllers/receiving.controller');
const settings = require('../controllers/settings.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/role.middleware');
const { rateLimit, passwordLimiters, passwordLinkLimiters } = require('../middlewares/rate-limit.middleware');
const { body } = require('express-validator');
const { validate } = require('../middlewares/validation.middleware');
const { STORE_ROLES, ALL_STORE, FRONT, MGMT } = require('../utils/roles');
const staff = require('../controllers/staff.controller');
const reportController = require('../controllers/report.controller');
const storeAccount = require('../controllers/store-account.controller');
const usage = require('../services/usage.service');

// Public - Admin login
router.post('/login', passwordLimiters, [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
], validate, adminController.adminLogin);

router.post('/password/forgot', passwordLinkLimiters, [body('email').isEmail().withMessage('Valid email is required')], validate, adminController.forgotPassword);
router.post('/password/reset', rateLimit({ windowMs: 15 * 60 * 1000, max: 30 }), adminController.resetPassword);

router.post('/trial-login', rateLimit({ windowMs: 15 * 60 * 1000, max: 30 }), adminController.trialLogin);

// ===== Store panel: the owner and every branch user (branch users only ever see their own store) =====
// Each route below is limited further to the levels that may use it (the matrix in utils/roles.js and
// laundry-admin/src/utils/roles.js CAPS):
//   ALL   = owner, manager, counter staff, workshop staff (order board, processing, receiving count)
//   FRONT = owner, manager, counter staff (POS, accept, payments, invoices, handover, customer lookup)
//   MGMT  = owner, manager (dashboard, delivery partner changes, receiving approvals, store invoice settings, reports, the list of all invoices)
router.use(authenticate, authorize(...STORE_ROLES));
const all = authorize(...ALL_STORE);
const front = authorize(...FRONT);
const mgmt = authorize(...MGMT);

// The signed-in user as they are now (the panel re-reads its saved copy: level and store changes on the Team page)
router.get('/me', all, adminController.getMe);
// The business's subscription with us: everyone sees its state (these stay open after it ends), the owner renews it
router.get('/store-subscription', all, storeAccount.getMine);
router.post('/store-subscription/order', authorize('admin'), storeAccount.createOrder);
router.post('/store-subscription/verify', authorize('admin'), storeAccount.verify);
router.post('/store-subscription/check', authorize('admin'), storeAccount.check);
router.get('/dashboard', mgmt, adminController.getDashboardStats);
router.get('/users', front, adminController.getAllUsers); // customer lookup for POS
router.get('/gst', front, gstController.getGstSettings);
router.get('/locations', all, locationAdmin.getLocations);

// Delivery Boys: the front desk can list them (to assign one); only the owner / manager add or change them
router.post('/delivery-boys', mgmt, driverController.createDeliveryBoy);
router.get('/delivery-boys', front, driverController.getDeliveryBoys);
router.put('/delivery-boys/:id', mgmt, driverController.updateDeliveryBoy);
router.delete('/delivery-boys/:id', mgmt, driverController.deleteDeliveryBoy);

// Assign driver to booking
router.post('/bookings/:id/assign-driver', front, driverController.assignDriverToBooking);
// Order history: driver-app actions, staff status changes, driver assignment
// Order Management: tab counts, delivery / collection confirmation, corrections (admins only)
router.get('/bookings/status-counts', all, orderWorkflow.statusCounts);
router.get('/bookings/summary', all, orderWorkflow.orderSummary);
router.post('/bookings/:id/deliver', front, orderWorkflow.confirmDelivered);
router.post('/bookings/:id/collect', front, orderWorkflow.confirmCollected);
// The pickup boy left to collect an accepted app order
router.post('/bookings/:id/start-pickup', front, orderWorkflow.startPickupByStaff);
// Staff opened a customer's WhatsApp from an order: only counted (usage.service.js)
router.post('/whatsapp-opened', front, (req, res, next) => usage.whatsappOpened(req.user.id).then(() => res.status(200).json({ success: true, message: 'Counted' }), next));
// The cleaning step of an order in process, and taking back one's own last tap (everyone who moves orders)
router.patch('/bookings/:id/process-step', all, orderWorkflow.changeProcessStep);
router.post('/bookings/:id/undo', all, orderWorkflow.undoChange);
router.post('/bookings/:id/correct-status', authorize('admin'), orderWorkflow.correctStatus);
// Edit the pickup date / slot and the due date / time of an order (the order card's pencil)
router.patch('/bookings/:id/schedule', front, orderWorkflow.reschedule);
router.get('/bookings/:id/events', all, require('../controllers/booking-event.controller').getBookingEvents);
// Bill a bulk pickup once its clothes are counted
router.put('/bookings/:id/bill', front, pickupAdmin.billBooking);

// Schedule Pickup: the front desk can read (their own store); changes are admin-only below
router.get('/pickup/summary', front, pickupAdmin.pickupSummary);
router.get('/pickup/settings', front, pickupAdmin.getPickupSettings);
router.get('/pickup/slots', front, pickupAdmin.listSlotsAdmin);
router.get('/pickup/slot-overrides', front, pickupAdmin.listSlotOverrides);
router.get('/pickup/date-exceptions', front, pickupAdmin.listDateExceptions);
router.get('/pickup/delivery-charges', front, pickupAdmin.listChargeRules);
router.get('/pickup/locations', front, pickupAdmin.listPickupLocations);

// POS (Offline Orders): the front desk
router.post('/pos/create-order', front, posController.createOfflineOrder);
router.get('/pos/orders', front, posController.getOfflineOrders);
router.get('/pos/orders/:id', front, posController.getOfflineOrderDetail);
router.patch('/pos/orders/:id/barcode-printed', front, posController.markBarcodePrinted);
router.post('/pos/scan-barcode', front, posController.scanBarcode);
router.get('/pos/stats', front, posController.getOfflineStats);
// Counter billing page: the store's billing settings, customer lookup, and bills in progress (on hold, tags printed
// before payment)
router.get('/pos/config', front, posDrafts.getConfig);
router.get('/pos/customers', front, posDrafts.searchCustomers);
router.get('/pos/drafts', front, posDrafts.listDrafts);
router.post('/pos/drafts', front, posDrafts.createDraft);
router.put('/pos/drafts/:id', front, posDrafts.saveDraft);
router.delete('/pos/drafts/:id', front, posDrafts.deleteDraft);
router.post('/pos/drafts/:id/resume', front, posDrafts.resumeDraft);
router.post('/pos/drafts/:id/tags/print', front, posDrafts.printDraftTags);

// Branch receiving: anyone counts what arrived against the pickup; the owner / manager approve a difference
router.get('/receiving/search', all, receiving.search);
router.get('/receiving/:id', all, receiving.getSheet);
router.post('/receiving/:id/verify', all, receiving.verify);
router.post('/receiving/:id/approve', mgmt, receiving.approve);

// Individual garments: list, add, split quantities, clone / duplicate, edit, remove, processing status, tags.
// Workshop staff may list them, set their processing status and print tags; pricing changes are the front desk's.
router.get('/bookings/:id/garments', all, billing.getGarments);
router.post('/bookings/:id/garments', front, billing.addGarment);
router.post('/bookings/:id/garments/expand', front, billing.expandGarments);
router.patch('/bookings/:id/garments/status', all, billing.setGarmentsStatus);
router.post('/bookings/:id/finalize-pricing', front, billing.finalizePricing);
router.post('/bookings/:id/reopen-pricing', front, billing.reopenPricing);
router.post('/bookings/:id/tags/print', all, billing.printTags);
router.get('/garments/by-tag/:tag', all, billing.garmentByTag);
router.post('/garments/:id/clone', front, billing.cloneGarment);
router.patch('/garments/:id', front, billing.updateGarment);
router.delete('/garments/:id', front, billing.removeGarment);
router.patch('/garments/:id/status', all, billing.setGarmentStatus);

// Invoices and payments: the front desk
router.post('/bookings/:id/invoice', front, billing.generateInvoice);
router.get('/bookings/:id/invoice', front, billing.getInvoice);
router.get('/bookings/:id/payments', front, billing.getPayments);
router.post('/bookings/:id/payments', front, billing.collectPayment);
router.post('/invoices/:id/link', front, billing.invoicePrintLink);
router.post('/invoices/:id/cancel', front, billing.cancelInvoice);
router.get('/invoices/missing', front, billing.missingInvoices);
router.get('/invoices', mgmt, billing.listInvoices); // the Invoices page: every invoice, with search

// Services (read), invoice & printing settings: the front desk reads them (printing); the owner / manager change
// them (a manager: their own store's allowed fields)
router.get('/services', all, settings.listServices);
router.get('/catalogue-names', all, settings.catalogueNames);
router.get('/invoice-settings', front, settings.getInvoiceSettings);
router.put('/invoice-settings', mgmt, settings.saveInvoiceSettings);
router.post('/invoice-settings/preview', mgmt, settings.previewSettings);

// Reports: the owner (all stores, or the store picked in the switcher) and the branch manager (own store only)
router.get('/reports', mgmt, reportController.storeCatalogue);
router.get('/reports/:report', mgmt, reportController.storeReport);

// ===== Admin only =====
router.use(authorize('admin'));

// Service master and per-item service prices
router.post('/services', settings.createService);
router.put('/services/:id', settings.updateService);
router.delete('/services/:id', settings.deleteService);
router.get('/services/:id/prices', settings.getServicePrices);
router.put('/services/:id/prices', settings.updateServicePrices);
router.post('/invoice-settings/upload', settings.uploadBrandImage);
router.post('/invoices/backfill', billing.backfillInvoices);
router.post('/bookings/:id/refund-credit', billing.refundCredit);

// Payment gateway: the owner connects the business's own account with a gateway of their country, and only those
// (ownGateway): our own Razorpay account and SMS / OTP providers (Twilio, YourBulkSMS) and OTP & SMS are Super Admin only (superadmin.routes.js).
router.get('/payment-gateway', settings.getPaymentGateway);
router.put('/payment-gateway/:provider?', settings.ownGateway, settings.saveIntegration);
router.post('/payment-gateway/test', settings.ownGateway, settings.testIntegration); // Razorpay (older owner apps)
router.post('/payment-gateway/:provider/test', settings.ownGateway, settings.testIntegration);

// Store staff accounts (Team page): branch managers, counter staff and workshop staff of every store
router.get('/staff', staff.listStaff);
router.post('/staff', staff.createStaff);
router.put('/staff/:id', staff.updateStaff);

// Locations, branch managers, per-location prices and pickup slot capacity
router.post('/locations', locationAdmin.createLocation);
router.put('/locations/:id', locationAdmin.updateLocation);
router.delete('/locations/:id', locationAdmin.deleteLocation);
router.post('/locations/:id/managers', locationAdmin.createManager);
router.put('/managers/:id', locationAdmin.updateManager);
router.get('/locations/:id/prices', locationAdmin.getLocationPrices);
router.put('/locations/:id/prices', locationAdmin.updateLocationPrices);
router.get('/locations/:id/time-slots', locationAdmin.getLocationTimeSlots);
router.put('/locations/:id/time-slots', locationAdmin.updateLocationTimeSlots);
router.patch('/bookings/:id/location', locationAdmin.moveBooking);

// Users
router.get('/users/:id', adminController.getUserDetail);
router.patch('/users/:id/block', adminController.toggleBlockUser);
router.delete('/users/:id', adminController.deleteCustomer);
router.get('/drivers', adminController.getAllDrivers);
router.post('/assign-driver', adminController.assignDriver);

// Category CRUD
router.post('/categories', adminManage.createCategory);
router.put('/categories/:id', adminManage.updateCategory);
router.delete('/categories/:id', adminManage.deleteCategory);

// Sub-category CRUD
router.post('/subcategories', adminManage.createSubCategory);
router.put('/subcategories/:id', adminManage.updateSubCategory);
router.delete('/subcategories/:id', adminManage.deleteSubCategory);

// Catalogue (Items) CRUD
router.get('/icons', adminManage.listIcons);
router.post('/icons', adminManage.addIcon);
router.delete('/icons/:id', adminManage.removeIcon);
router.post('/items', adminManage.createItem);
router.put('/items/:id', adminManage.updateItem);
router.delete('/items/:id', adminManage.deleteItem);

// Subscription Plans CRUD
router.post('/plans', adminManage.createPlan);
router.put('/plans/:id', adminManage.updatePlan);
router.delete('/plans/:id', adminManage.deletePlan);

// Wallet Packages CRUD
router.post('/packages', adminManage.createPackage);
router.put('/packages/:id', adminManage.updatePackage);
router.delete('/packages/:id', adminManage.deletePackage);

// Promo Codes CRUD
router.post('/promos', adminManage.createPromo);
router.put('/promos/:id', adminManage.updatePromo);
router.delete('/promos/:id', adminManage.deletePromo);

// Serviceable Pincodes CRUD
router.get('/pincodes', adminManage.listPincodes);
router.post('/pincodes', adminManage.createPincode);
router.put('/pincodes/:id', adminManage.updatePincode);
router.delete('/pincodes/:id', adminManage.deletePincode);

// Content Pages CRUD (Terms, Disclaimer, Privacy, About)
router.post('/content', adminManage.createContent);
router.put('/content/:id', adminManage.updateContent);
router.delete('/content/:id', adminManage.deleteContent);

// FAQ CRUD
router.post('/faqs', adminManage.createFaq);
router.put('/faqs/:id', adminManage.updateFaq);
router.delete('/faqs/:id', adminManage.deleteFaq);

// Wallet Credits (Admin offer system)
router.post('/wallet/credit-user', adminWallet.creditUser);
router.post('/wallet/credit-bulk', adminWallet.creditBulk);
router.post('/wallet/debit-user', adminWallet.debitUser);
router.get('/wallet/credit-history', adminWallet.getCreditHistory);

// GST Settings
router.put('/gst', gstController.updateGstSettings);

// Schedule Pickup configuration (every change is written to the audit log)
router.put('/pickup/settings', pickupAdmin.updatePickupSettings);
router.post('/pickup/slots', pickupAdmin.createSlot);
router.put('/pickup/slots/:id', pickupAdmin.updateSlot);
router.delete('/pickup/slots/:id', pickupAdmin.deleteSlot);
router.put('/pickup/slot-overrides', pickupAdmin.saveSlotOverride);
router.delete('/pickup/slot-overrides/:id', pickupAdmin.deleteSlotOverride);
router.put('/pickup/date-exceptions', pickupAdmin.saveDateException);
router.delete('/pickup/date-exceptions/:id', pickupAdmin.deleteDateException);
router.post('/pickup/delivery-charges', pickupAdmin.createChargeRule);
router.put('/pickup/delivery-charges/:id', pickupAdmin.updateChargeRule);
router.delete('/pickup/delivery-charges/:id', pickupAdmin.deleteChargeRule);
router.put('/pickup/locations/:id', pickupAdmin.updatePickupLocation);
router.get('/pickup/audit-logs', pickupAdmin.listAuditLogs);

module.exports = router;
