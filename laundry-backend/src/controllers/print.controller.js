const crypto = require('crypto');
const { Booking } = require('../models/booking.model');
const { Location } = require('../models/location.model');
const { Invoice, BookingGarment, Service } = require('../models/billing.model');
const { invoiceView } = require('../services/invoice.service');
const { getEffectiveSettings } = require('../services/invoice-settings.service');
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

const readToken = (req, type) => {
  try {
    const payload = print.verifyPrintLink(req.params.token);
    return payload.t === type ? payload : null;
  } catch (error) {
    return null;
  }
};

const passQuery = (req) => new URLSearchParams(Object.fromEntries(Object.entries(req.query).filter(([k]) => k === 'print'))).toString();

/** GET /api/v1/print/invoice/:token?size=a4|a5|80mm|58mm&print=1 */
const invoicePage = async (req, res, next) => {
  const payload = readToken(req, 'inv');
  if (!payload) return errorPage(res, 410, 'This invoice link has expired');
  try {
    const invoice = await Invoice.findByPk(payload.id);
    if (!invoice) return errorPage(res, 404, 'Invoice not found');
    const nonce = crypto.randomBytes(12).toString('base64');
    const html = print.renderInvoiceHtml(await invoiceView(invoice), { size: req.query.size, autoPrint: req.query.print === '1', query: passQuery(req), nonce });
    return sendPage(res, 200, html, nonce);
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/print/tags/:token?size=40x25|50x25|50x30|a4&print=1 */
const tagsPage = async (req, res, next) => {
  const payload = readToken(req, 'tags');
  if (!payload) return errorPage(res, 410, 'This tag link has expired');
  try {
    const booking = await Booking.findByPk(payload.b);
    if (!booking) return errorPage(res, 404, 'Order not found');
    const where = { bookingId: booking.id, ...(Array.isArray(payload.g) && payload.g.length ? { id: payload.g } : {}) };
    const [garments, location, settings, services] = await Promise.all([
      BookingGarment.findAll({ where, order: [['sequence', 'ASC']] }),
      booking.locationId ? Location.findByPk(booking.locationId, { attributes: ['code', 'name'] }) : null,
      getEffectiveSettings(booking.locationId),
      Service.findAll({ attributes: ['id', 'name'] }),
    ]);
    if (!garments.length) return errorPage(res, 404, 'No garments to print');
    // Garment numbering (SHIRT - 02) counts across the whole order, even when printing a few tags
    const all = Array.isArray(payload.g) && payload.g.length ? await BookingGarment.findAll({ where: { bookingId: booking.id }, order: [['sequence', 'ASC']] }) : garments;
    const models = print.tagModels({ garments: all, booking, location, settings, serviceNames: new Map(services.map(s => [s.id, s.name])) });
    const wanted = new Set(garments.map(g => g.tagNumber));
    const nonce = crypto.randomBytes(12).toString('base64');
    const html = print.renderTagsHtml(models.filter(m => wanted.has(m.tagNumber)), settings.tag, {
      size: req.query.size, autoPrint: req.query.print === '1', query: passQuery(req), title: `Tags · order ${booking.orderNumber}`, nonce,
    });
    return sendPage(res, 200, html, nonce);
  } catch (error) {
    next(error);
  }
};

module.exports = { invoicePage, tagsPage };
