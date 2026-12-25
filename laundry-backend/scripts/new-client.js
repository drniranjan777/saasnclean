/**
 * Set up a new client in this copy of the server: its .env, database, tables, sign-ins and starting data.
 * Run it once, in a fresh folder of its own (never in another client's folder), after npm ci:
 *
 *   node scripts/new-client.js --code FRESHWASH --name "Fresh Wash" --api https://freshwash.example.com
 *     --panel https://panel.yourcompany.com --port 5003 --owner owner@freshwash.com --super you@yourcompany.com
 *     --phone 9812345678 --email help@freshwash.com
 *
 * Optional: --db-host localhost --db-port 5432 --db-user postgres --db-name laundry_freshwash --tag FW --tagline "…"
 *           --country AE (IN unless given: decides the currency, the payment gateways offered and Arabic)
 * The new client starts on a 7-day trial; the Monthly and Yearly prices of its country are in the Super Admin.
 * The database password is asked for, or read from the DB_PASSWORD environment variable.
 *
 * It never touches an existing .env or a database that already has tables. If it stops half way, correct the
 * reason and run:  node scripts/new-client.js --resume
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const FLAGS = ['code', 'name', 'api', 'panel', 'port', 'owner', 'super', 'phone', 'email', 'tag', 'tagline', 'country', 'db-host', 'db-port', 'db-user', 'db-name'];
const LOCAL = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)$/;

const { COUNTRIES } = require('../src/config/countries');

class Problem extends Error {}

const parseArgs = (argv) => {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i].replace(/^--/, '');
    if (argv[i] === '--resume') { out.resume = true; continue; }
    if (!argv[i].startsWith('--') || !FLAGS.includes(key)) throw new Problem(`Not known: ${argv[i]}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Problem(`${argv[i]} needs a value`);
    out[key] = value.trim();
    i += 1;
  }
  return out;
};

/** An address without a path: https, or http on a local network for tests */
const origin = (flag, value) => {
  let url;
  try { url = new URL(value); } catch { throw new Problem(`--${flag} is not a valid address`); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.test(url.hostname))) throw new Problem(`--${flag} must start with https://`);
  if (url.pathname !== '/' || url.search || url.hash || url.username) throw new Problem(`--${flag} must be only the address, e.g. https://name.example.com`);
  return url.origin;
};

/** Everything the .env holds for this client, checked. Secrets are new for every client. */
const settingsFor = (a, dbPassword) => {
  const missing = ['code', 'name', 'api', 'panel', 'port', 'owner', 'super', 'phone', 'email'].filter((k) => !a[k]);
  if (missing.length) throw new Problem(`Missing: ${missing.map((k) => `--${k}`).join(' ')}`);
  const code = a.code.toUpperCase();
  if (!/^[A-Z0-9]{3,20}$/.test(code)) throw new Problem('--code is 3 to 20 letters and digits');
  for (const k of ['owner', 'super', 'email']) if (!/^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/.test(a[k])) throw new Problem(`--${k} is not a valid email`);
  if (a.owner.toLowerCase() === a.super.toLowerCase()) throw new Problem('--owner and --super must be different emails');
  const country = (a.country || 'IN').toUpperCase();
  if (!COUNTRIES[country]) throw new Problem(`--country is one of: ${Object.keys(COUNTRIES).join(', ')}`);
  let phone = a.phone.replace(/[\s()-]/g, '');
  if (country === 'IN') {
    phone = phone.replace(/^\+?91(?=\d{10}$)/, '');
    if (!/^[6-9]\d{9}$/.test(phone)) throw new Problem('--phone is a 10-digit mobile number');
    phone = `+91${phone}`;
  } else if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Problem('--phone is the full number with + and the country code');
  const port = Number(a.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Problem('--port is a number from 1024 to 65535');
  const dbName = a['db-name'] || `laundry_${code.toLowerCase()}`;
  if (!/^[a-z][a-z0-9_]{2,50}$/.test(dbName)) throw new Problem('--db-name is small letters, digits and _');
  const tag = (a.tag || code.slice(0, 3)).toUpperCase();
  if (!/^[A-Z0-9]{2,6}$/.test(tag)) throw new Problem('--tag is 2 to 6 letters and digits');
  const hex = (n) => crypto.randomBytes(n).toString('hex');
  return {
    NODE_ENV: 'production', PORT: String(port), TRUST_PROXY: '1',
    PUBLIC_BASE_URL: origin('api', a.api), CORS_ORIGIN: origin('panel', a.panel),
    DB_HOST: a['db-host'] || 'localhost', DB_PORT: a['db-port'] || '5432', DB_NAME: dbName, DB_USER: a['db-user'] || 'postgres', DB_PASSWORD: dbPassword,
    JWT_SECRET: hex(48), JWT_EXPIRES_IN: '7d', JWT_REFRESH_SECRET: hex(48), JWT_REFRESH_EXPIRES_IN: '30d', SETTINGS_ENCRYPTION_KEY: hex(32),
    ADMIN_EMAIL: a.owner.toLowerCase(), ADMIN_PASSWORD: hex(8), SUPERADMIN_EMAIL: a.super.toLowerCase(), SUPERADMIN_PASSWORD: hex(12),
    APP_NAME: a.name, APP_TAGLINE: a.tagline || 'Laundry, picked up and delivered', TAG_BRAND: tag,
    SUPPORT_PHONE: phone, STORE_COUNTRY: country, SUPPORT_EMAIL: a.email,
    SMS_HOURLY_LIMIT: '300', SMS_DAILY_LIMIT: '2000',
  };
};

const envLine = (key, value) => {
  const v = String(value);
  if (/[\r\n]/.test(v)) throw new Problem(`${key} can't hold a line break`);
  const quote = ["'", '"', '`'].find((q) => !v.includes(q) && !(q === '"' && v.includes('\\')));
  if (!quote) throw new Problem(`${key} holds too many kinds of quotes`);
  return `${key}=${/^[\w.:/@+-]*$/.test(v) ? v : quote + v + quote}`;
};

const askHidden = (question) => new Promise((resolve, reject) => {
  if (!process.stdin.isTTY) { reject(new Problem('Set the DB_PASSWORD environment variable')); return; }
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  rl._writeToOutput = () => {}; // what is typed is not shown
});

const portFree = (port) => new Promise((resolve) => {
  const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)));
  s.listen(port);
});

