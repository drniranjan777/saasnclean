const { COUNTRIES } = require('./countries');

/** Countries a laundry can sign up from. A mobile number is checked fully where we know its form (countries.js). */
const dial = (code) => COUNTRIES[code].phone.dial;
const WEBSITE_COUNTRIES = {
  IN: { name: 'India', dial: dial('IN') }, AU: { name: 'Australia', dial: dial('AU') }, BH: { name: 'Bahrain', dial: '973' }, CA: { name: 'Canada', dial: dial('CA') }, KE: { name: 'Kenya', dial: '254' }, KW: { name: 'Kuwait', dial: '965' },
  MY: { name: 'Malaysia', dial: '60' }, NG: { name: 'Nigeria', dial: '234' }, OM: { name: 'Oman', dial: '968' }, QA: { name: 'Qatar', dial: dial('QA') }, SA: { name: 'Saudi Arabia', dial: dial('SA') }, SG: { name: 'Singapore', dial: dial('SG') },
  ZA: { name: 'South Africa', dial: '27' }, GB: { name: 'United Kingdom', dial: dial('GB') }, US: { name: 'United States', dial: dial('US') }, AE: { name: 'United Arab Emirates', dial: dial('AE') },
};

/** '+971501234567' from what was typed after the country code (or with it), or null */
const fullPhone = (country, typed) => {
  const c = WEBSITE_COUNTRIES[country];
  const raw = String(typed || '').trim();
  if (!c || /[^\d\s()+.-]/.test(raw)) return null;
  let d = raw.replace(/\D/g, '');
  if (raw.startsWith('+') || d.startsWith('00')) {
    d = d.replace(/^00/, '');
    if (!d.startsWith(c.dial)) return null;
    d = d.slice(c.dial.length);
  }
  d = d.replace(/^0/, '');
  const known = COUNTRIES[country]?.phone;
  if (known) {
    if (!new RegExp(`^${known.mobile}$`).test(d) && d.startsWith(c.dial)) d = d.slice(c.dial.length);
    return new RegExp(`^${known.mobile}$`).test(d) ? `+${c.dial}${d}` : null;
  }
  return /^\d{7,11}$/.test(d) ? `+${c.dial}${d}` : null;
};

module.exports = { WEBSITE_COUNTRIES, fullPhone, EMIRATES: COUNTRIES.AE.regions };
