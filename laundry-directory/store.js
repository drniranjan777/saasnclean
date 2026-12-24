const fs = require('fs');
const path = require('path');

const FILE = process.env.CLIENTS_FILE || path.join(__dirname, 'clients.json');

const normalizeCode = (code) => String(code || '').trim().toUpperCase();
const validCode = (code) => /^[A-Z0-9]{3,20}$/.test(code);
const LOCAL = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)$/;

/** The client's API address, checked and without a trailing slash. Plain http is only for tests on a local network. */
const checkApiUrl = (value) => {
  let url;
  try { url = new URL(String(value)); } catch { throw new Error('The API address is not a valid URL'); }
  if (url.username || url.password || url.search || url.hash) throw new Error('The API address must not hold a login, ? or #');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.test(url.hostname))) {
    throw new Error('The API address must start with https://');
  }
  const clean = url.href.replace(/\/+$/, '');
  if (!clean.endsWith('/api/v1')) throw new Error('The API address must end in /api/v1');
  return clean;
};

/** { CODE: { name, apiUrl, active } } */
const readClients = () => {
  let text;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${FILE} is not a list of clients`);
  return data;
};

/** Written beside the file and moved over it, so the service never reads half a file */
const writeClients = (clients) => {
  fs.writeFileSync(`${FILE}.tmp`, `${JSON.stringify(clients, null, 2)}\n`);
  fs.renameSync(`${FILE}.tmp`, FILE);
};

module.exports = { FILE, normalizeCode, validCode, checkApiUrl, readClients, writeClients };
