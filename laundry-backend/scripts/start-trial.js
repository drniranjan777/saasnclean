/**
 * A new client's country (STORE_COUNTRY) and 7-day trial. Run by new-client.js; running it again changes nothing.
 */
require('dotenv').config();
const { sequelize } = require('../src/config/db');
const { TIME_ZONE } = require('../src/config/store-time');
const account = require('../src/services/store-account.service');

const main = async () => {
  const now = await account.readAccount();
  if (now.billing === 'on') { console.log('The subscription has already started'); return; }
  await account.setCountry(process.env.STORE_COUNTRY || 'IN');
  const { PickupSettings } = require('../src/models/pickup.model');
  await PickupSettings.update({ timezone: TIME_ZONE }, { where: {} }); // the table was made with India's
  await account.startTrial();
  await account.setLimit(1); // more in the Super Admin → Store subscription
};

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => sequelize.close());
