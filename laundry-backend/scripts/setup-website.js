/**
 * Our website's first pages, articles and settings (scripts/website-content). Run it once on the server that has
 * WEBSITE_ENABLED=1, after npm run migrate. A page that is already there is never touched, so it can be run again.
 *
 * It also turns a website that still offers a free trial into one where a laundry books a demo; a text you changed
 * yourself is left as it is, and listed.
 *
 *   node scripts/setup-website.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { sequelize } = require('../src/config/db');
const { addMissing, trialToDemo } = require('../src/services/website.service');

const main = async () => {
  if (process.env.WEBSITE_ENABLED !== '1') throw new Error('The website is not on here. Set WEBSITE_ENABLED=1 in .env, only on our own server (never on a client\'s).');
  const { changed, left } = await trialToDemo(); // first: the sign-up pages move to /demo, or they would be added twice
  if (changed.length) console.log(`Free trial changed to demo:\n  ${changed.join('\n  ')}`);
  const added = await addMissing();
  console.log(added.length ? `Added:\n  ${added.join('\n  ')}` : 'Every page is there');
  if (left.length) console.log(`\nThese still speak of a free trial. Change them in the Super Admin, under Website:\n${left.map(([where, text]) => `  ${where}: ${text.slice(0, 160)}`).join('\n')}`);
};

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => sequelize.close());
