const crypto = require('crypto');
const { Booking } = require('../models/booking.model');
const { Location } = require('../models/location.model');
const { Invoice, BookingGarment, Service } = require('../models/billing.model');
const PosDraft = require('../models/pos-draft.model');
const { invoiceView } = require('../services/invoice.service');
const { getEffectiveSettings } = require('../services/invoice-settings.service');
const { tagNumberFor } = require('../services/garment.service');
const print = require('../services/print.service');

/**
 * Public printable pages opened from signed, short-lived links (GET /api/v1/print/…/:token).
 * Read-only, no-store, and a strict CSP (only this page's own script may run).
 */
const sendPage = (res, status, html, nonce) => {
  res.set({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': print.printCsp(nonce),
    'X-Robots-Tag': 'noindex',
    'Referrer-Policy': 'no-referrer',
  });
  return res.status(status).send(html);
};

const errorPage = (res, status, message) => {
  const nonce = crypto.randomBytes(12).toString('base64');
  return sendPage(res, status, `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Link unavailable</title></head>
<body style="font-family:sans-serif;text-align:center;padding:40px;color:#333"><h2>${print.esc(message)}</h2><p>Ask for a new link from the app or the store.</p></body></html>`, nonce);
};

const readToken = (req, ...types) => {
  try {
    const payload = print.verifyPrintLink(req.params.token);
    return types.includes(payload.t) ? payload : null;
  } catch (error) {
    return null;
  }
};

/** The store's language and payment QR code for its invoices, as they are set now (an invoice issued before has them too) */
const nowOf = async (invoice, req) => {
  const s = await getEffectiveSettings(invoice.locationId);
  return { lang: req.query.lang || s.language, pay: s.show.paymentQr ? { qrUrl: s.paymentQrUrl, id: s.paymentId } : null };
};

const passQuery = (req) => new URLSearchParams(Object.fromEntries(Object.entries(req.query).filter(([k]) => k === 'print' || k === 'lang'))).toString();

/** GET /api/v1/print/invoice/:token?size=a4|a5|80mm|58mm&print=1 */
const invoicePage = async (req, res, next) => {
  const payload = readToken(req, 'inv');
  if (!payload) return errorPage(res, 410, 'This invoice link has expired');
  try {
    const invoice = await Invoice.findByPk(payload.id);
    if (!invoice) return errorPage(res, 404, 'Invoice not found');
    const nonce = crypto.randomBytes(12).toString('base64');
    const html = print.renderInvoiceHtml(await invoiceView(invoice), { size: req.query.size, autoPrint: req.query.print === '1', query: passQuery(req), nonce, ...await nowOf(invoice, req) });
    return sendPage(res, 200, html, nonce);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /invoice/<order number>-<key> — an order's invoice, from the link its customer got on WhatsApp.
 * Links sent before are /api/v1/invoice/<order number>-<longer key>.
 */
const customerInvoicePage = async (req, res, next) => {
  try {
    const { orderNumber, key } = print.readInvoiceLink(req.params.link) || {};
    const booking = orderNumber && await Booking.findOne({ where: { orderNumber }, attributes: ['id'] });
    if (!booking || !print.isInvoiceKey(key, booking.id)) return errorPage(res, 404, 'Invoice not found');
    const invoice = await Invoice.findOne({ where: { bookingId: booking.id, status: 'issued' } });
    if (!invoice) return errorPage(res, 404, 'This order has no invoice at the moment');
    const nonce = crypto.randomBytes(12).toString('base64');
    const view = await invoiceView(invoice);
    const html = print.renderInvoiceHtml({ ...view, meta: { ...view.meta, copies: 1 } }, { size: 'a4', nonce, customer: true, ...await nowOf(invoice, req) }); // one, on a page: it is saved, not printed at the counter
    return sendPage(res, 200, html, nonce);
  } catch (error) {
    next(error);
  }
};

/** An order's garments and which of them to print: { booking, garments, wanted } */
const orderTags = async (bookingId, wanted) => {
  const booking = await Booking.findByPk(bookingId);
  if (!booking) return { error: 'Order not found' };
  return { booking, garments: await BookingGarment.findAll({ where: { bookingId: booking.id }, order: [['sequence', 'ASC']] }), wanted };
};

/**
 * The same for a counter bill that isn't saved yet: the order it will become, as far as a tag shows it. Once it is
 * saved, the order's own garments are used (a print page left open keeps working).
 */
const draftTags = async (draftId, sequences) => {
  const wanted = (g) => (sequences || []).includes(g.sequence);
  const draft = await PosDraft.findByPk(draftId);
  if (!draft) return { error: 'This bill was deleted' };
  if (draft.status === 'done') return orderTags(draft.bookingId, wanted);
  const { garments = [], customer, ready } = draft.bill;
  const booking = {
    orderNumber: draft.orderNumber, locationId: draft.locationId, customerPhone: customer?.phone,
    estimatedDeliveryDate: ready?.date, dueTime: ready?.time, created_at: draft.get('created_at'),
  };
  return { booking, garments: garments.map(g => ({ ...g, sequence: g.seq, printedAs: draft.tagNumbers[g.seq] })).sort((a, b) => a.sequence - b.sequence), wanted };
};

/** GET /api/v1/print/tags/:token?size=40x25|50x25|50x30|a4&print=1 — tags of an order, or of a bill before payment */
const tagsPage = async (req, res, next) => {
  const payload = readToken(req, 'tags', 'dtags');
  if (!payload) return errorPage(res, 410, 'This tag link has expired');
  try {
    const some = Array.isArray(payload.g) && payload.g.length ? new Set(payload.g) : null;
    const source = payload.t === 'dtags' ? await draftTags(payload.d, payload.s) : await orderTags(payload.b, (g) => !some || some.has(g.id));
    if (source.error) return errorPage(res, 404, source.error);
    const { booking, garments, wanted } = source;
    if (!garments.some(wanted)) return errorPage(res, 404, 'No garments to print');
    const [location, settings, services] = await Promise.all([
      booking.locationId ? Location.findByPk(booking.locationId, { attributes: ['code', 'name'] }) : null,
      getEffectiveSettings(booking.locationId),
      Service.findAll({ attributes: ['id', 'name', 'isDefault'] }),
    ]);
    // What saving the order gives each garment of a bill: its tag number, and the default service when none was chosen
    const all = garments.map(g => (g.tagNumber ? g : {
      ...g, tagNumber: g.printedAs || tagNumberFor(settings.tag, location?.code, booking.orderNumber, g.sequence), serviceId: g.serviceId || services.find(s => s.isDefault)?.id,
    }));
    // Garment numbering (SHIRT - 02) counts across the whole order, even when printing a few tags
    const models = print.tagModels({ garments: all, booking, location, settings, serviceNames: new Map(services.map(s => [s.id, s.name])) });
    const nonce = crypto.randomBytes(12).toString('base64');
    const html = print.renderTagsHtml(models.filter((m, i) => wanted(all[i])), settings.tag, {
      size: req.query.size, autoPrint: req.query.print === '1', query: passQuery(req), title: `Tags · order ${booking.orderNumber}`, nonce,
    });
    return sendPage(res, 200, html, nonce);
  } catch (error) {
    next(error);
  }
};

module.exports = { customerInvoicePage, invoicePage, tagsPage };
