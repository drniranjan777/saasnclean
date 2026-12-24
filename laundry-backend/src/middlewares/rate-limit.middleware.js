const { normalisePhone } = require('../utils/phone');

/**
 * Small fixed-window rate limiter kept in memory (no extra dependency). Good for one server instance; with
 * several instances behind a load balancer, move the counters to Redis or rate-limit at the proxy.
 */
const rateLimit = ({ windowMs, max, keyOf = (req) => req.ip, message = 'Too many requests. Please try again later.' }) => {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.reset <= now) hits.delete(key);
  }, windowMs);
  if (sweep.unref) sweep.unref();

  return (req, res, next) => {
    if (process.env.NODE_ENV === 'test') return next();
    const key = keyOf(req);
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ success: false, message });
    }
    return next();
  };
};

// OTP abuse protection (SMS pumping): per IP, and per mobile number for sends
const otpSendLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: 'Too many OTP requests from this device. Please try again later.' });
const otpPhoneLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 6,
  keyOf: (req) => `phone:${normalisePhone(req.body?.phone || '')}`,
  message: 'Too many OTP requests for this number. Please try again later.',
});
const otpVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: 'Too many attempts. Please try again later.' });

module.exports = { rateLimit, otpSendLimiter, otpPhoneLimiter, otpVerifyLimiter };
