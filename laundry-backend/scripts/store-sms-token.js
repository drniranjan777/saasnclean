/**
 * For a store on a server of its own (new-client.js): lets it send its login codes through NClean's SMS,
 * and its owner pay for the plan into NClean's Razorpay account.
 * Run it on NClean's own server, in the backend folder:   node scripts/store-sms-token.js FRESHWASH
 * Put the three lines it prints into that store's .env and restart it. Stores made in the Super Admin don't need this.
 */
require('../src/config/env');
const { tokenFor } = require('../src/services/store-sms.service');

const code = String(process.argv[2] || '').trim().toUpperCase();
if (!/^[A-Z0-9]{3,20}$/.test(code)) { console.error('Write the Company Code: node scripts/store-sms-token.js FRESHWASH'); process.exit(1); }
if (!process.env.TRIALS_TOKEN || process.env.WEBSITE_ENABLED !== '1') { console.error('Run this on NClean’s own server: WEBSITE_ENABLED=1 and TRIALS_TOKEN must be in its .env'); process.exit(1); }
console.log(`NCLEAN_SMS_URL=${(process.env.PUBLIC_BASE_URL || 'https://<address of the NClean backend>').replace(/\/+$/, '')}/api/v1\nNCLEAN_SMS_CODE=${code}\nNCLEAN_SMS_TOKEN=${tokenFor(code)}`);
