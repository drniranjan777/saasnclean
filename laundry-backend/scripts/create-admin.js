/**
 * Create the admin user, or reset its password, from ADMIN_EMAIL / ADMIN_PASSWORD in .env
 * Run: node scripts/create-admin.js
 */
const { ADMIN_EMAIL, requireAdminPassword } = require('./admin-credentials');
const bcrypt = require('bcryptjs');
const { sequelize } = require('../src/config/db');
require('../src/models/index');
const User = require('../src/models/user.model');
const { DIAL } = require('../src/utils/phone');

const ADMIN_PASSWORD = requireAdminPassword();

async function createAdmin() {
  try {
    await sequelize.authenticate();
    console.log('DB connected');

    // Check if admin exists
    let admin = await User.findOne({ where: { email: ADMIN_EMAIL } });

    const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, 12);

    if (admin && admin.role === 'superadmin') {
      console.error(`${ADMIN_EMAIL} is the Super Admin account. Use a different ADMIN_EMAIL for the store admin.`);
      process.exit(1);
    }
    if (admin) {
      // Update password
      admin.password = hashedPassword;
      admin.role = 'admin';
      admin.isVerified = true;
      admin.isActive = true;
      await admin.save();
      console.log('Admin password updated successfully');
    } else {
      // Create admin
      admin = await User.create({
        name: 'Admin',
        email: ADMIN_EMAIL,
        phone: '9999999999',
        countryCode: DIAL,
        password: hashedPassword,
        role: 'admin',
        isVerified: true,
        isActive: true,
        isProfileComplete: true,
      });
      console.log('Admin user created successfully');
    }

    console.log('Email:', ADMIN_EMAIL);
    console.log('Password: the ADMIN_PASSWORD value in .env');
    process.exit(0);
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

createAdmin();
