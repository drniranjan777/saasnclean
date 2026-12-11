const express = require('express');
const router = express.Router();
const vendor = require('../controllers/vendor.controller');
const locationAdmin = require('../controllers/location-admin.controller');
const orderWorkflow = require('../controllers/order-workflow.controller');
const pos = require('../controllers/pos.controller');
const driverController = require('../controllers/driver.controller');
const receiving = require('../controllers/receiving.controller');
const pickupAdmin = require('../controllers/pickup-admin.controller');
const bookingController = require('../controllers/booking.controller');
const bookingEvent = require('../controllers/booking-event.controller');
const categoryController = require('../controllers/category.controller');
const adminManage = require('../controllers/admin-manage.controller');
const adminController = require('../controllers/admin.controller');
const adminWallet = require('../controllers/admin-wallet.controller');
const walletController = require('../controllers/wallet.controller');
const gstController = require('../controllers/gst.controller');
const settingsController = require('../controllers/settings.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/role.middleware');
const { attachLocationScope, requireVendorScope } = require('../middlewares/scope.middleware');

// Vendor self-service. Open to a vendor owner and their branch managers; every handler
// is scoped to the caller's vendor (and, for a manager, their store). Writes that only
// an owner should do are limited to the 'vendor' role. requireVendorScope pins the whole
// router to the caller's vendor, so a merchant-panel endpoint is tenant-scoped by default.
router.use(authenticate, authorize('vendor', 'manager'), requireVendorScope);
const ownerOnly = authorize('vendor');

router.get('/me', vendor.getMe);
router.get('/entitlements', vendor.getEntitlements);
router.get('/dashboard', vendor.getDashboard);

// Orders (read). status-counts is declared before '/orders/:id' so it is not shadowed.
router.get('/orders/status-counts', orderWorkflow.statusCounts);
router.get('/orders/:id', vendor.getOrderDetail);
router.get('/orders', vendor.getOrders);

// Stores (branches). Reuses the vendor-scoped location controllers.
router.get('/stores', locationAdmin.getLocations);
router.post('/stores', ownerOnly, locationAdmin.createLocation);
router.put('/stores/:id', ownerOnly, locationAdmin.updateLocation);
router.get('/stores/:id/prices', locationAdmin.getLocationPrices);
router.put('/stores/:id/prices', ownerOnly, locationAdmin.updateLocationPrices);
router.get('/stores/:id/time-slots', locationAdmin.getLocationTimeSlots);
router.put('/stores/:id/time-slots', ownerOnly, locationAdmin.updateLocationTimeSlots);

// Staff (branch managers).
router.get('/staff', vendor.getStaff);
router.post('/stores/:id/managers', ownerOnly, locationAdmin.createManager);
router.put('/staff/:id', ownerOnly, locationAdmin.updateManager);

// Finance: balance and payout requests (requesting a payout is owner-only).
router.get('/balance', vendor.getBalance);
router.get('/withdrawals', vendor.listWithdrawals);
router.post('/withdrawals', ownerOnly, vendor.requestWithdrawal);

// Unified POS (counter billing), reusing the admin POS controller. Open to the vendor owner and their
// branch managers; attachLocationScope bounds every call to the caller's own stores, so a bill can only be
// raised for — and only orders of — the caller's vendor are read.
router.post('/pos/create-order', attachLocationScope, pos.createOfflineOrder);
router.get('/pos/orders', attachLocationScope, pos.getOfflineOrders);
router.get('/pos/stats', attachLocationScope, pos.getOfflineStats);
router.get('/pos/orders/:id', attachLocationScope, pos.getOfflineOrderDetail);
router.patch('/pos/orders/:id/barcode-printed', attachLocationScope, pos.markBarcodePrinted);
router.post('/pos/scan-barcode', attachLocationScope, pos.scanBarcode);

// Promotions (vendor-funded coupons).
router.get('/promos', vendor.listPromos);
router.post('/promos', ownerOnly, vendor.createPromo);
router.put('/promos/:id', ownerOnly, vendor.updatePromo);

// ===== Merchant operations (MV-1) =====
// These reuse the admin operations controllers, bounded to the caller's own stores by
// attachLocationScope (which sets req.scope.locationIds — the location-scoped controllers read it).
// The merchant panel's frontend reaches them by rewriting its /admin/* and /bookings calls to /vendor/*.

// Store directory for the merchant panel's LocationProvider (same scoped list as /stores).
router.get('/locations', attachLocationScope, locationAdmin.getLocations);

