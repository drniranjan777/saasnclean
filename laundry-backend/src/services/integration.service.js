const crypto = require('crypto');
const { IntegrationSetting } = require('../models/billing.model');
const paymentConfig = require('../config/payment');
const env = require('../config/env');
const logger = require('../utils/logger');
const bulkSms = require('./yourbulksms.service');
const infobip = require('./infobip.service');
const { IN_INDIA } = require('../config/store-country');
const { DIAL } = require('../utils/phone');
const storeSms = require('./store-sms.service');

/**
 * Payment gateway (Razorpay) and SMS / OTP (Twilio Verify, or YourBulkSMS with a DLT template) settings saved by the admin.
 * Secrets are encrypted with AES-256-GCM using SETTINGS_ENCRYPTION_KEY (32 bytes, hex or base64). They are
 * never sent back to the browser: the API returns masked values and whether each secret is set.
 */
const PROVIDERS = {
  razorpay: {
    secrets: ['keySecret', 'webhookSecret'],
    config: ['keyId', 'currency'],
    environments: ['test', 'live'],
  },
  // Gateways with a payment page of their own (services/gateways.js); offered by country (config/countries.js)
  stripe: { secrets: ['secretKey'], config: [], environments: ['test', 'live'] },
  paypal: { secrets: ['clientSecret'], config: ['clientId'], environments: ['test', 'live'] },
  paytabs: { secrets: ['serverKey'], config: ['profileId'], environments: ['test', 'live'] },
  telr: { secrets: ['authKey', 'apiKey'], config: ['storeId'], environments: ['test', 'live'] },
  // Our account, for the business's subscription (Super Admin only; the owner never sees it)
  platform_razorpay: {
    secrets: ['keySecret', 'webhookSecret'],
    config: ['keyId'],
    environments: ['test', 'live'],
  },
  twilio: {
    secrets: ['authToken'],
    config: ['accountSid', 'verifyServiceSid', 'defaultCountryCode', 'resendCooldownSeconds', 'maxAttempts', 'testPhone'],
    environments: ['test', 'live'],
  },
  // Outside India, where YourBulkSMS doesn't deliver
  infobip: { secrets: ['apiKey'], config: ['baseUrl', 'senderId', 'messageTemplate', 'testPhone'], environments: ['test', 'live'] },
  bulksms: {
    secrets: ['authKey'],
    config: ['senderId', 'dltTemplateId', 'messageTemplate', 'route', 'countryCode', 'testPhone'],
    environments: ['test', 'live'],
  },
};

// The paid SMS service that sends our own codes, by country (Twilio Verify works in all of them)
const PAID_SMS = IN_INDIA ? 'bulksms' : 'infobip';
const SMS_LABELS = { twilio: 'Twilio Verify', bulksms: 'YourBulkSMS', infobip: 'Infobip' };
// Our own server sends the SMS of the stores in every country, so it has both
const ALL_COUNTRIES = process.env.WEBSITE_ENABLED === '1';
/** An SMS provider that doesn't deliver in the store's country */
const notForCountry = (provider) => !ALL_COUNTRIES && ['bulksms', 'infobip'].includes(provider) && provider !== PAID_SMS;

// Longer limits for config values that need them (default 200 characters)
const CONFIG_MAX = { messageTemplate: 500 };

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
 * until its test passes (status 'verified' for the live environment). Only a change to the environment in use
 * (or switching environment) resets its status, so editing the Test settings leaves a working Live alone.
 * Returns { row, liveHeldBack, changedEnvs } (the environments whose settings really changed).
 */
