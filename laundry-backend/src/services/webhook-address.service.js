const crypto = require('crypto');
const { IntegrationSetting } = require('../models');
const { baseUrl } = require('../utils/base-url');

/**
 * The address given to Razorpay for our subscription payments. It is this server's own unless the Super Admin saved
 * another one (a new domain in front of the server). Another address is saved only if a call to it arrives here:
 * with a wrong one, Razorpay's reports would be lost without anyone noticing.
 */
const PROVIDER = 'platform_razorpay';
const HEADER = 'X-NClean-Check';
const problem = (message) => Object.assign(new Error(message), { statusCode: 422 });

const usual = (req) => `${baseUrl(req)}/api/v1/payments/platform/webhook`;
const view = (req, row) => ({ webhookUrl: row?.config?._webhookUrl || usual(req), webhookUrlUsual: usual(req) });

/** What only this server can answer to `asked` */
const proof = (asked) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`webhook-address:${asked}`).digest('hex');

/** The answer to our own check call, or null for any other call */
const answerTo = (req) => {
  const asked = req.get(HEADER);
  return /^[0-9a-f]{32}$/.test(asked || '') ? { success: true, check: proof(asked) } : null;
};

const cleaned = (text) => {
  let url;
  try { url = new URL(String(text).trim()); } catch { throw problem('Enter the full address, starting with https://'); }
  const local = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw problem('The address must start with https://');
  if (url.username || url.password || url.search || url.hash) throw problem('Enter the address only, without ?, # or a password');
  if (url.href.length > 300) throw problem('The address is too long');
  return url.href;
};

const arrivesHere = async (url) => {
  const asked = crypto.randomBytes(16).toString('hex');
  try {
    // Razorpay doesn't follow a redirect, so neither does the check
    const res = await fetch(url, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', [HEADER]: asked }, body: '{}', signal: AbortSignal.timeout(8000) });
    return res.status === 200 && (await res.json()).check === proof(asked);
  } catch { return false; }
};

/** Empty (or the usual address): back to this server's own */
const save = async (req, text, actorId) => {
  const url = String(text ?? '').trim() ? cleaned(text) : '';
  const own = !url || url === usual(req);
  if (!own && !(await arrivesHere(url))) throw problem('Not saved: this address does not reach this server, so payments would not be reported. Check the domain and the path.');
  const [row] = await IntegrationSetting.findOrCreate({ where: { provider: PROVIDER }, defaults: { provider: PROVIDER } });
  const { _webhookUrl: before, ...config } = row.config || {};
  row.config = own ? config : { ...config, _webhookUrl: url };
  row.changed('config', true);
  row.updatedBy = actorId;
  await row.save();
  return { before: before || usual(req), ...view(req, row) };
};

module.exports = { view, save, answerTo };
