const express = require('express');
const router = express.Router();
const c = require('../controllers/website.controller');
const { rateLimit } = require('../middlewares/rate-limit.middleware');

/** Our own website's API: nothing here on a client's server (WEBSITE_ENABLED) */
const MIN = 60 * 1000;
const message = 'Too many tries. Please wait a few minutes and try again.';
const byEmail = (req) => `email:${String(req.body?.email || '').trim().toLowerCase().slice(0, 254)}`;
const emails = [rateLimit({ windowMs: 60 * MIN, max: 12, message })];
const codes = rateLimit({ windowMs: 15 * MIN, max: 30, message });
const logins = [rateLimit({ windowMs: 15 * MIN, max: 30, message }), rateLimit({ windowMs: 15 * MIN, max: 10, keyOf: (req) => `${req.ip}|${byEmail(req)}`, message })];

router.use(c.onlyOurs);
router.get('/site', c.site);
router.get('/page', c.page);

router.post('/demo', emails, c.askDemo);
router.post('/demo/verify', codes, c.confirmDemo);
router.post('/demo/open', rateLimit({ windowMs: 15 * MIN, max: 150, message }), c.openDemo);
router.post('/delete-account', rateLimit({ windowMs: 60 * MIN, max: 10, message }), c.askDeletion);
router.post('/signup', emails, c.signUp);
router.post('/resend', emails, c.resend);
router.post('/verify', codes, c.verify);
router.post('/login', logins, c.logIn);
router.post('/password/forgot', emails, c.forgot);
router.post('/password/reset', codes, c.reset);
router.post('/logout', c.logOut);

router.use('/me', c.signedIn);
router.get('/me', c.me);
router.put('/me', c.saveMe);
router.put('/me/password', codes, c.savePassword);
router.put('/me/workspace', c.saveWorkspace);
router.post('/me/plan', c.askPlan);
router.post('/me/store', rateLimit({ windowMs: 15 * MIN, max: 30, message }), c.openStore);

module.exports = router;
