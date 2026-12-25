/**
 * A store sends its login codes through NClean's own server and has no SMS settings, and our Super Admin gets in with a pass.
 * (Our server's side is in website.test.js.) Runs on the database in .env (or DB_NAME); what it makes is deleted afterwards.
 *
 *   npx jest tests/integration/store-sms.test.js --runInBand
 */
Object.assign(process.env, { NCLEAN_SMS_CODE: 'FRESHWASH', NCLEAN_SMS_TOKEN: 'store-token', NCLEAN_DIRECTORY_URL: 'http://codes.test', CLIENT_STORE: '1' });
delete process.env.NCLEAN_SMS_URL; process.env.WEBSITE_ENABLED = '0';
const request = require('supertest');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { JWT_SECRET } = require('../../src/config/env');
const { generateToken } = require('../../src/config/jwt');
const { User } = require('../../src/models');

const phone = `9${crypto.randomInt(100000000, 999999999)}`;
const realFetch = global.fetch;
let boss; let token; let asked; let reply;
const auth = (method, path, body) => request(app)[method](`/api/v1/superadmin${path}`).set('Authorization', `Bearer ${token}`).send(body);
const send = () => request(app).post('/api/v1/auth/send-otp').send({ phone });
const verify = (otp) => request(app).post('/api/v1/auth/verify-otp').send({ phone, otp });
const again = () => User.update({ otp: null, otpExpiresAt: null }, { where: { phone } });

beforeAll(async () => {
  boss = await User.create({ name: 'Boss', phone: `8${crypto.randomInt(100000000, 999999999)}`, email: `boss-${phone}@test.local`, role: 'superadmin', isVerified: true, password: `$2a$12$${'x'.repeat(53)}` });
  token = generateToken({ id: boss.id, role: 'superadmin' });
});
beforeEach(() => {
  asked = []; reply = () => [200, { data: { provider: 'bulksms' } }];
  global.fetch = jest.fn(async (url, o) => {
    if (String(url) === 'http://codes.test/clients/NCLEAN') return { ok: true, status: 200, json: async () => ({ data: { apiUrl: 'https://ours.test/api/v1' } }) };
    const body = JSON.parse(o.body); asked.push({ url: String(url), body, auth: o.headers.Authorization });
    const [status, answer] = reply(body); return { ok: status < 400, status, json: async () => answer };
  });
});
afterAll(async () => { global.fetch = realFetch; await User.destroy({ where: { phone } }); await boss.destroy(); await sequelize.close(); });

test('the code goes out through our server, and signs the customer in', async () => {
  expect((await send()).status).toBe(200);
  expect(asked).toEqual([{ url: 'https://ours.test/api/v1/store-sms/send', auth: 'Bearer store-token', body: { code: 'FRESHWASH', country: 'IN', phone, otp: expect.stringMatching(/^\d{4}$/) } }]);
  const { otp } = asked[0].body;
  expect((await verify(otp === '1111' ? '2222' : '1111')).status).toBe(401);
  expect((await verify(otp)).status).toBe(200);
  expect(asked).toHaveLength(1); // checked here
});

test('Twilio Verify makes its own code, so our server checks it', async () => {
  await again(); reply = (b) => [200, { data: b.otp === '4321' && asked.length > 1 ? { ok: true } : { provider: 'twilio', checks: true } }];
  expect((await send()).status).toBe(200); expect((await verify('4321')).status).toBe(200);
  expect(asked[1].url).toMatch(/store-sms\/check$/);
});

test('trouble on our side is told in plain words, and the customer can ask again at once', async () => {
  await again();
  for (const [status, said, expected, message] of [[503, 'OTP service is busy right now. Please try again later.', 503, /busy/], [401, 'Not allowed', 503, /not available right now/], [404, 'Route not found', 503, /not available right now/], [422, 'Please enter a valid mobile number', 422, /valid mobile/]]) {
    reply = () => [status, { message: said }]; const r = await send(); expect(r.status).toBe(expected); expect(r.body.message).toMatch(message);
  }
  // No answer in time: the SMS may still come, so its code counts
  let otp; global.fetch = jest.fn(async (url, o) => { if (!o.body) return { json: async () => ({ data: { apiUrl: 'https://ours.test/api/v1' } }) }; otp = JSON.parse(o.body).otp; throw Object.assign(new Error('late'), { name: 'TimeoutError' }); });
  expect((await send()).status).toBe(200); expect((await verify(otp)).status).toBe(200);
});

test('the store has no SMS settings, only the fixed code for test numbers', async () => {
  const { data } = (await auth('get', '/integrations')).body;
  expect(data.centralSms).toBe(true); expect(data.razorpay).toBeTruthy(); for (const p of ['twilio', 'bulksms', 'infobip']) expect(data[p]).toBeUndefined();
  for (const p of ['twilio', 'bulksms', 'infobip']) { const r = await auth('put', `/integrations/${p}`, { enabled: true }); expect(r.status).toBe(422); expect(r.body.message).toMatch(/NClean/); expect((await auth('post', `/integrations/${p}/test`, {})).status).toBe(422); }
  expect((await auth('post', '/integrations/bulksms/import-env', { environment: 'test' })).status).toBe(422);
  const otp = (await auth('get', '/otp-settings')).body.data; expect(otp.delivery.provider).toBe('nclean'); expect(otp.stores).toBeUndefined();
  expect((await auth('put', '/otp-settings', { limits: { hourly: 5 } })).status).toBe(422);
  expect((await auth('get', '/website')).body.data).toEqual({ enabled: false, centralSms: true });
  expect((await request(app).post('/api/v1/store-sms/send').send({ code: 'FRESHWASH' })).status).toBe(404); // only our own server sends for others
});

test('our Super Admin gets in with a pass, once, and only into a store made there', async () => {
  const pass = (key, more) => jwt.sign({ use: 'superadmin-login', jti: crypto.randomUUID(), ...more }, key, { expiresIn: 180 });
  const enter = (ticket) => request(app).post('/api/v1/superadmin/pass/login').send({ ticket });
  const good = pass(`${JWT_SECRET}.superadmin-login`);
  for (const bad of [undefined, 'x', token, pass(JWT_SECRET), pass(`${JWT_SECRET}.trial-login`), pass(`${JWT_SECRET}.superadmin-login`, { use: 'trial-login' })]) expect((await enter(bad)).status).toBe(401);
  delete process.env.CLIENT_STORE; expect((await enter(good)).status).toBe(404); process.env.CLIENT_STORE = '1';
  const done = await enter(good); expect(done.status).toBe(200); expect(done.body.data.user.role).toBe('superadmin');
  expect((await request(app).get('/api/v1/superadmin/me').set('Authorization', `Bearer ${done.body.data.token}`)).status).toBe(200);
  expect((await enter(good)).status).toBe(401);
  expect((await request(app).get('/api/v1/superadmin/me').set('Authorization', `Bearer ${good}`)).status).toBe(401);
});
