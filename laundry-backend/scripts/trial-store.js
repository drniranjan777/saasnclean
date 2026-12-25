/**
 * Finishes a store made by laundry-trials: its owner, name, country and end date. TRIAL_OWNER holds
 * { name, laundry, country, region, email, phone, passwordHash, endsAt }. Only ever run on a new database.
 * The demo store (DEMO_STORE=1) never ends, and gives the owner's id: whoever is signed in stays so after a reset.
 * A client's store (CLIENT_STORE=1, made in the Super Admin) starts its 7-day trial today and gets our Super Admin too:
 * TRIAL_OWNER.boss, { email, passwordHash }.
 */
const crypto = require('crypto');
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
const CLIENT = process.env.CLIENT_STORE === '1';
const HASH = /^\$2[aby]\$\d\d\$.{53}$/;

const main = async () => {
  if (process.env.TRIAL_STORE !== '1' && !CLIENT) throw new Error('Only for stores made by laundry-trials');
  const o = JSON.parse(process.env.TRIAL_OWNER);
  if (!HASH.test(o.passwordHash) || (CLIENT && !HASH.test(o.boss?.passwordHash))) throw new Error('No password');
  if (await User.count()) throw new Error('This store already has users');
  const phone = normalisePhone(o.phone);
  await User.create({ ...(DEMO && { id: o.id }), name: o.name, email: o.email, phone, countryCode: DIAL, password: o.passwordHash, role: 'admin', isVerified: true, isActive: true, isProfileComplete: true });
  // The phone is needed and unique: one that no OTP sign-in can ever use, as in create-superadmin.js
  if (CLIENT) await User.create({ name: 'Super Admin', email: o.boss.email, phone: `000${crypto.randomInt(0, 10 ** 7).toString().padStart(7, '0')}`, countryCode: DIAL, password: o.boss.passwordHash, role: 'superadmin', isVerified: true, isActive: true, isProfileComplete: true });
  await Location.update({ name: o.laundry, city: o.region || null, phone, email: o.email }, { where: { code: 'MAIN' } });
  await account.setCountry(o.country);
  await PickupSettings.update({ timezone: TIME_ZONE }, { where: {} });
  if (CLIENT) { await account.startTrial(); await account.setLimit(o.allowed === undefined ? 1 : o.allowed); }
  else if (!DEMO) await StoreAccount.update({ billing: 'on', onTrial: true, period: null, paidUntil: new Date(o.endsAt) }, { where: { id: 1 } });
};

main().then(() => sequelize.close()).then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