const saveIntegration = async (provider, body, actorId) => {
  const spec = PROVIDERS[provider];
  if (!spec) throw integrationError(404, 'Unknown integration');
  const [row] = await IntegrationSetting.findOrCreate({ where: { provider }, defaults: { provider } });
  const allSecrets = row.secretsEnc ? decrypt(row.secretsEnc) : {};
  const config = { ...(row.config || {}) };
  const changedEnvs = new Set();
  for (const e of spec.environments) {
    const input = body?.environments?.[e];
    if (!input) continue;
    const configBefore = JSON.stringify(config[e] || {});
    config[e] = { ...(config[e] || {}) };
    for (const k of spec.config) {
      if (input.config && input.config[k] !== undefined) config[e][k] = cleanValue(input.config[k], CONFIG_MAX[k]);
    }
    if (JSON.stringify(config[e]) !== configBefore) changedEnvs.add(e);
    allSecrets[e] = { ...(allSecrets[e] || {}) };
    for (const k of spec.secrets) {
      const v = input.secrets?.[k];
      if (v === null) {
        if (allSecrets[e][k] !== undefined) changedEnvs.add(e);
        delete allSecrets[e][k];
      } else if (typeof v === 'string' && v.trim()) {
        const value = v.trim().slice(0, 300);
        if (allSecrets[e][k] !== value) changedEnvs.add(e);
        allSecrets[e][k] = value;
      }
    }
  }
  const environment = spec.environments.includes(body?.environment) ? body.environment : row.environment;
  const enabled = typeof body?.enabled === 'boolean' ? body.enabled : row.enabled;
  if (provider === 'bulksms') {
    // A template we can't fill would fail every OTP: refuse it, and only enable complete settings
    for (const e of spec.environments) {
      const t = config[e]?.messageTemplate;
      const problem = t ? bulkSms.templateProblem(t) : null;
      if (problem) throw integrationError(422, `${e === 'live' ? 'Live' : 'Test'} settings: ${problem}`);
    }
    const missing = bulkSms.missingSettings({ ...(config[environment] || {}), ...(allSecrets[environment] || {}) });
    if (enabled && missing.length) throw integrationError(422, `Can't enable YourBulkSMS: the ${environment} settings are missing ${missing.join(', ')}`);
  }
  if (provider === 'infobip') {
    const missing = infobip.missingSettings({ ...(config[environment] || {}), ...(allSecrets[environment] || {}) });
    if (enabled && missing.length) throw integrationError(422, `Can't enable Infobip: the ${environment} settings are missing ${missing.join(', ')}`);
  }
  const changed = environment !== row.environment || changedEnvs.has(environment);
  // Live mode stays off until its connection test passes (run the test with enable: true to switch it on)
  // (a Live setup already running stays on when this save doesn't change it, even if a later re-test failed)
  const liveNeedsTest = enabled && environment === 'live' && (changed || (!row.enabled && row.status !== 'verified'));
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
  return { row, liveHeldBack: liveNeedsTest, changedEnvs: [...changedEnvs] };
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
    defaultCountryCode: config.defaultCountryCode || DIAL,
    resendCooldownSeconds: Number(config.resendCooldownSeconds) || 30,
    maxAttempts: Number(config.maxAttempts) || 5,
    testPhone: config.testPhone || '',
  };
};

/** YourBulkSMS settings for an environment */
const bulkSmsCredentials = (row, environment = row?.environment) => {
  const secrets = secretsOf(row, environment);
  const config = row?.config?.[environment] || {};
  return {
    authKey: secrets.authKey || '',
    senderId: config.senderId || '',
    dltTemplateId: config.dltTemplateId || '',
    messageTemplate: config.messageTemplate || '',
    route: config.route || '2',
    countryCode: config.countryCode || '91',
    testPhone: config.testPhone || '',
  };
};

/** Infobip settings for an environment */
const infobipCredentials = (row, environment = row?.environment) => {
  const { baseUrl = '', senderId = '', messageTemplate = '', testPhone = '' } = row?.config?.[environment] || {};
  return { apiKey: secretsOf(row, environment).apiKey || '', baseUrl, senderId, messageTemplate, testPhone };
};

/** YourBulkSMS settings from .env (fallback while the admin hasn't enabled them); null unless complete */
// Captured at load because tests change env.NODE_ENV mid-run. Under Jest no SMS provider is used: the tests
// request OTPs for made-up numbers, which must never become real (paid) messages.
const IS_TEST = env.NODE_ENV === 'test';

const envBulkSms = () => {
  if (IS_TEST || storeSms.central() || !(IN_INDIA || ALL_COUNTRIES)) return null;
  const creds = {
    authKey: env.SMS_API_KEY,
    senderId: env.SMS_SENDER_ID,
    dltTemplateId: env.SMS_DLT_TEMPLATE_ID,
    messageTemplate: env.SMS_OTP_TEMPLATE,
    route: env.SMS_ROUTE || '2',
    countryCode: '91',
    baseUrl: env.SMS_BASE_URL || undefined,
    testPhone: '',
  };
  if (!creds.authKey && !creds.senderId && !creds.dltTemplateId && !creds.messageTemplate) return null;
  const missing = bulkSms.missingSettings(creds);
  if (missing.length) {
    // e.g. an unquoted template cut at '#' by dotenv: say so once instead of failing every OTP
    if (!warnedEnvBulkSms) logger.warn(`YourBulkSMS settings in .env are not used: missing ${missing.join(', ')}${creds.messageTemplate && bulkSms.templateProblem(creds.messageTemplate) ? ` (SMS_OTP_TEMPLATE reads as "${creds.messageTemplate.slice(0, 40)}"; wrap it in double quotes)` : ''}`);
    warnedEnvBulkSms = true;
    return null;
  }
  return creds;
};
let warnedEnvBulkSms = false;

