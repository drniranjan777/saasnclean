const express = require('express');
const router = express.Router();
const checkout = require('../services/gateway-checkout.service');
const { GatewayCheckout } = require('../models/store-account.model');
const { authenticate } = require('../middlewares/auth.middleware');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const logger = require('../utils/logger');

// A customer's payment on the gateway's own page (services/gateway-checkout.service.js). These addresses carry only
// the checkout's id, and nothing sent to them is believed: they make us ask the gateway.

const trySettle = async (id) => {
  if (!isUuid(id)) return null;
  try { return await checkout.settle(id); } catch (error) {
    logger.warn(`Checkout ${id} not checked: ${error.message}`);
    return GatewayCheckout.findByPk(id);
  }
};

const page = (title, text) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="font-family:system-ui,sans-serif;text-align:center;padding:64px 24px;color:#062C5A"><h1 style="font-size:22px">${title}</h1><p style="color:#555;font-size:16px">${text}</p></body></html>`;

/** The customer's browser comes back here (some gateways POST) */
router.all('/checkout/:id/return', async (req, res, next) => {
  try {
    const row = await trySettle(req.params.id);
    if (!row) return res.status(404).send(page('Payment not found', 'Please go back to the app.'));
    if (row.status === 'paid') return res.send(page('Payment received', 'Thank you. You can close this page and go back to the app.'));
    if (row.status === 'open' || row.status === 'review') return res.send(page('Checking your payment', 'You can close this page and go back to the app. If you paid, it shows there in a few minutes.'));
    return res.send(page('Payment not completed', 'Nothing was paid. Close this page and go back to the app to try again.'));
  } catch (error) { return next(error); }
});

/** The gateway's server */
router.post('/checkout/:id/callback', async (req, res) => {
  await trySettle(req.params.id).catch(() => {});
  res.json({ success: true });
});

/** GET /payments/checkout/:id: the app asks after the page closed. status: open | paid | failed | expired | review */
router.get('/checkout/:id', authenticate, async (req, res, next) => {
  try {
    const own = isUuid(req.params.id) && await GatewayCheckout.count({ where: { id: req.params.id, userId: req.user.id } });
    if (!own) return sendError(res, 404, 'Payment not found');
    const row = await trySettle(req.params.id);
    return sendSuccess(res, 200, 'Payment', { status: row.status, purpose: row.purpose, bookingId: row.bookingId });
  } catch (error) { return next(error); }
});

module.exports = router;