// Order Status: the staff order board, status moves, handovers, driver assignment, billing a bulk pickup.
// status-counts is declared before '/bookings/:id' so it is not shadowed.
router.get('/bookings/status-counts', attachLocationScope, orderWorkflow.statusCounts);
router.get('/bookings', attachLocationScope, bookingController.getBookings);
router.get('/bookings/:id', attachLocationScope, bookingController.getBookingById);
router.get('/bookings/:id/events', attachLocationScope, bookingEvent.getBookingEvents);
router.patch('/bookings/:id/status', attachLocationScope, bookingController.updateBookingStatus);
router.post('/bookings/:id/deliver', attachLocationScope, orderWorkflow.confirmDelivered);
router.post('/bookings/:id/collect', attachLocationScope, orderWorkflow.confirmCollected);
router.post('/bookings/:id/correct-status', ownerOnly, attachLocationScope, orderWorkflow.correctStatus);
router.post('/bookings/:id/assign-driver', attachLocationScope, driverController.assignDriverToBooking);
router.put('/bookings/:id/bill', attachLocationScope, pickupAdmin.billBooking);

// Delivery Boys: the merchant's own drivers, each tied to one of their stores.
router.get('/delivery-boys', attachLocationScope, driverController.getDeliveryBoys);
router.post('/delivery-boys', ownerOnly, attachLocationScope, driverController.createDeliveryBoy);
router.put('/delivery-boys/:id', ownerOnly, attachLocationScope, driverController.updateDeliveryBoy);
router.delete('/delivery-boys/:id', ownerOnly, attachLocationScope, driverController.deleteDeliveryBoy);

// Receiving: count what arrived against the pickup, record and approve the differences.
router.get('/receiving/search', attachLocationScope, receiving.search);
router.get('/receiving/:id', attachLocationScope, receiving.getSheet);
router.post('/receiving/:id/verify', attachLocationScope, receiving.verify);
router.post('/receiving/:id/approve', attachLocationScope, receiving.approve);

// Schedule Pickup (MV-1b): per-store config bounded to the merchant's stores. The master settings and the
// global time-slot windows are READ-ONLY here — no settings PUT, no slot create/update/delete, no audit log;
// those stay in the Platform (super-admin) console. Per-store writes are guarded by canAccessLocation, which
// also blocks a merchant from touching a global (all-stores) default.
router.get('/pickup/summary', attachLocationScope, pickupAdmin.pickupSummary);
router.get('/pickup/settings', attachLocationScope, pickupAdmin.getPickupSettings);
router.get('/pickup/slots', attachLocationScope, pickupAdmin.listSlotsAdmin);
router.get('/pickup/slot-overrides', attachLocationScope, pickupAdmin.listSlotOverrides);
router.get('/pickup/date-exceptions', attachLocationScope, pickupAdmin.listDateExceptions);
router.get('/pickup/delivery-charges', attachLocationScope, pickupAdmin.listChargeRules);
router.get('/pickup/locations', attachLocationScope, pickupAdmin.listPickupLocations);

router.put('/pickup/slot-overrides', ownerOnly, attachLocationScope, pickupAdmin.saveSlotOverride);
router.delete('/pickup/slot-overrides/:id', ownerOnly, attachLocationScope, pickupAdmin.deleteSlotOverride);
router.put('/pickup/date-exceptions', ownerOnly, attachLocationScope, pickupAdmin.saveDateException);
router.delete('/pickup/date-exceptions/:id', ownerOnly, attachLocationScope, pickupAdmin.deleteDateException);
router.post('/pickup/delivery-charges', ownerOnly, attachLocationScope, pickupAdmin.createChargeRule);
router.put('/pickup/delivery-charges/:id', ownerOnly, attachLocationScope, pickupAdmin.updateChargeRule);
router.delete('/pickup/delivery-charges/:id', ownerOnly, attachLocationScope, pickupAdmin.deleteChargeRule);
router.put('/pickup/locations/:id', ownerOnly, attachLocationScope, pickupAdmin.updatePickupLocation);

// Catalogue (MV-2): the merchant's own categories, sub-categories and items. Listing is vendor-scoped;
// the CRUD reuses the admin controllers, which stamp new rows with — and limit edits to — the caller's
// vendor. The reused admin catalogue pages call GET /categories + /categories/:id/items (the axios
// interceptor rewrites those to /vendor/categories* for a merchant session).
router.get('/categories', categoryController.listVendorCategories);
router.get('/categories/:categoryId/items', categoryController.listVendorItems);
router.post('/categories', ownerOnly, adminManage.createCategory);
router.put('/categories/:id', ownerOnly, adminManage.updateCategory);
router.delete('/categories/:id', ownerOnly, adminManage.deleteCategory);
router.post('/subcategories', ownerOnly, adminManage.createSubCategory);
router.put('/subcategories/:id', ownerOnly, adminManage.updateSubCategory);
router.delete('/subcategories/:id', ownerOnly, adminManage.deleteSubCategory);
router.post('/items', ownerOnly, adminManage.createItem);
router.put('/items/:id', ownerOnly, adminManage.updateItem);
router.delete('/items/:id', ownerOnly, adminManage.deleteItem);

