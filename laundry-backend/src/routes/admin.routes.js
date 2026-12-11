const express = require('express');
const router = express.Router();
const adminController = require('../controllers/admin.controller');
const adminManage = require('../controllers/admin-manage.controller');
const driverController = require('../controllers/driver.controller');
const adminWallet = require('../controllers/admin-wallet.controller');
const gstController = require('../controllers/gst.controller');
const posController = require('../controllers/pos.controller');
const locationAdmin = require('../controllers/location-admin.controller');
const vendorAdmin = require('../controllers/vendor-admin.controller');
const marketplaceAdmin = require('../controllers/marketplace-admin.controller');
const financeAdmin = require('../controllers/finance-admin.controller');
const platform = require('../controllers/platform.controller');
const saasPlan = require('../controllers/saas-plan.controller');
const platformOffer = require('../controllers/platform-offer.controller');
const platformReport = require('../controllers/platform-report.controller');
const orderWorkflow = require('../controllers/order-workflow.controller');
const pickupAdmin = require('../controllers/pickup-admin.controller');
const billing = require('../controllers/billing.controller');
const receiving = require('../controllers/receiving.controller');
const settings = require('../controllers/settings.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/role.middleware');
const { body } = require('express-validator');
const { validate } = require('../middlewares/validation.middleware');

// Public - Admin login
router.post('/login', [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
], validate, adminController.adminLogin);

// ===== Admins and branch managers (managers only see their own location) =====
router.use(authenticate, authorize('admin', 'manager'));

router.get('/dashboard', adminController.getDashboardStats);
router.get('/users', adminController.getAllUsers); // customer lookup for POS
router.get('/gst', gstController.getGstSettings);
router.get('/locations', locationAdmin.getLocations);

// Delivery Boys CRUD
router.post('/delivery-boys', driverController.createDeliveryBoy);
router.get('/delivery-boys', driverController.getDeliveryBoys);
router.put('/delivery-boys/:id', driverController.updateDeliveryBoy);
router.delete('/delivery-boys/:id', driverController.deleteDeliveryBoy);

// Assign driver to booking
router.post('/bookings/:id/assign-driver', driverController.assignDriverToBooking);
// Order history: driver-app actions, staff status changes, driver assignment
// Order Management: tab counts, delivery / collection confirmation, corrections (admins only)
router.get('/bookings/status-counts', orderWorkflow.statusCounts);
router.post('/bookings/:id/deliver', orderWorkflow.confirmDelivered);
router.post('/bookings/:id/collect', orderWorkflow.confirmCollected);
router.post('/bookings/:id/correct-status', authorize('admin'), orderWorkflow.correctStatus);
router.get('/bookings/:id/events', require('../controllers/booking-event.controller').getBookingEvents);
// Bill a bulk pickup once its clothes are counted
router.put('/bookings/:id/bill', pickupAdmin.billBooking);

// Schedule Pickup: managers can read (their own store); changes are admin-only below
router.get('/pickup/summary', pickupAdmin.pickupSummary);
router.get('/pickup/settings', pickupAdmin.getPickupSettings);
router.get('/pickup/slots', pickupAdmin.listSlotsAdmin);
router.get('/pickup/slot-overrides', pickupAdmin.listSlotOverrides);
router.get('/pickup/date-exceptions', pickupAdmin.listDateExceptions);
router.get('/pickup/delivery-charges', pickupAdmin.listChargeRules);
router.get('/pickup/locations', pickupAdmin.listPickupLocations);

// POS (Offline Orders)
router.post('/pos/create-order', posController.createOfflineOrder);
router.get('/pos/orders', posController.getOfflineOrders);
router.get('/pos/orders/:id', posController.getOfflineOrderDetail);
router.patch('/pos/orders/:id/barcode-printed', posController.markBarcodePrinted);
router.post('/pos/scan-barcode', posController.scanBarcode);
router.get('/pos/stats', posController.getOfflineStats);

// Branch receiving: count what arrived against the pickup, record differences, approve them
router.get('/receiving/search', receiving.search);
router.get('/receiving/:id', receiving.getSheet);
router.post('/receiving/:id/verify', receiving.verify);
router.post('/receiving/:id/approve', receiving.approve);

// Individual garments: list, add, split quantities, clone / duplicate, edit, remove, processing status, tags
router.get('/bookings/:id/garments', billing.getGarments);
router.post('/bookings/:id/garments', billing.addGarment);
router.post('/bookings/:id/garments/expand', billing.expandGarments);
router.patch('/bookings/:id/garments/status', billing.setGarmentsStatus);
router.post('/bookings/:id/finalize-pricing', billing.finalizePricing);
router.post('/bookings/:id/reopen-pricing', billing.reopenPricing);
router.post('/bookings/:id/tags/print', billing.printTags);
router.get('/garments/by-tag/:tag', billing.garmentByTag);
router.post('/garments/:id/clone', billing.cloneGarment);
router.patch('/garments/:id', billing.updateGarment);
router.delete('/garments/:id', billing.removeGarment);
router.patch('/garments/:id/status', billing.setGarmentStatus);

// Invoices and payments
router.post('/bookings/:id/invoice', billing.generateInvoice);
router.get('/bookings/:id/invoice', billing.getInvoice);
router.get('/bookings/:id/payments', billing.getPayments);
router.post('/bookings/:id/payments', billing.collectPayment);
router.post('/invoices/:id/link', billing.invoicePrintLink);
router.post('/invoices/:id/cancel', billing.cancelInvoice);
router.get('/invoices/missing', billing.missingInvoices);

