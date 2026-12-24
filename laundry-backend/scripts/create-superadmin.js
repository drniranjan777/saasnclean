/**
 * Create the Super Admin (separate login at /superadmin/login), or reset its password, from
 * SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD in laundry-backend/.env. Run the migrations first (npm run migrate).
 *   node scripts/create-superadmin.js            create or reset; lists any other active Super Admin
 *   node scripts/create-superadmin.js --replace  also deactivates every other Super Admin (e.g. after changing the
 *                                                email because the old login may be known); they are signed out at once
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { sequelize } = require('../src/config/db');
require('../src/models/index');
const User = require('../src/models/user.model');
const { DIAL } = require('../src/utils/phone');

const email = String(process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.SUPERADMIN_PASSWORD || '';

async function main() {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Set SUPERADMIN_EMAIL in laundry-backend/.env first. See .env.example.');
  if (password.length < 12) throw new Error('Set SUPERADMIN_PASSWORD (at least 12 characters) in laundry-backend/.env first.');
  await sequelize.authenticate();
  const hashed = await bcrypt.hash(password, 12);
  let user = await User.findOne({ where: { email } });
  if (user && user.role !== 'superadmin') {
    throw new Error(`${email} already belongs to a ${user.role} account. Use a different email for the Super Admin.`);
  }
  if (user) {
    Object.assign(user, { password: hashed, isActive: true, isVerified: true });
    await user.save();
    console.log('Super Admin password updated');
  } else {
    // users.phone is required and unique; a placeholder that is never a valid mobile number, so no OTP login
    // (customer or partner app) can ever reach this account
    const phone = `000${crypto.randomInt(0, 10 ** 7).toString().padStart(7, '0')}`;
    user = await User.create({
      name: 'Super Admin', email, phone, countryCode: DIAL, password: hashed, role: 'superadmin',
      isVerified: true, isActive: true, isProfileComplete: true,
    });
    console.log('Super Admin created');
  }
  console.log('Email:', email);
  console.log('Password: the SUPERADMIN_PASSWORD value in .env');
  console.log('Sign in at <admin site>/superadmin/login');

  const others = await User.findAll({ where: { role: 'superadmin', isActive: true, id: { [Op.ne]: user.id } }, attributes: ['id', 'email'] });
  if (others.length && process.argv.includes('--replace')) {
    await User.update({ isActive: false }, { where: { id: others.map(o => o.id) } });
    console.log(`Deactivated the other Super Admin account${others.length === 1 ? '' : 's'}: ${others.map(o => o.email).join(', ')}`);
  } else if (others.length) {
    console.warn(`Also active as Super Admin: ${others.map(o => o.email).join(', ')}. Run again with --replace to deactivate ${others.length === 1 ? 'it' : 'them'}.`);
  }
}

main().then(() => process.exit(0)).catch((error) => {
  console.error('Error:', error.message);
  if (/invalid input value for enum/.test(error.message)) console.error('Run the migrations first: npm run migrate');
  process.exit(1);
});
