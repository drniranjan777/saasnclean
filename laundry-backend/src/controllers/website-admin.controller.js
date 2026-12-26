const fs = require('fs/promises');
const path = require('path');
const website = require('../services/website.service');
const accounts = require('../services/website-account.service');
const demos = require('../services/website-demo.service');
const deletions = require('../services/website-deletion.service');
const trials = require('../services/trial-stores.service');
const storeSms = require('../services/store-sms.service');
const clientStores = require('../services/client-stores.service');
const usage = require('../services/usage.service');
const icons = require('../services/icon.service');
const mail = require('../services/website-mail.service');
const { BLOCKS, COMMON, PAGE, POST, SETTINGS, SITES } = require('../config/website-blocks');
const { saveDataUrlImage, UPLOADS_DIR } = require('../services/upload.service');
const { sendSuccess } = require('../utils/response');

/** Super Admin → Website: our own site's pages, menus and sign-ups. On a client's server it only says it is off. */
const wrap = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const FOLDER = 'website';

const onlyOurs = (req, res, next) => (website.enabled() ? next() : next(website.problem(404, 'The website is not kept on this server')));

const overview = wrap(async (req, res) => {
  if (!website.enabled()) return sendSuccess(res, 200, 'Website', { enabled: false, centralSms: storeSms.central() });
  return sendSuccess(res, 200, 'Website', {
    enabled: true, url: website.siteUrl(), emailReady: mail.configured(), settings: await website.readSettings(), samples: await website.samples(),
    schema: { blocks: BLOCKS, common: COMMON, page: PAGE, post: POST, settings: SETTINGS, sites: SITES },
  });
});
const pages = wrap(async (req, res) => sendSuccess(res, 200, 'Pages', await website.listPages()));
const page = wrap(async (req, res) => sendSuccess(res, 200, 'Page', await website.readPage(req.params.id)));
const create = wrap(async (req, res) => sendSuccess(res, 201, 'Page made. Publish it when it is ready.', await website.createPage(req.body || {})));
const save = wrap(async (req, res) => sendSuccess(res, 200, 'Draft saved', await website.savePage(req.params.id, req.body || {})));
const remove = wrap(async (req, res) => sendSuccess(res, 200, 'Page deleted', { path: await website.deletePage(req.params.id) }));
const STEPS = { publish: ['Published', website.publishPage], unpublish: ['Taken off the website', website.unpublishPage], discard: ['Changes dropped', website.discardDraft] };
const step = wrap(async (req, res) => { const [message, run] = STEPS[req.params.step]; sendSuccess(res, 200, message, await run(req.params.id)); });
const settings = wrap(async (req, res) => sendSuccess(res, 200, 'Saved. The website shows it within a minute.', await website.saveSettings(req.body || {})));

