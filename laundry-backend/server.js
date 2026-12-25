const app = require('./src/app');
const { connectDB, sequelize } = require('./src/config/db');
const env = require('./src/config/env');

// Load all model associations
require('./src/models/index');

const PORT = env.PORT || 5000;

// A store started by laundry-trials ends with it
if ((process.env.TRIAL_STORE === '1' || process.env.CLIENT_STORE === '1') && process.send) process.on('disconnect', () => process.exit(0));

const startServer = async () => {
  try {
    await connectDB();

    // Razorpay / Twilio settings saved in the admin panel (refreshed every few minutes)
    require('./src/services/integration.service').startIntegrationRefresh();

    // Subscription payments whose answer never reached us
    const storeAccount = require('./src/services/store-account.service');
    setInterval(() => storeAccount.checkOpenPayments().catch(() => {}), 10 * 60 * 1000).unref();
    // Customers' payments on a gateway's own page
    const gatewayCheckout = require('./src/services/gateway-checkout.service');
    setInterval(() => gatewayCheckout.settleOpen().catch(() => {}), 3 * 60 * 1000).unref();

    // Sync models (creates tables if they don't exist)
    if (env.NODE_ENV === 'development') {
      await sequelize.sync({ alter: false });
    }

    const server = app.listen(PORT, process.env.HOST || undefined, () => {
      console.log(`Server running in ${env.NODE_ENV} mode on port ${PORT}`);
      console.log(`Health check: http://localhost:${PORT}/health`);
      console.log(`API Base URL: http://localhost:${PORT}/api/v1`);
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`Port ${PORT} is already in use. Try a different port or kill the existing process.`);
      } else {
        console.error('Server error:', err.message);
      }
      process.exit(1);
    });

    // A restart or an update: finish the requests being answered (a payment, say), then stop
    const stop = () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
      setTimeout(() => process.exit(0), 10000).unref();
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
  } catch (error) {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  }
};

startServer();
