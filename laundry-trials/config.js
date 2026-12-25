const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

/** Settings from the environment, or .env beside this file. Checked here, so a mistake stops the start and not a customer. */
const load = (env = process.env) => {
  const need = (k) => { if (!env[k]) throw new Error(`${k} is missing in .env`); return env[k]; };
  const number = (k, fallback) => { const n = Number(env[k] || fallback); if (!Number.isInteger(n) || n < 1) throw new Error(`${k} must be a whole number`); return n; };
  const backend = path.resolve(need('BACKEND_DIR'));
  if (!fs.existsSync(path.join(backend, 'server.js'))) throw new Error(`There is no backend in ${backend}`);
  if (fs.existsSync(path.join(backend, '.env'))) throw new Error(`${backend} holds a .env, so it belongs to a real store. Trials need a copy of the backend without one.`);
  const token = need('TRIALS_TOKEN');
  if (token.length < 32) throw new Error('TRIALS_TOKEN needs at least 32 characters');
  return {
    backend, token, port: number('PORT', 5070), storesUrl: new URL(need('STORES_URL')).origin,
    publicUrl: new URL(env.PUBLIC_URL || need('STORES_URL')).origin,
    db: { host: env.DB_HOST || 'localhost', port: number('DB_PORT', 5432), user: need('DB_USER'), password: need('DB_PASSWORD') },
    data: path.resolve(env.DATA_DIR || path.join(__dirname, 'stores')), prefix: env.DB_PREFIX || 'nclean_trial_', realPrefix: env.STORE_DB_PREFIX || 'nclean_store_',
    directoryUrl: new URL(env.DIRECTORY_URL || 'http://127.0.0.1:5050').origin, // the Company Codes: a new store's must be free
    smsUrl: env.SMS_URL ? String(new URL(env.SMS_URL)).replace(/\/+$/, '') : '', // our backend, .../api/v1; empty: the address of NCLEAN in the Company Codes
    idleMs: number('IDLE_MINUTES', 15) * 60000, maxRunning: number('MAX_RUNNING', 10), maxStores: number('MAX_STORES', 300),
    // pg and jsonwebtoken are the backend's own copies: nothing to install here
    need: createRequire(path.join(backend, 'package.json')),
  };
};
const fromFile = () => { try { process.loadEnvFile(path.join(__dirname, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; } return load(); };

module.exports = { load, fromFile };
