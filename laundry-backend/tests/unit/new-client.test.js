const dotenv = require('dotenv');
const { parseArgs, settingsFor, envLine } = require('../../scripts/new-client');

const good = {
  code: 'fresh', name: 'Fresh Wash', api: 'https://fresh.example.com', panel: 'https://panel.example.com/', port: '5003',
  owner: 'Owner@fresh.example', super: 'me@company.example', phone: '+91 98123-45678', email: 'help@fresh.example',
};

describe('new-client.js', () => {
  test('makes production settings with secrets of its own', () => {
    const a = settingsFor(good, 'pw');
    const b = settingsFor(good, 'pw');
    expect(a).toMatchObject({ NODE_ENV: 'production', DB_NAME: 'laundry_fresh', CORS_ORIGIN: 'https://panel.example.com', SUPPORT_PHONE: '+919812345678', TAG_BRAND: 'FRE', ADMIN_EMAIL: 'owner@fresh.example' });
    for (const k of ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'SETTINGS_ENCRYPTION_KEY', 'ADMIN_PASSWORD', 'SUPERADMIN_PASSWORD']) expect(a[k]).not.toBe(b[k]);
    expect(a.JWT_SECRET).not.toBe(a.JWT_REFRESH_SECRET);
    expect(a.SETTINGS_ENCRYPTION_KEY).toMatch(/^[0-9a-f]{64}$/);
  });

  test.each([
    ['name', undefined], ['code', 'a b'], ['api', 'http://fresh.example.com'], ['api', 'https://fresh.example.com/api/v1'], ['panel', 'panel'],
    ['port', '80'], ['owner', 'nobody'], ['super', 'owner@FRESH.example'], ['phone', '12345'], ['db-name', 'x"; DROP'], ['tag', 'too long'], ['country', 'XX'],
  ])('refuses a wrong --%s (%s)', (key, value) => {
    expect(() => settingsFor({ ...good, [key]: value }, 'pw')).toThrow(`--${key === 'super' ? 'owner' : key}`);
  });

  test('a client in the UAE keeps its own country and phone number', () => {
    expect(settingsFor(good, 'pw').STORE_COUNTRY).toBe('IN');
    expect(settingsFor({ ...good, country: 'ae', phone: '+971 50 123 4567' }, 'pw')).toMatchObject({ STORE_COUNTRY: 'AE', SUPPORT_PHONE: '+971501234567' });
    expect(() => settingsFor({ ...good, country: 'AE' }, 'pw')).not.toThrow(); // +91… is a full number too
    expect(() => settingsFor({ ...good, country: 'AE', phone: '0501234567' }, 'pw')).toThrow('--phone');
  });

  test('refuses unknown and empty flags', () => {
    expect(() => parseArgs(['--nmae', 'x'])).toThrow('--nmae');
    expect(() => parseArgs(['--name', '--code'])).toThrow('--name needs a value');
  });

  test.each(["Ram's & Sons", 'He said "hi"', 'pa$$ #1', 'C:\\new', `both ' and "`, 'श्री लॉन्ड्री', ''])('.env gives back exactly: %s', (value) => {
    expect(dotenv.parse(envLine('X', value)).X).toBe(value);
  });
});
