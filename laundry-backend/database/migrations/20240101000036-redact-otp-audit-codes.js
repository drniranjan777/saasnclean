'use strict';

/**
 * The OTP & SMS audit entries kept the static test OTP code in their before/after snapshots. New entries leave it
 * out (codeChanged says whether it changed); this removes it from the entries already written.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      UPDATE admin_audit_logs
      SET before = before #- '{staticOtp,code}', after = after #- '{staticOtp,code}'
      WHERE entity = 'otp_settings'`); // #- leaves a snapshot without that path (or NULL) as it is
  },
  async down() {
    // The removed codes can't be restored (and shouldn't be)
  },
};
