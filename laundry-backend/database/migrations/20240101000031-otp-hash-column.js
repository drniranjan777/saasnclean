'use strict';

/** users.otp holds a keyed hash of the code (or a provider marker) instead of the 4-digit code itself */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE users ALTER COLUMN otp TYPE VARCHAR(100)');
  },
  async down(queryInterface) {
    // Codes stored as hashes can't be shortened back; clear them (users just request a new OTP)
    await queryInterface.sequelize.query('UPDATE users SET otp = NULL WHERE length(otp) > 4');
    await queryInterface.sequelize.query('ALTER TABLE users ALTER COLUMN otp TYPE VARCHAR(4)');
  },
};
