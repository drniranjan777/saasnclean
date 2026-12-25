const router = require('express').Router();
const icons = require('../services/icon.service');
const { fromStore, answer } = require('../middlewares/from-store.middleware');

/** Only on our own server: a store's server copies our icons from here (services/icon.service.js) */
router.use(fromStore);
router.post('/list', answer(icons.listShared));
router.post('/file', answer(icons.file));

module.exports = router;
