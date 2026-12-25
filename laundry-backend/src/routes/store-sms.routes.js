const router = require('express').Router();
const storeSms = require('../services/store-sms.service');
const { fromStore, answer } = require('../middlewares/from-store.middleware');

/** Only on our own server: a store's server asks here for the SMS with a login code (services/store-sms.service.js) */
router.use(fromStore);
router.post('/send', answer(storeSms.deliver));
router.post('/check', answer(storeSms.verify));

module.exports = router;
