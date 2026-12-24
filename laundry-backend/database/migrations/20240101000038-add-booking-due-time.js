'use strict';

/**
 * A due time next to the due date (bookings.estimated_delivery_date), so the order cards can show "Due today, 4 PM"
 * and staff can set it from the card's pencil (PATCH /admin/bookings/:id/schedule). "HH:MM", 24-hour, India time;
 * NULL = no time (the card shows the date only).
 * Plain SQL: Sequelize's column helpers misbehave on Postgres 18 (see 20240101000022).
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE bookings ADD COLUMN IF NOT EXISTS due_time VARCHAR(5)
        CONSTRAINT bookings_due_time_format CHECK (due_time IS NULL OR due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    `);
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query('ALTER TABLE bookings DROP COLUMN IF EXISTS due_time');
  },
};
