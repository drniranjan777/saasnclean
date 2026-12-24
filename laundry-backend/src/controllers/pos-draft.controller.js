const drafts = require('../services/pos-draft.service');
const counter = require('../services/pos-counter.service');
const { draftTagsLink } = require('./billing.controller');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid, scopedLocationId, canAccessLocation } = require('../utils/location-scope');

/**
 * The Counter billing page (/api/v1/admin/pos/…, front desk only): the store's billing settings, customer lookup and
 * bills in progress. An answer about a draft that can't be used carries errors: [{ code }]:
 * DRAFT_DONE (with orderId, orderNumber), DRAFT_OPEN or DRAFT_TAKEN (with updatedBy, updatedAt) or DRAFT_GONE.
 *
 * holder: starting or resuming a bill returns one, and the screen sends it with everything it does to the bill. When
 * another screen has taken the bill over since, the answer is DRAFT_TAKEN.
 */

/** Service errors with a statusCode become API errors; anything else goes to the error handler */
const route = (fn) => async (req, res, next) => {
  try {
    return await fn(req, res);
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message, error.errors || null);
    return next(error);
  }
};

/** The store of a request: the branch user's own or the one picked in the header, else the one the owner names */
const storeOf = (req) => scopedLocationId(req) || [req.body?.locationId, req.query.locationId].find(isUuid) || null;
/** What every by-id action needs */
const target = (req) => ({
  id: req.params.id, canAccess: (locationId) => canAccessLocation(req, locationId), actorId: req.user.id, holder: req.body?.holder || req.query.holder || null,
});

/** GET /admin/pos/config?locationId= */
const getConfig = route(async (req, res) => {
  const locationId = storeOf(req);
  if (!locationId) return sendError(res, 422, 'Choose a store');
  const config = await counter.counterConfig(locationId);
  return config ? sendSuccess(res, 200, 'Billing settings fetched', config) : sendError(res, 404, 'Store not found');
});

/** GET /admin/pos/customers?search= (3 characters or more; fewer find nobody) */
const searchCustomers = route(async (req, res) => sendSuccess(res, 200, 'Customers fetched', await counter.findCustomers(req.query.search, storeOf(req))));

/** POST /admin/pos/drafts { locationId? } — start a bill: reserves its order number */
const createDraft = route(async (req, res) => {
  const draft = await drafts.createDraft({ locationId: storeOf(req), actorId: req.user.id });
  return sendSuccess(res, 201, `Order number ${draft.orderNumber} reserved`, { draft });
});

/** GET /admin/pos/drafts — bills on hold or open on a screen */
const listDrafts = route(async (req, res) => sendSuccess(res, 200, 'Bills in progress fetched', await drafts.listDrafts(storeOf(req))));

/** PUT /admin/pos/drafts/:id { bill, hold?, holder } */
const saveDraft = route(async (req, res) => {
  const hold = req.body?.hold === true;
  const draft = await drafts.saveDraft({ ...target(req), bill: req.body?.bill, hold });
  return sendSuccess(res, 200, hold ? `Bill #${draft.orderNumber} is on hold` : 'Bill saved', { draft });
});

/** POST /admin/pos/drafts/:id/resume { takeOver? } */
const resumeDraft = route(async (req, res) => {
  const draft = await drafts.resumeDraft({ ...target(req), takeOver: req.body?.takeOver === true });
  return sendSuccess(res, 200, `Bill #${draft.orderNumber} is open`, { draft });
});

/** DELETE /admin/pos/drafts/:id?holder= — a held bill needs no holder */
const deleteDraft = route(async (req, res) => {
  const deleted = await drafts.deleteDraft(target(req));
  return sendSuccess(res, 200, `Bill #${deleted.orderNumber} deleted`, deleted);
});

/** POST /admin/pos/drafts/:id/tags/print { bill, sequences?, size?, holder } — tags before payment: saves the bill, returns the print link */
const printDraftTags = route(async (req, res) => {
  const { draft, sequences, reprints } = await drafts.printDraftTags({ ...target(req), bill: req.body?.bill, sequences: req.body?.sequences });
  const count = sequences.length;
  return sendSuccess(res, 200, `${count} tag${count === 1 ? '' : 's'}${reprints ? ` (${reprints} reprint${reprints === 1 ? '' : 's'})` : ''} ready to print`, {
    url: draftTagsLink(req, draft.id, sequences, { size: req.body?.size, print: true }), count, reprints, draft,
  });
});

module.exports = { getConfig, searchCustomers, createDraft, listDrafts, saveDraft, resumeDraft, deleteDraft, printDraftTags };
