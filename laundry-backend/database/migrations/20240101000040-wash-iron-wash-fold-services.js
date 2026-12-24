'use strict';

/**
 * Service names of the Counter billing design: "Laundry" becomes "Wash & Iron" (same service, code and prices), and
 * "Wash & Fold" is added, turned off. It is turned on from the Services page once its prices are in: an item without
 * a price of its own is charged the store's normal price.
 *
 * Only what the first migration (20240101000030) put there is changed. A name or an order the admin chose is kept,
 * and nothing is added when there already is a Wash & Fold. Safe to run again.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const q = (sql) => queryInterface.sequelize.query(sql, { transaction });
      await q("UPDATE services SET name = 'Wash & Iron', updated_at = NOW() WHERE code = 'LAUNDRY' AND name = 'Laundry'");
      const [added] = await q(`INSERT INTO services (name, code, description, icon, is_default, is_active, sort_order)
        SELECT 'Wash & Fold', 'WASH_FOLD', 'Washed and folded, not ironed', 'wash_fold', false, false, 2
        WHERE NOT EXISTS (SELECT 1 FROM services WHERE code = 'WASH_FOLD' OR name ~* '^wash\\s*(&|and)\\s*fold$')
        RETURNING id`);
      if (!added.length) return;
      // Room for it in second place
      await q("UPDATE services SET sort_order = 4, updated_at = NOW() WHERE code = 'IRON' AND sort_order = 3");
      await q("UPDATE services SET sort_order = 3, updated_at = NOW() WHERE code = 'DRY_CLEAN' AND sort_order = 2");
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const q = (sql) => queryInterface.sequelize.query(sql, { transaction });
      await q("UPDATE services SET name = 'Laundry', updated_at = NOW() WHERE code = 'LAUNDRY' AND name = 'Wash & Iron'");
      // A Wash & Fold that is in use (turned on, priced or on an order) stays
      await q(`DELETE FROM services s WHERE s.code = 'WASH_FOLD' AND NOT s.is_active
        AND NOT EXISTS (SELECT 1 FROM service_item_prices p WHERE p.service_id = s.id)
        AND NOT EXISTS (SELECT 1 FROM booking_items i WHERE i.service_id = s.id)
        AND NOT EXISTS (SELECT 1 FROM booking_garments g WHERE g.service_id = s.id)`);
    });
  },
};