const connect = async (env, database) => {
  const { Client } = require('pg');
  const c = new Client({ host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER, password: env.DB_PASSWORD, database });
  try { await c.connect(); } catch (e) { throw new Problem(`Can't open the database: ${e.message}`); }
  return c;
};

/** Creates the database. One that already holds tables is someone's data: refused. */
const createDatabase = async (env) => {
  const c = await connect(env, 'postgres');
  let exists;
  try {
    exists = (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [env.DB_NAME])).rowCount > 0;
    if (!exists) await c.query(`CREATE DATABASE "${env.DB_NAME}"`);
  } catch (e) { throw new Problem(`Can't create the database: ${e.message}`); } finally { await c.end(); }
  if (!exists) return;
  const d = await connect(env, env.DB_NAME);
  const tables = (await d.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'")).rows[0].n;
  await d.end();
  if (tables) throw new Problem(`The database ${env.DB_NAME} already has data. Every client needs a database of its own: choose another --db-name.`);
};

const step = (title, args, env) => {
  process.stdout.write(`${title}… `);
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' });
  if (r.status !== 0) {
    console.log('failed');
    throw new Problem(`${(r.stderr || r.stdout || r.error?.message || '').trim().split('\n').slice(-6).join('\n')}\n\nCorrect this, then run: node scripts/new-client.js --resume`);
  }
  console.log('done');
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  let env;
  if (args.resume) {
    if (!fs.existsSync(ENV_FILE)) throw new Problem('There is no .env here: nothing to resume');
    env = require('dotenv').parse(fs.readFileSync(ENV_FILE));
    if (env.NODE_ENV !== 'production' || !env.APP_NAME || !env.SUPERADMIN_PASSWORD) throw new Problem("This .env wasn't made by new-client.js");
  } else {
    if (fs.existsSync(ENV_FILE)) throw new Problem('This folder already has a .env, so it belongs to a client. Use a fresh folder.');
    settingsFor(args, ''); // mistakes first, before asking for a password
    env = settingsFor(args, process.env.DB_PASSWORD ?? await askHidden('Database password: '));
    if (!(await portFree(Number(env.PORT)))) throw new Problem(`Port ${env.PORT} is in use on this computer. Choose another --port.`);
    const text = `# ${args.code.toUpperCase()}: made by scripts/new-client.js. Keep it secret and backed up; never copy it to another client.\n${Object.entries(env).map(([k, v]) => envLine(k, v)).join('\n')}\n`;
    await createDatabase(env);
    fs.writeFileSync(ENV_FILE, text, { flag: 'wx', mode: 0o600 });
    console.log(`Database ${env.DB_NAME} and .env… done`);
  }

  let cli;
  try { cli = path.join(path.dirname(require.resolve('sequelize-cli/package.json', { paths: [ROOT] })), 'lib', 'sequelize'); } catch { throw new Problem('Run npm ci here first, then: node scripts/new-client.js --resume'); }
  step('Tables', [cli, 'db:migrate'], env);
  step("Owner's sign-in", ['scripts/create-admin.js'], env);
  step('Super Admin', ['scripts/create-superadmin.js'], env);
  step('Starting data', ['scripts/starter-data.js'], env);
  step('Country and 7-day trial', ['scripts/start-trial.js'], env);

  const code = args.code?.toUpperCase() || '<CODE>';
  console.log(`
${env.APP_NAME} is set up. The passwords are in .env (ADMIN_PASSWORD for the owner, SUPERADMIN_PASSWORD for you).

Next:
 1. Start it with your process manager: node server.js   (port ${env.PORT})
 2. Point ${env.PUBLIC_BASE_URL} at that port in nginx, with https
 3. In laundry-directory:  node client.js add ${code} "${env.APP_NAME}" ${env.PUBLIC_BASE_URL}/api/v1
 4. SMS: on NClean's own server run  node scripts/store-sms-token.js ${code}  and put the three lines into this
    .env, then restart (until then customers get no OTP). Super Admin, under Store subscription: check the country's Monthly and Yearly prices and add your Razorpay keys, so the owner can renew. The 7-day trial has started
 5. Owner, in the panel or the owner app: check the sample PRICES, add the pincodes (in the UAE: areas) served, the
    store's address, GST or VAT, the app pages (terms, privacy, about) and the payment gateway keys`);
};

if (require.main === module) {
  main().catch((e) => { console.error(e instanceof Problem ? e.message : e); process.exitCode = 1; });
}

module.exports = { parseArgs, settingsFor, envLine, Problem };
