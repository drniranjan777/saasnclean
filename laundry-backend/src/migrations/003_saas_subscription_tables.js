// SA-2: create the SaaS plan + vendor-subscription tables. Uses the models' own sync() so
// the DDL (columns, enum types, JSONB) always matches the models exactly; sync() is a
// CREATE-IF-NOT-EXISTS, so this is idempotent and a no-op where dev-sync already made them.
module.exports = async () => {
  const SaasPlan = require('../models/saas-plan.model');
  const VendorSubscription = require('../models/vendor-subscription.model');
  await SaasPlan.sync();
  await VendorSubscription.sync();
};
