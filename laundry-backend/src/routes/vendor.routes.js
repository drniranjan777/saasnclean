const express = require('express');
const router = express.Router();
const vendor = require('../controllers/vendor.controller');
const locationAdmin = require('../controllers/location-admin.controller');
const orderWorkflow = require('../controllers/order-workflow.controller');
const pos = require('../controllers/pos.controller');
const { authenticate } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/role.middleware');
const { attachLocationScope } = require('../middlewares/scope.middleware');

// Vendor self-service. Open to a vendor owner and their branch managers; every handler
// is scoped to the caller's vendor (and, for a manager, their store). Writes that only
// an owner should do are limited to the 'vendor' role.
router.use(authenticate, authorize('vendor', 'manager'));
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

module.exports = router;
