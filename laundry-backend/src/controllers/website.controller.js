const website = require('../services/website.service');
const accounts = require('../services/website-account.service');
const demos = require('../services/website-demo.service');
const deletions = require('../services/website-deletion.service');
const storeAccount = require('../services/store-account.service');
const { WEBSITE_COUNTRIES, EMIRATES } = require('../config/website-countries');
const { sendSuccess } = require('../utils/response');

/** What our website (websites/) asks for: its pages, and the trial accounts. The browser reaches it through the website's own address. */
const COOKIE = 'nclean_site';
const secure = () => website.siteUrl().startsWith('https://');
const cookieOf = (req) => {
  const part = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  const token = part ? part.slice(COOKIE.length + 1) : '';
  return /^[\w-]{40,60}$/.test(token) ? token : '';
};
const setCookie = (res, token, expires) => res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secure(), path: '/', expires });

const wrap = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };

const onlyOurs = (req, res, next) => (website.enabled() ? next() : next(website.problem(404, 'Not found')));

const site = wrap(async (req, res) => sendSuccess(res, 200, 'Website', { ...(await website.getSite()), countries: WEBSITE_COUNTRIES, emirates: EMIRATES, plans: await storeAccount.listPlans().then((all) => all.filter((p) => p.isActive)) }));
const page = wrap(async (req, res) => sendSuccess(res, 200, 'Page', await website.getPage(req.query.path, req.query.preview)));

const signIn = async (res, account) => {
  const { token, expiresAt } = await accounts.openSession(account.id);
  setCookie(res, token, expiresAt);
  return accounts.view(account);
};
const askDemo = wrap(async (req, res) => sendSuccess(res, 201, 'Code sent', await demos.ask(req.body)));
const confirmDemo = wrap(async (req, res) => sendSuccess(res, 200, 'Email confirmed', await demos.confirm(req.body?.id, req.body?.code)));
const openDemo = wrap(async (req, res) => sendSuccess(res, 200, 'The demo is open', await demos.open(req.body?.key)));
const askDeletion = wrap(async (req, res) => sendSuccess(res, 201, 'Request received', await deletions.ask(req.body)));
const signUp = wrap(async (req, res) => sendSuccess(res, 201, 'Code sent', await accounts.signUp(req.body)));
const resend = wrap(async (req, res) => { await accounts.resend(req.body?.id); sendSuccess(res, 200, 'New code sent'); });
const verify = wrap(async (req, res) => sendSuccess(res, 200, 'Your trial is ready', await signIn(res, await accounts.verify(req.body?.id, req.body?.code))));
const logIn = wrap(async (req, res) => sendSuccess(res, 200, 'Logged in', await signIn(res, await accounts.logIn(req.body))));
const forgot = wrap(async (req, res) => sendSuccess(res, 200, 'Code sent', await accounts.askReset(req.body)));
const reset = wrap(async (req, res) => sendSuccess(res, 200, 'Password changed', await signIn(res, await accounts.resetPassword(req.body))));
const logOut = wrap(async (req, res) => {
  const token = cookieOf(req);
  if (token) await accounts.closeSession(token);
  res.clearCookie(COOKIE, { path: '/', sameSite: 'lax', secure: secure(), httpOnly: true });
  sendSuccess(res, 200, 'Logged out');
});

const signedIn = async (req, res, next) => {
  try {
    req.siteToken = cookieOf(req);
    req.siteAccount = await accounts.accountOf(req.siteToken);
    return req.siteAccount ? next() : next(website.problem(401, 'Please log in'));
  } catch (e) { return next(e); }
};
const answer = (message, work) => wrap(async (req, res) => { await work(req); sendSuccess(res, 200, message, await accounts.view(req.siteAccount)); });
const me = answer('Your account', async () => {});
const saveMe = answer('Saved', (req) => accounts.saveProfile(req.siteAccount, req.body));
const savePassword = answer('Password changed', (req) => accounts.changePassword(req.siteAccount, req.body, req.siteToken));
const saveWorkspace = answer('Saved', (req) => accounts.saveWorkspace(req.siteAccount, req.body));
const askPlan = answer('We will contact you soon', (req) => accounts.askPlan(req.siteAccount, req.body?.period));

const openStore = wrap(async (req, res) => sendSuccess(res, 200, 'Your store is open', { url: await accounts.openStore(req.siteAccount) }));

module.exports = { askDeletion, askDemo, confirmDemo, openDemo, openStore, onlyOurs, site, page, signUp, resend, verify, logIn, logOut, forgot, reset, signedIn, me, saveMe, savePassword, saveWorkspace, askPlan };
