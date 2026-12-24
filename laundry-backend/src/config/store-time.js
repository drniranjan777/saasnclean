const { countryOf } = require('./countries');

/**
 * The clock this business's days follow: reports, due dates, invoices. Set by STORE_COUNTRY in .env (India without
 * it), read once at start. It stays the same for the life of a store, so past figures never move between days.
 */
const { timeZone: TIME_ZONE, offset } = countryOf(process.env.STORE_COUNTRY);
const pad = (n) => String(n).padStart(2, '0');
/** '+05:30' */
const UTC_OFFSET = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;

module.exports = { TIME_ZONE, UTC_OFFSET, OFFSET_MINUTES: offset };
