'use strict';

/**
 * Bills in progress at the counter (the Counter billing page). Garment tags are pinned to the clothes before the
 * customer pays, so a draft reserves the order number the tags carry and keeps the bill while it waits ("Hold bill")
 * or when the browser closes. Saving the order uses the reserved number and marks the draft done; a deleted draft
 * leaves a gap in the numbers, like a rolled-back order does.
 *
 * status: open (on a counter's screen) | held (parked, any counter of the store can resume it) | done (saved as
 * booking_id; its bill and customer are cleared). printed_tags: garment sequences whose tag was printed
 * (once saved: only those that are not on the order, so it never gives them out again); tag_numbers: what those tags say.
 * holder: changes each time a screen gets the bill, so a screen it was taken over from can't go on changing it.
 * A draft goes with its store or its order (cascade); staff who are deleted are only cleared from it.
 * Plain SQL: Sequelize's column helpers misbehave on Postgres 18 (see 20240101000022).
 */
module.exports = {
  async up(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`CREATE TABLE IF NOT EXISTS pos_drafts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
      order_number VARCHAR(20) NOT NULL UNIQUE,
      status VARCHAR(10) NOT NULL DEFAULT 'open' CONSTRAINT pos_drafts_status CHECK (status IN ('open', 'held', 'done')),
      booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
      bill JSONB NOT NULL DEFAULT '{}',
      customer_name VARCHAR(120),
      customer_phone VARCHAR(20),
      garment_count INTEGER NOT NULL DEFAULT 0,
      total DECIMAL(10,2) NOT NULL DEFAULT 0,
      printed_tags JSONB NOT NULL DEFAULT '[]',
      tag_numbers JSONB NOT NULL DEFAULT '{}',
      holder UUID,
      created_by UUID REFERENCES users(id) ON DELETE SET NULL,
      updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
      held_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await q('CREATE INDEX IF NOT EXISTS pos_drafts_location_status ON pos_drafts (location_id, status, updated_at)');
    // Deleting an order looks its draft up (the cascade above)
    await q('CREATE INDEX IF NOT EXISTS pos_drafts_booking ON pos_drafts (booking_id) WHERE booking_id IS NOT NULL');
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS pos_drafts');
  },
};
