/**
 * Our website's first pages, articles and settings (scripts/website-content). Run it once on the server that has
 * WEBSITE_ENABLED=1, after npm run migrate. A page that is already there is never touched, so it can be run again.
 *
 *   node scripts/setup-website.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { sequelize } = require('../src/config/db');
const { addMissing } = require('../src/services/website.service');

const main = async () => {
  if (process.env.WEBSITE_ENABLED !== '1') throw new Error('The website is not on here. Set WEBSITE_ENABLED=1 in .env, only on our own server (never on a client\'s).');
  const added = await addMissing();
  console.log(added.length ? `Added:\n  ${added.join('\n  ')}` : 'Everything is already there: nothing changed');
};

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => sequelize.close());
