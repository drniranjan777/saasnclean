const express = require('express');
const router = express.Router();
const website = require('../services/website.service');
const storeSms = require('../services/store-sms.service');
const { sendSuccess, sendError } = require('../utils/response');

/** Only on our own server: a store's server asks here for the SMS with a login code (services/store-sms.service.js) */
router.use((req, res, next) => {
  if (!website.enabled()) return sendError(res, 404, 'Not found');
  const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
  return storeSms.allowed(req.body?.code, token) ? next() : sendError(res, 401, 'Not allowed');
});
const answer = (work) => async (req, res, next) => {
  try { return sendSuccess(res, 200, 'Done', await work(req.body)); } catch (e) { return e.statusCode ? sendError(res, e.statusCode, e.message) : next(e); }
};
router.post('/send', answer(storeSms.deliver));
router.post('/check', answer(storeSms.verify));

module.exports = router;
