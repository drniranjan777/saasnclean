const router = require('express').Router();
const storePay = require('../services/store-pay.service');
const { fromStore, answer } = require('../middlewares/from-store.middleware');

/** Only on our own server: a store's server takes its owner's subscription payment here (services/store-pay.service.js) */
router.use(fromStore);
router.post('/ready', answer(storePay.ready));
router.post('/order', answer(storePay.order));
router.post('/verify', answer(storePay.verify));
router.post('/find', answer(storePay.find));

module.exports = router;
