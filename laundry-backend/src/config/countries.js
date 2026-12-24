/**
 * Countries a business can be in: its currency, the payment gateways its owner can connect for the customer app, and
 * whether the panel can be read in Arabic. All of these currencies have two decimals, which the whole app counts on.
 *
 * offset, timeZone: the clock its days follow. The same all year: where clocks change in summer (US, UK, Canada,
 * Australia) times are standard time.
 */
const COUNTRIES = {
  IN: { name: 'India', currency: 'INR', symbol: '₹', locale: 'en-IN', offset: 330, timeZone: 'Asia/Kolkata', gateways: ['razorpay'], arabic: false },
  AE: { name: 'United Arab Emirates', currency: 'AED', symbol: 'AED ', locale: 'en-AE', offset: 240, timeZone: 'Asia/Dubai', gateways: ['paytabs', 'telr', 'stripe'], arabic: true },
  SA: { name: 'Saudi Arabia', currency: 'SAR', symbol: 'SAR ', locale: 'en-US', offset: 180, timeZone: 'Asia/Riyadh', gateways: ['paytabs', 'telr'], arabic: true },
  QA: { name: 'Qatar', currency: 'QAR', symbol: 'QAR ', locale: 'en-US', offset: 180, timeZone: 'Asia/Qatar', gateways: ['paytabs'], arabic: true },
  US: { name: 'United States', currency: 'USD', symbol: '$', locale: 'en-US', offset: -300, timeZone: 'Etc/GMT+5', gateways: ['stripe', 'paypal'], arabic: false },
  GB: { name: 'United Kingdom', currency: 'GBP', symbol: '£', locale: 'en-GB', offset: 0, timeZone: 'Etc/GMT', gateways: ['stripe', 'paypal'], arabic: false },
  CA: { name: 'Canada', currency: 'CAD', symbol: 'CA$', locale: 'en-CA', offset: -300, timeZone: 'Etc/GMT+5', gateways: ['stripe', 'paypal'], arabic: false },
  AU: { name: 'Australia', currency: 'AUD', symbol: 'A$', locale: 'en-AU', offset: 600, timeZone: 'Etc/GMT-10', gateways: ['stripe', 'paypal'], arabic: false },
  SG: { name: 'Singapore', currency: 'SGD', symbol: 'S$', locale: 'en-SG', offset: 480, timeZone: 'Asia/Singapore', gateways: ['stripe', 'paypal'], arabic: false },
};
const DEFAULT_COUNTRY = 'IN';
/** Currencies a store plan may be sold in */
const CURRENCIES = [...new Set(Object.values(COUNTRIES).map((c) => c.currency))];
const countryOf = (code) => COUNTRIES[code] || COUNTRIES[DEFAULT_COUNTRY];
const symbolOf = (currency) => Object.values(COUNTRIES).find((c) => c.currency === currency)?.symbol || `${currency} `;

module.exports = { COUNTRIES, DEFAULT_COUNTRY, CURRENCIES, countryOf, symbolOf };
