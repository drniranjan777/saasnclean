// Before the routes: an error in any of them must not stop the server
require('./utils/async-routes');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const routes = require('./routes');
const { errorHandler, notFoundHandler } = require('./middlewares/error.middleware');

const app = express();

// Behind a reverse proxy (live runs behind nginx) set TRUST_PROXY to the number of proxy hops, usually 1, so
// req.ip is the visitor's address: the OTP rate limits and auth audit log key on it. Without it every visitor
// shares the proxy's address and one bucket. Leave it unset when clients reach Node directly, or anyone could
// choose their own IP with an X-Forwarded-For header. 'true' is treated as 1 for the same reason.
if (process.env.TRUST_PROXY) {
  const hops = process.env.TRUST_PROXY.trim();
  app.set('trust proxy', hops === 'true' ? 1 : (/^\d+$/.test(hops) ? Number(hops) : hops));
} else if (process.env.NODE_ENV === 'production') {
  console.warn('TRUST_PROXY is not set: if this server is behind nginx, every visitor shares one address, so one person can use up the OTP and Super Admin sign-in limits for everyone. Set TRUST_PROXY=1 in .env.');
}

// Security middleware
app.use(helmet());

// CORS
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Location-Id', 'Idempotency-Key'],
}));

// Razorpay webhooks: the signature is computed over the raw body, so this route reads it before the JSON parser
app.post('/api/v1/payments/razorpay/webhook', express.raw({ type: '*/*', limit: '1mb' }), require('./controllers/webhook.controller').razorpayWebhook);

// Our own Razorpay account: the business's subscription
app.post('/api/v1/payments/platform/webhook', express.raw({ type: '*/*', limit: '1mb' }), require('./controllers/store-account.controller').webhook);

// Body parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Logging
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Static files (uploads)
// The shared admin panel shows them from its own address, so they may be loaded from other sites (helmet blocks that)
app.use('/uploads', helmet.crossOriginResourcePolicy({ policy: 'cross-origin' }), express.static(require('./services/upload.service').UPLOADS_DIR));

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date().toISOString() });
});

// The invoice link sent to customers
const { storeCurrency } = require('./middlewares/store-currency.middleware');
app.get('/invoice/:link', storeCurrency, require('./controllers/print.controller').customerInvoicePage);

// API routes
app.use('/api/v1', storeCurrency, routes);

// 404 handler
app.use(notFoundHandler);

// Global error handler
app.use(errorHandler);

module.exports = app;
