/** Sends one test email with the settings in .env:  node scripts/test-email.js you@company.com */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mail = require('../src/services/website-mail.service');

(async () => {
  const to = process.argv[2] || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('Write the address too: node scripts/test-email.js you@company.com');
  if (!mail.configured()) throw new Error('Email is not set up: put SMTP2GO_API_KEY and a real SMTP_FROM in .env');
  await mail.send({ to, subject: 'NClean test email', text: 'Emails from the NClean website work.' });
  console.log(`Accepted for ${to}. Look in the inbox, and in spam.`);
})().catch((e) => { console.error(e.message); process.exit(1); });