const images = wrap(async (req, res) => {
  const dir = path.join(UPLOADS_DIR, FOLDER);
  const names = (await fs.readdir(dir).catch(() => [])).filter((n) => /\.(jpg|png|webp)$/.test(n));
  // The time is in the name: newest first
  const at = (n) => Number(/-(\d{13})-/.exec(n)?.[1]) || 0;
  sendSuccess(res, 200, 'Pictures', names.sort((a, b) => at(b) - at(a)).slice(0, 200).map((n) => `/uploads/${FOLDER}/${n}`));
});
/** { dataUrl, name }: the name helps Google, so it stays in the file's name */
const addImage = wrap(async (req, res) => {
  const name = String(req.body?.name || '').toLowerCase().replace(/\.[a-z]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'picture';
  sendSuccess(res, 201, 'Picture added', { image: await saveDataUrlImage(req.body?.dataUrl, FOLDER, name) });
});

/** Icons for every store's items and categories */
const listIcons = wrap(async (req, res) => sendSuccess(res, 200, 'Icons', await icons.listShared()));
const addIcon = wrap(async (req, res) => sendSuccess(res, 201, 'Icon added', await icons.addShared(req.body, req.user.id)));
const renameIcon = wrap(async (req, res) => sendSuccess(res, 200, 'Saved', await icons.renameShared(req.params.id, req.body?.name, req.user.id)));
const removeIcon = wrap(async (req, res) => { await icons.removeShared(req.params.id, req.user.id); sendSuccess(res, 200, 'Icon deleted'); });

const listAccounts = wrap(async (req, res) => sendSuccess(res, 200, 'Sign-ups', await accounts.listAccounts(req.query)));
const updateAccount = wrap(async (req, res) => sendSuccess(res, 200, 'Saved', await accounts.updateAccount(req.params.id, req.body)));

const listDemos = wrap(async (req, res) => sendSuccess(res, 200, 'Demo requests', await demos.list(req.query)));
const updateDemo = wrap(async (req, res) => sendSuccess(res, 200, 'Saved', await demos.update(req.params.id, req.body)));
const removeDemo = wrap(async (req, res) => { await demos.remove(req.params.id); sendSuccess(res, 200, 'Deleted'); });

const listDeletions = wrap(async (req, res) => sendSuccess(res, 200, 'Account deletion requests', await deletions.list(req.query)));
const updateDeletion = wrap(async (req, res) => sendSuccess(res, 200, 'Saved', await deletions.update(req.params.id, req.body)));
const removeDeletion = wrap(async (req, res) => { await deletions.remove(req.params.id); sendSuccess(res, 200, 'Removed'); });

/** The store we show in a demo: where it is and how to sign in. `ready: false`: not set up on this server. */
const demoStore = wrap(async (req, res) => sendSuccess(res, 200, 'Demo store', trials.enabled() ? { ready: true, ...(await trials.demo('state')) } : { ready: false }));
const resetDemoStore = wrap(async (req, res) => {
  const country = req.body?.country;
  if (!['IN', 'AE'].includes(country)) throw website.problem(422, 'Choose India or the UAE');
  sendSuccess(res, 202, 'The demo store is being made', { ready: true, ...(await trials.demo('reset', country)) });
});
const openDemoStore = wrap(async (req, res) => {
  const { ticket } = await trials.demo('open');
  sendSuccess(res, 200, 'The demo store is open', { url: `${await accounts.panelLogin()}?code=DEMO#ticket=${ticket}` });
});

const listStores = wrap(async (req, res) => sendSuccess(res, 200, 'Stores', await clientStores.list()));
const createStore = wrap(async (req, res) => sendSuccess(res, 202, 'The store is being made', await clientStores.create(req.body, req.user)));
const openStore = wrap(async (req, res) => sendSuccess(res, 200, 'Opening the store', await clientStores.open(req.params.code)));
const switchStore = wrap(async (req, res) => sendSuccess(res, 200, 'Saved', await clientStores.switchStore(req.params.code, req.body?.active)));
/** Each store's last day, stores and usage; asked apart from the list, which is asked for often while a store is being made */
const storesUsage = wrap(async (req, res) => sendSuccess(res, 200, 'Usage', await clientStores.usage()));
const storesPayments = wrap(async (req, res) => sendSuccess(res, 200, 'Payments', await clientStores.payments()));
const saveSmsPrices = wrap(async (req, res) => sendSuccess(res, 200, 'Prices saved', await usage.savePrices(req.body, req.user.id)));
const changeAccount = wrap(async (req, res) => { await clientStores.changeAccount(req.params.code, req.body); sendSuccess(res, 200, 'Saved'); });
const storePassword = wrap(async (req, res) => sendSuccess(res, 200, 'New password made', await clientStores.resetPassword(req.params.code)));

module.exports = { listDeletions, updateDeletion, removeDeletion, listIcons, addIcon, renameIcon, removeIcon, storesUsage, storesPayments, saveSmsPrices, changeAccount, listStores, createStore, switchStore, openStore, storePassword, listDemos, updateDemo, removeDemo, demoStore, resetDemoStore, openDemoStore, onlyOurs, overview, pages, page, create, save, remove, step, settings, images, addImage, accounts: listAccounts, updateAccount };
