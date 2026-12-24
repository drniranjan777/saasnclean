/**
 * Countries a business can be in: its currency, the payment gateways its owner can connect for the customer app, and
 * whether the panel can be read in Arabic. All of these currencies have two decimals, which the whole app counts on.
 *
 * offset, timeZone: the clock its days follow. The same all year: where clocks change in summer (US, UK, Canada,
 * Australia) times are standard time.
 *
 * phone: how numbers are kept (the digits after the country code, without the 0 dialled in front) and shown. mobile is
 * what a mobile number looks like. tax: India's GST when it isn't given. regions: a country without pincodes; a place
 * there is its area's name (kept where the pincode is) in one of these.
 */
const GST = { name: 'GST', id: 'GSTIN', rate: 18, split: true }; // split: half CGST, half SGST
const VAT = { name: 'VAT', id: 'TRN', rate: 5, split: false, idDigits: 15 };
const COUNTRIES = {
  IN: { name: 'India', currency: 'INR', symbol: '₹', locale: 'en-IN', offset: 330, timeZone: 'Asia/Kolkata', gateways: ['razorpay'], arabic: false, phone: { dial: '91', digits: 10, mobile: '[6-9]\\d{9}', groups: [5, 5] } },
  AE: { name: 'United Arab Emirates', currency: 'AED', symbol: 'AED ', locale: 'en-AE', offset: 240, timeZone: 'Asia/Dubai', gateways: ['paytabs', 'telr', 'stripe'], arabic: true, phone: { dial: '971', digits: 9, mobile: '5\\d{8}', groups: [2, 3, 4], trunk: '0', example: '50 123 4567' }, tax: VAT, regions: ['Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah'] },
  SA: { name: 'Saudi Arabia', currency: 'SAR', symbol: 'SAR ', locale: 'en-US', offset: 180, timeZone: 'Asia/Riyadh', gateways: ['paytabs', 'telr'], arabic: true, phone: { dial: '966', digits: 9, mobile: '5\\d{8}', groups: [2, 3, 4], trunk: '0', example: '50 123 4567' } },
  QA: { name: 'Qatar', currency: 'QAR', symbol: 'QAR ', locale: 'en-US', offset: 180, timeZone: 'Asia/Qatar', gateways: ['paytabs'], arabic: true, phone: { dial: '974', digits: 8, mobile: '[3567]\\d{7}', groups: [4, 4], example: '3312 3456' } },
  US: { name: 'United States', currency: 'USD', symbol: '$', locale: 'en-US', offset: -300, timeZone: 'Etc/GMT+5', gateways: ['stripe', 'paypal'], arabic: false, phone: { dial: '1', digits: 10, mobile: '[2-9]\\d{9}', groups: [3, 3, 4], example: '201 555 0123' } },
  GB: { name: 'United Kingdom', currency: 'GBP', symbol: '£', locale: 'en-GB', offset: 0, timeZone: 'Etc/GMT', gateways: ['stripe', 'paypal'], arabic: false, phone: { dial: '44', digits: 10, mobile: '7\\d{9}', groups: [4, 6], trunk: '0', example: '7400 123456' } },
  CA: { name: 'Canada', currency: 'CAD', symbol: 'CA$', locale: 'en-CA', offset: -300, timeZone: 'Etc/GMT+5', gateways: ['stripe', 'paypal'], arabic: false, phone: { dial: '1', digits: 10, mobile: '[2-9]\\d{9}', groups: [3, 3, 4], example: '506 234 5678' } },
  AU: { name: 'Australia', currency: 'AUD', symbol: 'A$', locale: 'en-AU', offset: 600, timeZone: 'Etc/GMT-10', gateways: ['stripe', 'paypal'], arabic: false, phone: { dial: '61', digits: 9, mobile: '4\\d{8}', groups: [3, 3, 3], trunk: '0', example: '412 345 678' } },
  SG: { name: 'Singapore', currency: 'SGD', symbol: 'S$', locale: 'en-SG', offset: 480, timeZone: 'Asia/Singapore', gateways: ['stripe', 'paypal'], arabic: false, phone: { dial: '65', digits: 8, mobile: '[89]\\d{7}', groups: [4, 4], example: '8123 4567' } },
};
const DEFAULT_COUNTRY = 'IN';
/** The tax on what a store pays us: what a new plan starts with. Ours to add in India only, until we are registered elsewhere. */
const planTaxOf = (code) => (code === 'IN' ? { name: 'GST', percent: 18 } : { name: 'VAT', percent: 0 });
const taxOf = (country) => country.tax || GST;
const countryOf = (code) => COUNTRIES[code] || COUNTRIES[DEFAULT_COUNTRY];
const symbolOf = (currency) => Object.values(COUNTRIES).find((c) => c.currency === currency)?.symbol || `${currency} `;

module.exports = { COUNTRIES, DEFAULT_COUNTRY, countryOf, taxOf, planTaxOf, symbolOf };