// Services (read), invoice & printing settings (managers: their own store's allowed fields)
router.get('/services', settings.listServices);
router.get('/invoice-settings', settings.getInvoiceSettings);
router.put('/invoice-settings', settings.saveInvoiceSettings);
router.post('/invoice-settings/preview', settings.previewSettings);

// ===== Super admin (platform owner) only — the Platform console =====
// Reachable only by super_admin; plain admins are blocked by the per-route guard even
// though the hierarchy lets them pass the admin-only block below.
router.get('/platform/overview', authorize('super_admin'), platform.getOverview);

// Vendor (tenant) management: list, detail, onboard-with-owner, edit, status, owner reset.
router.get('/platform/vendors', authorize('super_admin'), vendorAdmin.getVendors);
router.post('/platform/vendors', authorize('super_admin'), vendorAdmin.createVendorWithOwner);
router.get('/platform/vendors/:id', authorize('super_admin'), vendorAdmin.getVendor);
router.put('/platform/vendors/:id', authorize('super_admin'), vendorAdmin.updateVendor);
router.post('/platform/vendors/:id/approve', authorize('super_admin'), vendorAdmin.approveVendor);
router.post('/platform/vendors/:id/suspend', authorize('super_admin'), vendorAdmin.suspendVendor);
router.post('/platform/vendors/:id/reactivate', authorize('super_admin'), vendorAdmin.reactivateVendor);
router.post('/platform/vendors/:id/owner/reset', authorize('super_admin'), vendorAdmin.resetVendorOwner);
router.post('/platform/vendors/:id/plan', authorize('super_admin'), saasPlan.assignVendorPlan);

// SaaS subscription plans (tiers)
router.get('/platform/plans', authorize('super_admin'), saasPlan.getPlans);
router.post('/platform/plans', authorize('super_admin'), saasPlan.createPlan);
router.put('/platform/plans/:id', authorize('super_admin'), saasPlan.updatePlan);

// Platform finance extras (the rest reuse /admin/finance/*, which super_admin passes)
router.get('/platform/finance/transactions', authorize('super_admin'), financeAdmin.getTransactions);
router.post('/platform/finance/run-payout-cycle', authorize('super_admin'), financeAdmin.runPayoutCycle);

// Platform offers: global (platform-funded) CRUD + moderation of vendor-funded ones
router.get('/platform/offers', authorize('super_admin'), platformOffer.listOffers);
router.post('/platform/offers', authorize('super_admin'), platformOffer.createGlobalOffer);
router.put('/platform/offers/:id', authorize('super_admin'), platformOffer.updateOffer);

// Platform reports & dashboard
router.get('/platform/reports/overview', authorize('super_admin'), platformReport.getOverview);
router.get('/platform/reports/vendors', authorize('super_admin'), platformReport.getVendorReport);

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

// Integrations: Razorpay and Twilio (secrets encrypted, never returned)
// Payment gateway + OTP/SMS secrets are a platform-owner concern — super admin only (managed from the
// Platform console, never the vendor or the regular admin panel).
router.get('/integrations', authorize('super_admin'), settings.getIntegrations);
router.put('/integrations/:provider', authorize('super_admin'), settings.saveIntegration);
router.post('/integrations/:provider/test', authorize('super_admin'), settings.testIntegration);

// Vendors (tenants): onboarding and management by the platform admin
router.get('/vendors', vendorAdmin.getVendors);
router.post('/vendors', vendorAdmin.createVendor);
router.put('/vendors/:id', vendorAdmin.updateVendor);

// Marketplace: configurable store ranking weights
router.get('/marketplace/ranking-weights', marketplaceAdmin.getRanking);
router.put('/marketplace/ranking-weights', marketplaceAdmin.updateRanking);

// Financial platform: settings, commission rules, settlement, ledger, payouts.
router.get('/finance/settings', financeAdmin.getSettings);
router.put('/finance/settings', financeAdmin.updateSettings);
router.get('/finance/commission-rules', financeAdmin.listCommissionRules);
router.post('/finance/commission-rules', financeAdmin.createCommissionRule);
router.post('/finance/settlements/run', financeAdmin.runSettlement);
router.post('/finance/settlements/release', financeAdmin.releaseMatured);
router.get('/finance/settlements', financeAdmin.listSettlements);
router.get('/finance/ledger', financeAdmin.getLedger);
router.get('/finance/vendor-balance', financeAdmin.getVendorBalance);
router.get('/finance/withdrawals', financeAdmin.listWithdrawals);
router.post('/finance/withdrawals/:id/approve', financeAdmin.approveWithdrawal);
router.post('/finance/withdrawals/:id/reject', financeAdmin.rejectWithdrawal);
router.post('/finance/withdrawals/:id/mark-paid', financeAdmin.markWithdrawalPaid);
router.post('/finance/withdrawals/:id/fail', financeAdmin.failWithdrawal);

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
router.get('/drivers', adminController.getAllDrivers);
router.post('/assign-driver', adminController.assignDriver);
router.get('/reports/revenue', adminController.getRevenueReport);

// Category CRUD
router.post('/categories', adminManage.createCategory);
router.put('/categories/:id', adminManage.updateCategory);
router.delete('/categories/:id', adminManage.deleteCategory);

// Sub-category CRUD
router.post('/subcategories', adminManage.createSubCategory);
router.put('/subcategories/:id', adminManage.updateSubCategory);
router.delete('/subcategories/:id', adminManage.deleteSubCategory);

// Catalogue (Items) CRUD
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
router.get('/faqs', adminManage.listFaqs);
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
