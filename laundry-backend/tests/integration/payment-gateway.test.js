/**
 * Online payments: the owner sets the business's own Razorpay keys; SMS providers stay with the Super Admin.
 * Runs against the database in .env (or DB_NAME) through the real Express app; the settings row is put back afterwards.
 *
 *   npx jest tests/integration/payment-gateway.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location } = require('../../src/models');
const { IntegrationSetting } = require('../../src/models/billing.model');
const { AdminAuditLog } = require('../../src/models/pickup.model');

jest.setTimeout(60000);
const URL = '/api/v1/admin/payment-gateway';
const users = [];
const tokens = {};
let saved;
let location;

const call = (method, path, token, body) => request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);

beforeAll(async () => {
  saved = await IntegrationSetting.findOne({ where: { provider: 'razorpay' }, raw: true });
  await IntegrationSetting.destroy({ where: { provider: 'razorpay' } });
  const code = `T${crypto.randomBytes(3).toString('hex')}`.toUpperCase();
  location = await Location.create({ name: 'Gateway test', code, invoicePrefix: code });
  for (const role of ['admin', 'manager', 'counter_staff', 'customer', 'superadmin']) {
    const branch = ['manager', 'counter_staff'].includes(role);
    const user = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, isVerified: true, role, name: `Gateway ${role}`, locationId: branch ? location.id : null });
    users.push(user.id);
    tokens[role] = generateToken({ id: user.id, role });
  }
});

afterAll(async () => {
  await AdminAuditLog.destroy({ where: { actorId: users } });
  await IntegrationSetting.destroy({ where: { provider: 'razorpay' } });
  if (saved) await sequelize.getQueryInterface().bulkInsert('integration_settings', [{ ...saved, config: JSON.stringify(saved.config || {}) }].map(({ createdAt, updatedAt, secretsEnc, lastVerifiedAt, lastError, updatedBy, ...r }) => ({
    ...r, secrets_enc: secretsEnc, last_verified_at: lastVerifiedAt, last_error: lastError, updated_by: null, created_at: createdAt, updated_at: updatedAt,
  })));
  await User.destroy({ where: { id: users } });
  await location.destroy();
  await sequelize.close();
});

test('only the owner may see or change it', async () => {
  for (const role of ['manager', 'counter_staff', 'customer', 'superadmin']) {
    expect((await call('get', URL, tokens[role])).status).toBe(403);
    expect((await call('put', URL, tokens[role], {})).status).toBe(403);
    expect((await call('post', `${URL}/test`, tokens[role], {})).status).toBe(403);
  }
  expect((await request(app).get(URL)).status).toBe(401);
});

test('the owner saves keys, and the secrets never come back', async () => {
  const res = await call('put', URL, tokens.admin, { environments: { test: { config: { keyId: 'rzp_test_jest' }, secrets: { keySecret: 'jest-secret-1234', webhookSecret: 'jest-hook-5678' } } } });
  expect(res.status).toBe(200);
  const view = await call('get', URL, tokens.admin);
  expect(view.body.data.razorpay.environments.test.config.keyId).toBe('rzp_test_jest');
  expect(view.body.data.razorpay.environments.test.secrets.keySecret.set).toBe(true);
  expect(view.body.data.razorpay.webhookUrl).toMatch(/\/api\/v1\/payments\/razorpay\/webhook$/);
  expect(JSON.stringify([res.body, view.body])).not.toMatch(/jest-secret|jest-hook/);
  expect(Object.keys(view.body.data).sort()).toEqual(['country', 'encryptionKeySet', 'gateways', 'razorpay']); // nothing about SMS
  expect(view.body.data.gateways.map((g) => g.provider)).toEqual(['razorpay']); // the gateways of India
});

test('live mode cannot be switched on without a passing test', async () => {
  const res = await call('put', URL, tokens.admin, { enabled: true, environment: 'live', environments: { live: { config: { keyId: 'rzp_live_jest' }, secrets: { keySecret: 'x' } } } });
  expect(res.status).toBe(200);
  expect(res.body.data.enabled).toBe(false);
});

test('the owner cannot reach the SMS settings, whatever the request says', async () => {
  const before = await IntegrationSetting.findAll({ where: { provider: ['twilio', 'bulksms'] }, raw: true });
  for (const p of ['twilio', 'bulksms']) {
    expect((await call('put', `${URL}/${p}`, tokens.admin, {})).status).toBe(404);
    expect((await call('get', '/api/v1/superadmin/integrations', tokens.admin)).status).toBe(403);
    expect((await call('put', `/api/v1/superadmin/integrations/${p}`, tokens.admin, {})).status).toBe(403);
    const sneaky = await call('put', `${URL}?provider=${p}`, tokens.admin, { provider: p, environments: { test: { config: { senderId: 'SNEAKY' } } } });
    expect(sneaky.body.data.provider).toBe('razorpay');
  }
  expect((await call('get', '/api/v1/superadmin/otp-settings', tokens.admin)).status).toBe(403);
  expect(await IntegrationSetting.findAll({ where: { provider: ['twilio', 'bulksms'] }, raw: true })).toEqual(before);
});
