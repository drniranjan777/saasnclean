'use strict';

// Countries without pincodes keep the area's name in the pincode columns. They only get longer: what is in them stays.
const TABLES = ['addresses', 'locations', 'serviceable_pincodes'];
const resize = (length) => async (queryInterface) => {
  for (const table of TABLES) await queryInterface.sequelize.query(`ALTER TABLE ${table} ALTER COLUMN pincode TYPE VARCHAR(${length})`);
};

module.exports = { up: resize(60), down: resize(6) };
