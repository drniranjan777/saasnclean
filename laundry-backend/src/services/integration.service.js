const crypto = require('crypto');
const { IntegrationSetting } = require('../models/billing.model');
const paymentConfig = require('../config/payment');
const env = require('../config/env');
const logger = require('../utils/logger');

/**
 * Payment gateway (Razorpay) and SMS / OTP (Twilio Verify) settings saved by the admin.
 * Secrets are encrypted with AES-256-GCM using SETTINGS_ENCRYPTION_KEY (32 bytes, hex or base64). They are
 * never sent back to the browser: the API returns masked values and whether each secret is set.
 */
const PROVIDERS = {
  razorpay: {
    secrets: ['keySecret', 'webhookSecret'],
    config: ['keyId', 'currency'],
    environments: ['test', 'live'],
  },
  twilio: {
    secrets: ['authToken'],
    config: ['accountSid', 'verifyServiceSid', 'defaultCountryCode', 'resendCooldownSeconds', 'maxAttempts', 'testPhone'],
    environments: ['test', 'live'],
  },
  yourbulksms: {
    secrets: ['authKey'],
    config: ['apiUrl', 'sender', 'dltTemplateId', 'dltEntityId', 'route', 'country', 'messageTemplate', 'resendCooldownSeconds', 'maxAttempts', 'testPhone'],
    environments: ['test', 'live'],
  },
};

const integrationError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

let warnedDerivedKey = false;
/** 32-byte key: SETTINGS_ENCRYPTION_KEY, or (outside production only) one derived from JWT_SECRET */
const encryptionKey = () => {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY || '';
  if (raw) {
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (key.length !== 32) throw integrationError(500, 'SETTINGS_ENCRYPTION_KEY must be 32 bytes (64 hex characters)');
    return key;
  }
  if (env.NODE_ENV === 'production') throw integrationError(503, 'Set SETTINGS_ENCRYPTION_KEY on the server before saving secrets');
  if (!warnedDerivedKey) {
    logger.warn('SETTINGS_ENCRYPTION_KEY is not set; using a key derived from JWT_SECRET (development only)');
    warnedDerivedKey = true;
  }
  return crypto.createHash('sha256').update(`settings:${env.JWT_SECRET}`).digest();
};

