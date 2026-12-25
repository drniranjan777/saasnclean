'use strict';
const bcrypt = require('bcryptjs');
const { randomUUID: uuidv4 } = require('crypto');

// Admin login from .env (loaded by src/config/database.js): ADMIN_EMAIL (optional), ADMIN_PASSWORD (required)
const adminEmail = () => (process.env.ADMIN_EMAIL || 'admin@expresslaundry.com').trim();

module.exports = {
  async up(queryInterface) {
    const password = process.env.ADMIN_PASSWORD || '';
    if (password.length < 8) throw new Error('Set ADMIN_PASSWORD (at least 8 characters) in .env before seeding the admin user');
    const hashedPassword = await bcrypt.hash(password, 12);
    await queryInterface.bulkInsert('users', [
      {
        id: uuidv4(),
        name: 'Admin',
        email: adminEmail(),
        phone: '9999999999',
        country_code: '+91',
        password: hashedPassword,
        role: 'admin',
        is_verified: true,
        is_active: true,
        is_profile_complete: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('users', { email: adminEmail() });
  },
};
