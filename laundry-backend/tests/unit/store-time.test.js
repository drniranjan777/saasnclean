/** The clock a store's days follow comes from STORE_COUNTRY (src/config/store-time.js) */
const was = process.env.STORE_COUNTRY;
const withCountry = (code) => {
  jest.resetModules();
  if (code === undefined) delete process.env.STORE_COUNTRY; else process.env.STORE_COUNTRY = code;
  return require('../../src/config/store-time');
};
afterAll(() => { if (was === undefined) delete process.env.STORE_COUNTRY; else process.env.STORE_COUNTRY = was; });

test('India when nothing is set, or something unknown', () => {
  const india = { TIME_ZONE: 'Asia/Kolkata', UTC_OFFSET: '+05:30', OFFSET_MINUTES: 330 };
  expect(withCountry(undefined)).toEqual(india);
  expect(withCountry('')).toEqual(india);
  expect(withCountry('XX')).toEqual(india);
});

test('other countries', () => {
  expect(withCountry('AE')).toEqual({ TIME_ZONE: 'Asia/Dubai', UTC_OFFSET: '+04:00', OFFSET_MINUTES: 240 });
  expect(withCountry('US').UTC_OFFSET).toBe('-05:00');
});

test('every country\'s zone and offset agree, all year', () => {
  withCountry(undefined);
  const { COUNTRIES } = require('../../src/config/countries');
  for (const [code, c] of Object.entries(COUNTRIES)) {
    for (const day of ['2026-01-15T00:00:00Z', '2026-07-15T00:00:00Z']) {
      const at = new Date(day);
      const local = at.toLocaleString('sv-SE', { timeZone: c.timeZone });
      expect([code, (Date.parse(`${local.replace(' ', 'T')}Z`) - at.getTime()) / 60000]).toEqual([code, c.offset]);
    }
  }
});
