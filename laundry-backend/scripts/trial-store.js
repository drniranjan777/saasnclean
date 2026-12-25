/**
 * Finishes a trial store made by laundry-trials: its owner, name, country and end date. TRIAL_OWNER holds
 * { name, laundry, country, region, email, phone, passwordHash, endsAt }. Only ever run on a trial's new database.
 * The demo store (DEMO_STORE=1) never ends, and gives the owner's id: whoever is signed in stays so after a reset.
 */
const { sequelize } = require('../src/config/db');
require('../src/models/index');
const User = require('../src/models/user.model');
const { Location } = require('../src/models/location.model');
const { PickupSettings } = require('../src/models/pickup.model');
const { StoreAccount } = require('../src/models/store-account.model');
const { TIME_ZONE } = require('../src/config/store-time');
const { DIAL, normalisePhone } = require('../src/utils/phone');
const account = require('../src/services/store-account.service');

const DEMO = process.env.DEMO_STORE === '1';

const main = async () => {
  if (process.env.TRIAL_STORE !== '1') throw new Error('Only for trial stores');
  const o = JSON.parse(process.env.TRIAL_OWNER);
  if (!/^\$2[aby]\$\d\d\$.{53}$/.test(o.passwordHash)) throw new Error('No password');
  if (await User.count()) throw new Error('This store already has users');
  const phone = normalisePhone(o.phone);
  await User.create({ ...(DEMO && { id: o.id }), name: o.name, email: o.email, phone, countryCode: DIAL, password: o.passwordHash, role: 'admin', isVerified: true, isActive: true, isProfileComplete: true });
  await Location.update({ name: o.laundry, city: o.region || null, phone, email: o.email }, { where: { code: 'MAIN' } });
  await account.setCountry(o.country);
  await PickupSettings.update({ timezone: TIME_ZONE }, { where: {} });
  if (!DEMO) await StoreAccount.update({ billing: 'on', onTrial: true, period: null, paidUntil: new Date(o.endsAt) }, { where: { id: 1 } });
};

main().then(() => sequelize.close()).then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
