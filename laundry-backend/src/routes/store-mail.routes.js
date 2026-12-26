const router = require('express').Router();
const panelPassword = require('../services/panel-password.service');
const { rateLimit } = require('../middlewares/rate-limit.middleware');
const { fromStore, answer } = require('../middlewares/from-store.middleware');

/** Only on our own server: a store's server asks here for the email with a password link (services/panel-password.service.js) */
router.use(fromStore);
router.post('/ready', answer(panelPassword.canDeliver));
// Each store has a limit of its own, so one that is abused can't use up the emails of all
router.post('/password', rateLimit({ windowMs: 60 * 60 * 1000, max: 60, keyOf: (req) => req.body.code }), answer(panelPassword.deliver));

module.exports = router;