// ===== Customers + Wallet (MV-3) =====
// The customer wallet BALANCE is global (one per user); MV-3 only makes packages and admin credits
// per-merchant. Customers = the merchant's own buyers; getAllUsers/getUserDetail scope to who ordered at
// its stores. The reused admin pages call /admin/users + /admin/wallet/* + /wallet/packages; the axios
// interceptor rewrites those to /vendor/* for a merchant session.
router.get('/users', adminController.getAllUsers);
router.get('/users/:id', adminController.getUserDetail);

// Wallet Packages: the merchant's own top-up offers.
router.get('/wallet/packages', walletController.listVendorPackages);
router.post('/packages', ownerOnly, adminManage.createPackage);
router.put('/packages/:id', ownerOnly, adminManage.updatePackage);
router.delete('/packages/:id', ownerOnly, adminManage.deletePackage);

// Subscription (wash) plans (MV-6): the merchant's own plans. The admin page's /admin/plans CRUD is
// rewritten to /vendor/plans; its plan list reuses GET /subscriptions/plans, which scopes to the caller's
// vendor. createPlan/updatePlan/deletePlan stamp and guard the caller's vendor.
router.post('/plans', ownerOnly, adminManage.createPlan);
router.put('/plans/:id', ownerOnly, adminManage.updatePlan);
router.delete('/plans/:id', ownerOnly, adminManage.deletePlan);

// Wallet Credits: grant/reverse credit for the merchant's own customers; each credit is tagged with the
// merchant, and the history shows only credits it funded. Bulk credit targets the merchant's customers only.
router.get('/wallet/credit-history', adminWallet.getCreditHistory);
router.post('/wallet/credit-user', ownerOnly, adminWallet.creditUser);
router.post('/wallet/credit-bulk', ownerOnly, adminWallet.creditBulk);
router.post('/wallet/debit-user', ownerOnly, adminWallet.debitUser);

// ===== Settings cluster (MV-4) =====
// Each is per-merchant and scoped to the caller's vendor. Invoice-printing settings use attachLocationScope so
// a merchant may only read/write its own stores' overrides (the platform global row stays super-admin-owned).
// Legal Content pages (terms/privacy/…) are NOT mounted here — they stay in the Platform console.

// GST settings (one row per vendor; feeds the merchant's own invoices).
router.get('/gst', gstController.getGstSettings);
router.put('/gst', ownerOnly, gstController.updateGstSettings);

// Services (wash types) + per-item service pricing.
router.get('/services', settingsController.listServices);
router.post('/services', ownerOnly, settingsController.createService);
router.put('/services/:id', ownerOnly, settingsController.updateService);
router.delete('/services/:id', ownerOnly, settingsController.deleteService);
router.get('/services/:id/prices', settingsController.getServicePrices);
router.put('/services/:id/prices', ownerOnly, settingsController.updateServicePrices);

// Invoice & printing settings (per store; the global default is read-only here).
router.get('/invoice-settings', attachLocationScope, settingsController.getInvoiceSettings);
router.put('/invoice-settings', ownerOnly, attachLocationScope, settingsController.saveInvoiceSettings);
router.post('/invoice-settings/preview', attachLocationScope, settingsController.previewSettings);
router.post('/invoice-settings/upload', ownerOnly, attachLocationScope, settingsController.uploadBrandImage);

// Serviceable areas (pincodes tied to the merchant's stores).
router.get('/pincodes', adminManage.listPincodes);
router.post('/pincodes', ownerOnly, adminManage.createPincode);
router.put('/pincodes/:id', ownerOnly, adminManage.updatePincode);
router.delete('/pincodes/:id', ownerOnly, adminManage.deletePincode);

// FAQ (per-merchant; legal content pages stay platform-owned).
router.get('/faqs', adminManage.listFaqs);
router.post('/faqs', ownerOnly, adminManage.createFaq);
router.put('/faqs/:id', ownerOnly, adminManage.updateFaq);
router.delete('/faqs/:id', ownerOnly, adminManage.deleteFaq);

module.exports = router;
