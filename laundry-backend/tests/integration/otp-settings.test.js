/**
 * Super Admin → OTP & SMS: static test OTP and SMS limits.
 *
 * Runs against the development database through the real Express app (supertest). Under Jest no SMS provider is
 * used (codes go to the log), so nothing is ever sent. The 'otp' and 'bulksms' settings rows are restored
 * afterwards; the throw-away users (including the admin who makes the changes) and their logs are deleted.
 *
 *   npx jest tests/integration/otp-settings.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const { Op } = require('sequelize');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location } = require('../../src/models');
const { IntegrationSetting, AuthAuditLog } = require('../../src/models/billing.model');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const otpSettings = require('../../src/services/otp-settings.service');
const integrations = require('../../src/services/integration.service');

jest.setTimeout(60000);

const API = '/api/v1';
const CODE = '5830'; // a code that isn't easy to guess (allowed for every number)
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const created = [];
const saved = {};
let startedAt;
let adminToken; let storeAdminToken; let managerToken; let actorId; let location;

const asAdmin = () => ({
  get: (p) => request(app).get(API + p).set('Authorization', `Bearer ${adminToken}`),
  put: (p, b) => request(app).put(API + p).set('Authorization', `Bearer ${adminToken}`).send(b),
  post: (p, b) => request(app).post(API + p).set('Authorization', `Bearer ${adminToken}`).send(b || {}),
});
const setStatic = (staticOtp) => asAdmin().put('/superadmin/otp-settings', { staticOtp });
const sendOtp = (p, app_ = 'auth') => request(app).post(`${API}/${app_}/send-otp`).send({ phone: p });
const verifyOtp = (p, otp, app_ = 'auth') => request(app).post(`${API}/${app_}/verify-otp`).send({ phone: p, otp });
const lastSend = async (p) => {
  const user = await User.findOne({ where: { phone: p } });
  if (user && !created.includes(user.id)) created.push(user.id);
  const log = await AuthAuditLog.findOne({ where: { userId: user.id, action: 'otp_send' }, order: [['created_at', 'DESC']] });
  return { user, provider: log?.provider };
};
const skipCooldown = (p) => User.update({ otpExpiresAt: new Date(Date.now() - 1000) }, { where: { phone: p } });
const snapshot = async (provider) => {
  const row = await IntegrationSetting.findOne({ where: { provider } });
  saved[provider] = row ? row.get({ plain: true }) : null;
};
const restore = async (provider) => {
  const row = await IntegrationSetting.findOne({ where: { provider } });
  if (!saved[provider]) { await row?.destroy(); return; }
  for (const k of ['config', 'secretsEnc', 'enabled', 'environment', 'status', 'lastVerifiedAt', 'lastError', 'updatedBy']) {
    if (k in saved[provider]) row[k] = saved[provider][k];
  }
  row.changed('config', true);
  await row.save();
};

beforeAll(async () => {
  startedAt = new Date();
  location = await Location.findOne();
  if (!location) throw new Error('The dev database needs a location');
  // A throw-away Super Admin makes every change, so the cleanup only removes what this suite wrote
  const admin = await User.create({ phone: phone(), role: 'superadmin', name: 'Test Super Admin', isVerified: true });
  created.push(admin.id);
  actorId = admin.id;
  adminToken = generateToken({ id: admin.id, role: 'superadmin' });
  const storeAdmin = await User.create({ phone: phone(), role: 'admin', name: 'Test Store Admin', isVerified: true });
  created.push(storeAdmin.id);
  storeAdminToken = generateToken({ id: storeAdmin.id, role: 'admin' });
  const manager = await User.create({ phone: phone(), role: 'manager', name: 'Test Manager', locationId: location.id, isVerified: true });
  created.push(manager.id);
  managerToken = generateToken({ id: manager.id, role: 'manager' });
  await snapshot(otpSettings.ROW);
  await snapshot('bulksms');
  const row = await IntegrationSetting.findOne({ where: { provider: otpSettings.ROW } });
  if (row) { row.config = {}; row.enabled = false; await row.save(); } // start from the defaults
});

afterAll(async () => {
  await restore(otpSettings.ROW);
  await restore('bulksms');
  await integrations.applyRuntimeConfig();
  await AdminAuditLog.destroy({ where: { actorId } });
  await AdminAuditLog.destroy({ where: { action: 'otp.static.auto_off', actorId: null, created_at: { [Op.gte]: startedAt } } });
  await AuthAuditLog.destroy({ where: { userId: created } });
  await User.destroy({ where: { id: created } });
  await sequelize.close();
});

describe('OTP settings API (Super Admin only)', () => {
  test('defaults: static OTP off, server SMS limits in force', async () => {
    const res = await asAdmin().get('/superadmin/otp-settings');
    expect(res.status).toBe(200);
    expect(res.body.data.staticOtp).toMatchObject({ enabled: false, active: false, code: '1234', scope: 'listed', phones: [], autoOffHours: null });
    expect(res.body.data.limits.inForce).toEqual(res.body.data.limits.serverDefault);
    expect(res.body.data.wrongCodeLimit).toBe(otpSettings.WRONG_CODE_LIMIT);
    expect(res.body.data.delivery.provider).toBe('console'); // Jest never uses a real SMS provider
  });

  test('store admins, branch managers and customers cannot read or change it', async () => {
    expect((await request(app).get(`${API}/superadmin/otp-settings`).set('Authorization', `Bearer ${storeAdminToken}`)).status).toBe(403);
    expect((await request(app).put(`${API}/superadmin/otp-settings`).set('Authorization', `Bearer ${storeAdminToken}`).send({ staticOtp: { enabled: false } })).status).toBe(403);
    expect((await request(app).get(`${API}/admin/otp-settings`).set('Authorization', `Bearer ${storeAdminToken}`)).status).toBe(404); // moved out of the store admin API
    expect((await request(app).get(`${API}/superadmin/otp-settings`).set('Authorization', `Bearer ${managerToken}`)).status).toBe(403);
    expect((await request(app).put(`${API}/superadmin/otp-settings`).set('Authorization', `Bearer ${managerToken}`).send({ staticOtp: { enabled: true, scope: 'all', autoOffHours: 1, code: CODE } })).status).toBe(403);
    expect((await request(app).post(`${API}/superadmin/integrations/bulksms/import-env`).set('Authorization', `Bearer ${managerToken}`).send({})).status).toBe(403);
    expect((await request(app).get(`${API}/superadmin/otp-settings`)).status).toBe(401);
  });

  test('validation', async () => {
    expect((await setStatic({ enabled: true, scope: 'listed', phones: [] })).status).toBe(422); // no numbers
    expect((await setStatic({ enabled: true, scope: 'all', code: CODE })).status).toBe(422); // every number needs an auto-off
    expect((await setStatic({ enabled: true, scope: 'all', code: CODE, autoOffHours: 5 })).status).toBe(422); // not an offered choice
    expect((await setStatic({ enabled: true, code: '12a4', scope: 'listed', phones: ['9876543210'] })).status).toBe(422);
    expect((await setStatic({ enabled: true, code: '12345', scope: 'listed', phones: ['9876543210'] })).status).toBe(422);
    expect((await setStatic({ enabled: true, scope: 'listed', phones: ['12345'] })).status).toBe(422);
    expect((await setStatic({ enabled: true, scope: 'listed', phones: ['5876543210'] })).status).toBe(422); // not a mobile number
    expect((await setStatic({ enabled: true, scope: 'nobody', phones: ['9876543210'] })).status).toBe(422);
    expect((await setStatic({ scope: 'all' })).status).toBe(422); // on/off must be given
    const still = await asAdmin().get('/superadmin/otp-settings');
    expect(still.body.data.staticOtp.enabled).toBe(false);
  });

  test('for every number, easy codes are refused (1234 is fine for listed test numbers)', async () => {
    for (const code of ['1234', '0000', '4321', '1212', '1122', '9876']) {
      const res = await setStatic({ enabled: true, scope: 'all', code, autoOffHours: 1 });
      expect(res.status).toBe(422);
      expect(res.body.message).toMatch(/hard to guess/);
    }
    expect(otpSettings.easyCode(otpSettings.randomCode())).toBe(false);
  });

  test('numbers are normalised (+91, spaces, several on a line, duplicates)', async () => {
    const res = await setStatic({ enabled: false, scope: 'listed', phones: '+91 98765 43210\n919876543210, 09123456780\n091 98111 22233 +91 97222 11100' });
    expect(res.status).toBe(200);
    expect(res.body.data.staticOtp.phones).toEqual(['9876543210', '9123456780', '9811122233', '9722211100']);
  });
});

describe('Static OTP for listed test numbers', () => {
  const listed = phone();
  const other = phone();

  test('a listed number gets no SMS and signs in with the static code; the change is audited', async () => {
    const on = await setStatic({ enabled: true, code: '1234', scope: 'listed', phones: [listed], autoOffHours: 24 });
    expect(on.status).toBe(200);
    expect(on.body.data.staticOtp).toMatchObject({ enabled: true, active: true, autoOffHours: 24 });
    expect(Date.parse(on.body.data.staticOtp.expiresAt)).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
    const auditRow = await AdminAuditLog.findOne({ where: { action: 'otp.settings.update', actorId }, order: [['created_at', 'DESC']] });
    expect(auditRow.after.staticOtp.enabled).toBe(true);

    expect((await sendOtp(listed)).status).toBe(200);
    const { user, provider } = await lastSend(listed);
    expect(provider).toBe('static');
    expect(user.otp.startsWith('static:')).toBe(true);
    expect(user.otp).not.toContain('1234');
    expect((await verifyOtp(listed, '9999')).status).toBe(401); // a wrong code still counts as a try
    const ok = await verifyOtp(listed, '1234');
    expect(ok.status).toBe(200);
    expect(ok.body.data.token).toBeTruthy();
    // The wrong code keeps its shared try; the right one gives it back
    expect(await AuthAuditLog.count({ where: { userId: user.id, action: 'otp_verify', provider: 'static', outcome: 'invalid' } })).toBe(1);
    expect(await AuthAuditLog.count({ where: { userId: user.id, action: 'otp_verify', provider: 'static', outcome: 'try' } })).toBe(0);
    expect((await verifyOtp(listed, '1234')).status).toBeGreaterThanOrEqual(400); // used up
  });

  test('the chosen auto-off is kept: saving again without it keeps the same choice', async () => {
    const res = await setStatic({ enabled: true, code: '1234', scope: 'listed', phones: [listed, phone()] });
    expect(res.status).toBe(200);
    expect(res.body.data.staticOtp.autoOffHours).toBe(24);
    expect(res.body.data.staticOtp.expiresAt).toBeTruthy();
    const back = await setStatic({ enabled: true, code: '1234', scope: 'listed', phones: [listed] });
    expect(back.body.data.staticOtp.phones).toEqual([listed]);
  });

  test('a number that is not listed still gets a normal OTP', async () => {
    expect((await sendOtp(other)).status).toBe(200);
    const { user, provider } = await lastSend(other);
    expect(provider).toBe('console');
    expect(user.otp.startsWith('static:')).toBe(false);
  });

  test('switching it off ends codes already issued, without using up a try', async () => {
    await skipCooldown(listed);
    expect((await sendOtp(listed)).status).toBe(200);
    expect((await lastSend(listed)).provider).toBe('static');
    const off = await setStatic({ enabled: false });
    expect(off.status).toBe(200);
    expect(off.body.data.staticOtp).toMatchObject({ enabled: false, active: false, phones: [listed], autoOffHours: 24 }); // kept for next time
    const user = await User.findOne({ where: { phone: listed } });
    const attempts = user.otpAttempts;
    const res = await verifyOtp(listed, '1234');
    expect(res.status).toBe(410);
    await user.reload();
    expect(user.otpAttempts).toBe(attempts);
    expect(user.otp).toBeNull();
    const log = await AuthAuditLog.findOne({ where: { userId: user.id, action: 'otp_verify' }, order: [['created_at', 'DESC']] });
    expect(log).toMatchObject({ outcome: 'expired', provider: 'static' });
  });

  test('changing the code: codes issued before stop working; the new one works', async () => {
    await setStatic({ enabled: true, code: '1234', scope: 'listed', phones: [listed], autoOffHours: null });
    await skipCooldown(listed);
    expect((await sendOtp(listed)).status).toBe(200); // issued with 1234
    await setStatic({ enabled: true, code: '4321', scope: 'listed', phones: [listed] });
    expect((await verifyOtp(listed, '1234')).status).toBe(410);
    await skipCooldown(listed);
    expect((await sendOtp(listed)).status).toBe(200); // issued with 4321
    expect((await verifyOtp(listed, '1234')).status).toBe(401);
    expect((await verifyOtp(listed, '4321')).status).toBe(200);
  });

  test('works in the partner app too', async () => {
    const driver = await User.create({ phone: phone(), role: 'driver', name: 'Test Partner', locationId: location.id, isVerified: true });
    created.push(driver.id);
    await setStatic({ enabled: true, code: '1234', scope: 'listed', phones: [driver.phone] });
    expect((await sendOtp(driver.phone, 'drivers')).status).toBe(200);
    expect((await lastSend(driver.phone)).provider).toBe('static');
    const ok = await verifyOtp(driver.phone, '1234', 'drivers');
    expect(ok.status).toBe(200);
  });
});

describe('Static OTP for every number', () => {
  test('covers any number, with an auto-off time', async () => {
    const before = Date.now();
    const res = await setStatic({ enabled: true, code: CODE, scope: 'all', autoOffHours: 1 });
    expect(res.status).toBe(200);
    const expiresAt = Date.parse(res.body.data.staticOtp.expiresAt);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 60 * 60 * 1000 - 5000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000 + 5000);
    const p = phone();
    expect((await sendOtp(p)).status).toBe(200);
    expect((await lastSend(p)).provider).toBe('static');
    expect((await verifyOtp(p, CODE)).status).toBe(200);
  });

  test('after the auto-off time it is off: normal OTPs again, and issued static codes stop working', async () => {
    const p = phone();
    expect((await sendOtp(p)).status).toBe(200);
    expect((await lastSend(p)).provider).toBe('static');
    const row = await IntegrationSetting.findOne({ where: { provider: otpSettings.ROW } });
    row.config = { ...row.config, staticOtp: { ...row.config.staticOtp, expiresAt: new Date(Date.now() - 1000).toISOString() } };
    row.changed('config', true);
    await row.save();
    expect((await verifyOtp(p, CODE)).status).toBe(410);
    const view = await asAdmin().get('/superadmin/otp-settings');
    expect(view.body.data.staticOtp).toMatchObject({ enabled: true, active: false });
    const q = phone();
    expect((await sendOtp(q)).status).toBe(200);
    expect((await lastSend(q)).provider).toBe('console');
  });

  test('guesses spread over many numbers: it switches itself off after too many wrong static codes', async () => {
    const on = await setStatic({ enabled: true, code: CODE, scope: 'all', autoOffHours: 1 });
    expect(on.status).toBe(200);
    const p = phone();
    expect((await sendOtp(p)).status).toBe(200);
    const { user } = await lastSend(p);
    // Wrong static codes already made on other numbers, one short of the limit
    await AuthAuditLog.bulkCreate(Array.from({ length: otpSettings.WRONG_CODE_LIMIT - 1 }, () => (
      { userId: user.id, phoneMasked: 'test', action: 'otp_verify', outcome: 'invalid', provider: 'static' })));
    const res = await verifyOtp(p, '7291');
    expect(res.status).toBe(410);
    const view = await asAdmin().get('/superadmin/otp-settings');
    expect(view.body.data.staticOtp).toMatchObject({ enabled: false, active: false, offReason: 'wrong_codes', code: CODE, scope: 'all' });
    expect(view.body.data.usage.staticWrong24h).toBeGreaterThanOrEqual(otpSettings.WRONG_CODE_LIMIT);
    expect(await AdminAuditLog.count({ where: { action: 'otp.static.auto_off', created_at: { [Op.gte]: startedAt } } })).toBeGreaterThanOrEqual(1);
    // New requests get normal OTPs
    await skipCooldown(p);
    expect((await sendOtp(p)).status).toBe(200);
    expect((await lastSend(p)).provider).toBe('console');
    // Switching it on again starts a fresh count
    const again = await setStatic({ enabled: true, code: CODE, scope: 'all', autoOffHours: 1 });
    expect(again.body.data.staticOtp).toMatchObject({ active: true, offReason: null });
    await setStatic({ enabled: false });
  });
});

describe('Static OTP: guesses in parallel and saves from an out-of-date page', () => {
  test('a burst of parallel wrong codes over many numbers checks at most the shared limit', async () => {
    const on = await setStatic({ enabled: true, code: CODE, scope: 'all', autoOffHours: 1 });
    expect(on.status).toBe(200);
    const enabledAt = new Date(on.body.data.staticOtp.enabledAt);
    const numbers = [phone(), phone(), phone(), phone(), phone()];
    for (const p of numbers) expect((await sendOtp(p)).status).toBe(200);
    const users = await Promise.all(numbers.map(p => lastSend(p).then(r => r.user)));
    // Two tries left of the shared limit
    await AuthAuditLog.bulkCreate(Array.from({ length: otpSettings.WRONG_CODE_LIMIT - 2 }, () => (
      { userId: users[0].id, phoneMasked: 'test', action: 'otp_verify', outcome: 'invalid', provider: 'static' })));
    const guesses = numbers.flatMap(p => ['7291', '6402'].map(code => verifyOtp(p, code)));
    const replies = await Promise.all(guesses);
    expect(replies.every(r => [401, 410].includes(r.status))).toBe(true);
    const checked = await AuthAuditLog.count({ where: { action: 'otp_verify', provider: 'static', outcome: 'invalid', created_at: { [Op.gte]: enabledAt } } });
    expect(checked).toBeLessThanOrEqual(otpSettings.WRONG_CODE_LIMIT);
    expect(replies.filter(r => r.status === 401).length).toBeLessThanOrEqual(2);
    const view = await asAdmin().get('/superadmin/otp-settings');
    expect(view.body.data.staticOtp).toMatchObject({ enabled: false, offReason: 'wrong_codes' });
    // Even the right code no longer signs in (400 when a guess that came late has already removed the cancelled code)
    const p = numbers[4];
    expect([400, 410]).toContain((await verifyOtp(p, CODE)).status);
  });

  test('saving with the updatedAt of an out-of-date page is refused (409); with the current one it works', async () => {
    const view = await asAdmin().get('/superadmin/otp-settings');
    const shown = view.body.data.updatedAt;
    await setStatic({ enabled: false, scope: 'listed', phones: [phone()] }); // someone else changes it
    const stale = await asAdmin().put('/superadmin/otp-settings', { staticOtp: { enabled: true, code: '1234', scope: 'listed' }, updatedAt: shown });
    expect(stale.status).toBe(409);
    const fresh = await asAdmin().get('/superadmin/otp-settings');
    expect(fresh.body.data.staticOtp.enabled).toBe(false);
    const ok = await asAdmin().put('/superadmin/otp-settings', { staticOtp: { enabled: false, code: '1234', scope: 'listed' }, updatedAt: fresh.body.data.updatedAt });
    expect(ok.status).toBe(200);
  });

  test('the audit log never keeps the static code, and the store admin\'s activity log never shows OTP changes', async () => {
    expect((await setStatic({ enabled: true, scope: 'listed', phones: [phone()], code: '6047' })).status).toBe(200);
    const log = await AdminAuditLog.findOne({ where: { actorId, entity: 'otp_settings' }, order: [['created_at', 'DESC']] });
    expect(log.before.staticOtp).not.toHaveProperty('code');
    expect(log.after.staticOtp).not.toHaveProperty('code');
    expect(log.after.staticOtp).toMatchObject({ enabled: true, codeChanged: true });
    const store = (p) => request(app).get(`${API}${p}`).set('Authorization', `Bearer ${storeAdminToken}`);
    const everything = await store('/admin/pickup/audit-logs?limit=100');
    expect(everything.status).toBe(200);
    expect(everything.body.data.logs.some(l => ['otp_settings', 'integration'].includes(l.entity))).toBe(false);
    for (const entity of ['otp_settings', 'integration', 'subscription_plan', 'user_subscription']) {
      const only = await store(`/admin/pickup/audit-logs?entity=${entity}`);
      expect(only.status).toBe(200);
      expect(only.body.data.logs).toEqual([]);
    }
    await setStatic({ enabled: false, scope: 'listed', phones: [phone()] });
  });
});

describe('SMS limits', () => {
  test('admin values override the server defaults; blank goes back to the default', async () => {
    let res = await asAdmin().put('/superadmin/otp-settings', { limits: { hourly: '50', daily: 0 } });
    expect(res.status).toBe(200);
    expect(res.body.data.limits).toMatchObject({ hourly: 50, daily: 0, inForce: { hourly: 50, daily: 0 } });
    expect((await asAdmin().put('/superadmin/otp-settings', { limits: { hourly: -1 } })).status).toBe(422);
    expect((await asAdmin().put('/superadmin/otp-settings', { limits: { hourly: 1.5 } })).status).toBe(422);
    res = await asAdmin().put('/superadmin/otp-settings', { limits: { hourly: '', daily: null } });
    expect(res.status).toBe(200);
    expect(res.body.data.limits.inForce).toEqual(res.body.data.limits.serverDefault);
    // Saving limits leaves the static OTP alone
    expect(res.body.data.staticOtp.enabled).toBe(false);
  });
});

describe('YourBulkSMS settings', () => {
  test('copying the server .env settings is refused when .env has none (always the case under Jest)', async () => {
    const res = await asAdmin().post('/superadmin/integrations/bulksms/import-env', { environment: 'test' });
    expect(res.status).toBe(422);
  });

  test('editing the Test settings leaves a working Live setup on', async () => {
    const live = { senderId: 'NEXONW', dltTemplateId: '1777179732182021563', route: '2', countryCode: '91', messageTemplate: 'Your OTP is {#var#}. Test' };
    let res = await asAdmin().put('/superadmin/integrations/bulksms', { environments: { live: { config: live, secrets: { authKey: 'jest-live-key' } } } });
    expect(res.status).toBe(200);
    // As if Live had been tested and switched on
    const row = await IntegrationSetting.findOne({ where: { provider: 'bulksms' } });
    Object.assign(row, { environment: 'live', enabled: true, status: 'verified' });
    row.config = { ...row.config, _verified: { test: new Date().toISOString(), live: new Date().toISOString() } };
    row.changed('config', true);
    await row.save();

    // The card sends both environments; only Test changes
    res = await asAdmin().put('/superadmin/integrations/bulksms', { environments: { test: { config: { ...live, messageTemplate: 'Your OTP is {#var#}. New' }, secrets: { authKey: 'jest-test-key' } }, live: { config: live, secrets: { authKey: 'jest-live-key' } } } });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Saved');
    expect(res.body.data).toMatchObject({ enabled: true, environment: 'live', status: 'verified' });
    expect(res.body.data.verified.live).toBeTruthy(); // unchanged Live keeps its check
    expect(res.body.data.verified.test).toBeUndefined(); // changed Test must be tested again

    // A failed re-test of the running Live setup doesn't let a Test-only save switch Live off
    await IntegrationSetting.update({ status: 'failed' }, { where: { provider: 'bulksms' } });
    res = await asAdmin().put('/superadmin/integrations/bulksms', { enabled: true, environment: 'live', environments: { test: { config: { ...live, messageTemplate: 'Your OTP is {#var#}. Newer' } }, live: { config: live } } });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Saved');
    expect(res.body.data).toMatchObject({ enabled: true, environment: 'live' });

    // Changing Live while it is in use switches live mode off until it is tested again
    res = await asAdmin().put('/superadmin/integrations/bulksms', { environments: { live: { config: { ...live, messageTemplate: 'Your OTP is {#var#}. Changed' } } } });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/Live mode stays off/);
    expect(res.body.data).toMatchObject({ enabled: false, status: 'unverified' });
  });
});