const encrypt = (obj) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${data.toString('base64')}`;
};

const decrypt = (text) => {
  if (!text) return {};
  const [v, iv, tag, data] = String(text).split(':');
  if (v !== 'v1') return {};
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8'));
};

const mask = (value) => (value ? `${'•'.repeat(6)}${String(value).slice(-4)}` : '');

/** Secrets of an environment, decrypted (server-side use only) */
const secretsOf = (row, environment = row?.environment) => {
  if (!row?.secretsEnc) return {};
  try {
    return decrypt(row.secretsEnc)[environment] || {};
  } catch (error) {
    logger.error(`Could not decrypt ${row.provider} secrets: ${error.message}`);
    return {};
  }
};

const getRow = (provider) => IntegrationSetting.findOne({ where: { provider } });

/** Safe view for the admin panel: config, masked secrets and which are set (never the secret values) */
const publicView = (provider, row) => {
  const spec = PROVIDERS[provider];
  const all = row?.secretsEnc ? (() => { try { return decrypt(row.secretsEnc); } catch { return {}; } })() : {};
  const config = row?.config || {};
  const environments = Object.fromEntries(spec.environments.map(e => [e, {
    config: config[e] || {},
    secrets: Object.fromEntries(spec.secrets.map(k => [k, { set: !!all[e]?.[k], masked: mask(all[e]?.[k]) }])),
  }]));
  return {
    provider,
    enabled: !!row?.enabled,
    environment: row?.environment || 'test',
    environments,
    status: row?.status || 'not_configured',
    verified: config._verified || {}, // environment → when its connection test last passed
    lastVerifiedAt: row?.lastVerifiedAt || null,
    lastError: row?.lastError || null,
    updatedAt: row?.updatedAt || null,
  };
};

const cleanValue = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : (typeof v === 'number' ? v : undefined));

/**
 * Save a provider's settings. body: { enabled?, environment?, environments: { test: { config, secrets }, live: {…} } }
 * A secret left empty keeps its saved value; secrets: { name: null } clears it. Live mode can't be enabled
 * until its test passes (status 'verified' for the live environment).
 */
const saveIntegration = async (provider, body, actorId) => {
  const spec = PROVIDERS[provider];
  if (!spec) throw integrationError(404, 'Unknown integration');
  const [row] = await IntegrationSetting.findOrCreate({ where: { provider }, defaults: { provider } });
  const allSecrets = row.secretsEnc ? decrypt(row.secretsEnc) : {};
  const config = { ...(row.config || {}) };
  let secretsChanged = false;
  for (const e of spec.environments) {
    const input = body?.environments?.[e];
    if (!input) continue;
    config[e] = { ...(config[e] || {}) };
    for (const k of spec.config) {
      if (input.config && input.config[k] !== undefined) config[e][k] = cleanValue(input.config[k]);
    }
    allSecrets[e] = { ...(allSecrets[e] || {}) };
    for (const k of spec.secrets) {
      const v = input.secrets?.[k];
      if (v === null) { delete allSecrets[e][k]; secretsChanged = true; } else if (typeof v === 'string' && v.trim()) { allSecrets[e][k] = v.trim().slice(0, 300); secretsChanged = true; }
    }
  }
  const environment = spec.environments.includes(body?.environment) ? body.environment : row.environment;
  const enabled = typeof body?.enabled === 'boolean' ? body.enabled : row.enabled;
  const changed = secretsChanged || environment !== row.environment || JSON.stringify(config) !== JSON.stringify(row.config || {});
  // Live mode stays off until its connection test passes (run the test with enable: true to switch it on)
  const liveNeedsTest = enabled && environment === 'live' && (changed || row.status !== 'verified');
  row.enabled = liveNeedsTest ? false : enabled;
  row.environment = environment;
  row.config = config;
  row.changed('config', true);
  row.secretsEnc = encrypt(allSecrets);
  if (changed) {
    row.status = 'unverified';
    row.lastError = null;
  }
  row.updatedBy = actorId;
  await row.save();
  await applyRuntimeConfig();
  return { row, liveHeldBack: liveNeedsTest };
};

/** Mark the result of a connection test; enabling live mode needs a passing test */
const markTested = async (row, ok, error, { enableLive = false } = {}) => {
  row.status = ok ? 'verified' : 'failed';
  row.lastError = ok ? null : String(error || 'Test failed').slice(0, 255);
  if (ok) row.lastVerifiedAt = new Date();
  if (ok && enableLive) row.enabled = true;
  await row.save();
  await applyRuntimeConfig();
};

/** Razorpay credentials for an environment */
const razorpayCredentials = (row, environment = row?.environment) => {
  const secrets = secretsOf(row, environment);
  const config = row?.config?.[environment] || {};
  return { keyId: config.keyId || '', keySecret: secrets.keySecret || '', webhookSecret: secrets.webhookSecret || '', currency: config.currency || 'INR' };
};

/** Twilio settings for an environment */
const twilioCredentials = (row, environment = row?.environment) => {
  const secrets = secretsOf(row, environment);
  const config = row?.config?.[environment] || {};
  return {
    accountSid: config.accountSid || '',
    authToken: secrets.authToken || '',
    verifyServiceSid: config.verifyServiceSid || '',
    defaultCountryCode: config.defaultCountryCode || '+91',
    resendCooldownSeconds: Number(config.resendCooldownSeconds) || 30,
    maxAttempts: Number(config.maxAttempts) || 5,
    testPhone: config.testPhone || '',
  };
};

/** YourBulkSMS (DLT) settings for an environment */
const yourbulksmsCredentials = (row, environment = row?.environment) => {
  const secrets = secretsOf(row, environment);
  const config = row?.config?.[environment] || {};
  return {
    authKey: secrets.authKey || '',
    apiUrl: config.apiUrl || '',
    sender: config.sender || '',
    dltTemplateId: config.dltTemplateId || '',
    dltEntityId: config.dltEntityId || '',
    route: config.route || '4',
    country: String(config.country || '91').replace(/\D/g, '') || '91',
    messageTemplate: config.messageTemplate || '',
    resendCooldownSeconds: Number(config.resendCooldownSeconds) || 30,
    maxAttempts: Number(config.maxAttempts) || 5,
    testPhone: config.testPhone || '',
  };
};

// Values the running server uses. Razorpay overrides config/payment.js (from .env) while enabled.
const ENV_PAYMENT = { key: paymentConfig.key, secret: paymentConfig.secret, webhookSecret: paymentConfig.webhookSecret, currency: paymentConfig.currency };
const runtime = { twilio: null, yourbulk: null, razorpaySource: 'env' };

const applyRuntimeConfig = async () => {
  try {
    const [rzp, tw, yb] = await Promise.all([getRow('razorpay'), getRow('twilio'), getRow('yourbulksms')]);
    if (rzp?.enabled) {
      const c = razorpayCredentials(rzp);
      Object.assign(paymentConfig, { key: c.keyId, secret: c.keySecret, webhookSecret: c.webhookSecret, currency: c.currency || 'INR' });
      runtime.razorpaySource = `admin:${rzp.environment}`;
    } else {
      Object.assign(paymentConfig, ENV_PAYMENT);
      runtime.razorpaySource = 'env';
    }
    runtime.twilio = tw?.enabled ? twilioCredentials(tw) : null;
    runtime.yourbulk = yb?.enabled ? yourbulksmsCredentials(yb) : null;
  } catch (error) {
    // Table missing (migration not run) or DB down: keep the .env values
    logger.warn(`Integration settings not loaded: ${error.message}`);
  }
};

/** Twilio Verify settings while enabled, else null (OTP falls back to the built-in provider) */
const activeTwilio = () => runtime.twilio;
/** YourBulkSMS (DLT) settings while enabled, else null */
const activeYourbulk = () => runtime.yourbulk;
const razorpaySource = () => runtime.razorpaySource;

/** Load at start-up and refresh every 5 minutes (other server instances pick up admin changes) */
const startIntegrationRefresh = () => {
  applyRuntimeConfig();
  const timer = setInterval(applyRuntimeConfig, 5 * 60 * 1000);
  if (timer.unref) timer.unref();
};

module.exports = {
  PROVIDERS, encrypt, decrypt, mask, getRow, publicView, saveIntegration, markTested,
  razorpayCredentials, twilioCredentials, yourbulksmsCredentials, applyRuntimeConfig, activeTwilio, activeYourbulk, razorpaySource, startIntegrationRefresh, integrationError,
};
