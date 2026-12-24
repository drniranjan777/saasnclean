const { COUNTRIES, DEFAULT_COUNTRY, countryOf, taxOf } = require('./countries');

/**
 * What stays the same for the life of a store: its phone numbers, its tax and how its places are named. Like the clock
 * (store-time.js) they follow STORE_COUNTRY in .env, India without it, read once at start.
 */
const code = process.env.STORE_COUNTRY;
const CODE = COUNTRIES[code] ? code : DEFAULT_COUNTRY;
const country = countryOf(CODE);

module.exports = {
  CODE, IN_INDIA: CODE === 'IN', PHONE: country.phone, TAX: taxOf(country), REGIONS: country.regions || null, ARABIC: country.arabic, COUNTRY_NAME: country.name,
};