// Values the running server uses. Razorpay overrides config/payment.js (from .env) while enabled.
const ENV_PAYMENT = { key: paymentConfig.key, secret: paymentConfig.secret, webhookSecret: paymentConfig.webhookSecret, currency: paymentConfig.currency };
// YourBulkSMS starts from .env so OTPs work before the settings load (or if the table is missing)
const runtime = { twilio: null, infobip: null, bulksms: envBulkSms(), razorpaySource: 'env', bulksmsSource: envBulkSms() ? 'env' : 'none' };

const applyRuntimeConfig = async () => {
  try {
    const [rzp, tw, bulk, info] = await Promise.all([getRow('razorpay'), ...['twilio', 'bulksms', 'infobip'].map((p) => (storeSms.central() || notForCountry(p) ? null : getRow(p)))]);
    if (rzp?.enabled) {
      const c = razorpayCredentials(rzp);
      Object.assign(paymentConfig, { key: c.keyId, secret: c.keySecret, webhookSecret: c.webhookSecret, currency: c.currency || 'INR' });
      runtime.razorpaySource = `admin:${rzp.environment}`;
    } else {
      Object.assign(paymentConfig, ENV_PAYMENT);
      runtime.razorpaySource = 'env';
    }
    runtime.twilio = tw?.enabled ? twilioCredentials(tw) : null;
    runtime.infobip = info?.enabled ? infobipCredentials(info) : null;
    const adminBulk = bulk?.enabled ? bulkSmsCredentials(bulk) : null;
    if (adminBulk && !bulkSms.missingSettings(adminBulk).length) {
      runtime.bulksms = adminBulk;
      runtime.bulksmsSource = `admin:${bulk.environment}`;
    } else {
      // Enabled but incomplete (e.g. secrets unreadable after SETTINGS_ENCRYPTION_KEY changed): keep the .env fallback
      if (adminBulk) logger.warn(`YourBulkSMS is enabled in Integrations but its ${bulk.environment} settings are missing ${bulkSms.missingSettings(adminBulk).join(', ')}; using the .env fallback if complete`);
      runtime.bulksms = envBulkSms();
      runtime.bulksmsSource = runtime.bulksms ? 'env' : 'none';
    }
  } catch (error) {
    // Table missing (migration not run) or DB down: keep the .env values
    logger.warn(`Integration settings not loaded: ${error.message}`);
  }
};

/** Twilio Verify settings while enabled, else null (OTP falls back to the built-in provider) */
const activeTwilio = () => runtime.twilio;
/** YourBulkSMS settings while enabled in the admin panel, else complete .env settings, else null */
const activeBulkSms = () => (IS_TEST || !IN_INDIA ? null : runtime.bulksms);
/** Infobip settings while enabled (never under Jest: see IS_TEST), else null */
const activeInfobip = () => (IS_TEST || IN_INDIA ? null : runtime.infobip);
/** On our own server: what sends a store's SMS in its country, { provider, creds }; provider null when nothing is switched on */
const smsFor = (country) => {
  if (runtime.twilio) return { provider: 'twilio', creds: runtime.twilio };
  const provider = country === 'IN' ? 'bulksms' : 'infobip';
  return !IS_TEST && runtime[provider] ? { provider, creds: runtime[provider] } : { provider: null };
};
const bulkSmsSource = () => runtime.bulksmsSource;
const razorpaySource = () => runtime.razorpaySource;

/** Load at start-up and refresh every 5 minutes (other server instances pick up admin changes) */
const startIntegrationRefresh = () => {
  applyRuntimeConfig();
  const timer = setInterval(applyRuntimeConfig, 5 * 60 * 1000);
  if (timer.unref) timer.unref();
};

module.exports = {
  PROVIDERS, encrypt, decrypt, mask, getRow, secretsOf, publicView, saveIntegration, markTested,
  razorpayCredentials, twilioCredentials, bulkSmsCredentials, infobipCredentials, activeInfobip, PAID_SMS, SMS_LABELS, ALL_COUNTRIES, notForCountry, smsFor, envBulkSms, applyRuntimeConfig, activeTwilio, activeBulkSms, bulkSmsSource,
  razorpaySource, startIntegrationRefresh, integrationError,
};
