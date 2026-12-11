const { Op } = require('sequelize');
const crypto = require('crypto');
const { sequelize } = require('../config/db');
const { Item, Category } = require('../models/category.model');
const { BookingItem } = require('../models/booking.model');
const { Service, ServiceItemPrice, BookingGarment, InvoiceSettings } = require('../models/billing.model');
const { Location } = require('../models/location.model');
const Vendor = require('../models/vendor.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid, scopedLocationId, canAccessLocation } = require('../utils/location-scope');
const { scopedVendorId, canAccessVendor } = require('../utils/vendor-scope');
const { audit } = require('../services/audit.service');
const { saveDataUrlImage } = require('../services/upload.service');
const settingsService = require('../services/invoice-settings.service');
const integrations = require('../services/integration.service');
const twilio = require('../services/twilio.service');
const yourbulksms = require('../services/yourbulksms.service');
const sms = require('../services/sms.service');
const print = require('../services/print.service');
const { baseUrl } = require('./billing.controller');
const { isAmount, toPaise, fromPaise } = require('../utils/money');

const clean = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const fail = (res, code, message) => sendError(res, code, message);

// Short-lived hashes of OTPs sent by the YourBulkSMS "Send test OTP" action, so "Verify code" can check them.
// Keyed by `${environment}:${testPhone}`; never a secret (only a keyed hash), and gone on restart.
const ybTestOtps = new Map();
const YB_TEST_TTL_MS = 10 * 60 * 1000;

// ===== Service master =====

/** GET /admin/services — all services (inactive ones too) */
const listServices = async (req, res, next) => {
  try {
    const vendorId = scopedVendorId(req); // merchant sees only its own wash types; admin sees all
    const services = await Service.findAll({ where: vendorId ? { vendorId } : {}, order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
    const counts = await ServiceItemPrice.findAll({ attributes: ['serviceId', [sequelize.fn('COUNT', sequelize.col('id')), 'count']], group: ['serviceId'], raw: true });
    const byId = new Map(counts.map(c => [c.serviceId, Number(c.count)]));
    return sendSuccess(res, 200, 'Services fetched', services.map(s => ({ ...s.toJSON(), pricedItems: byId.get(s.id) || 0 })));
  } catch (error) {
    next(error);
  }
};

const serviceInput = (body, partial = false) => {
  const out = {};
  if (!partial || body.name !== undefined) {
    out.name = clean(body.name, 80);
    if (out.name.length < 2) return { error: 'Enter the service name' };
  }
  if (!partial || body.code !== undefined) {
    out.code = clean(body.code || body.name, 30).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (out.code.length < 2) return { error: 'Enter a short code (letters and numbers)' };
  }
  if (body.description !== undefined) out.description = clean(body.description, 300) || null;
  if (body.icon !== undefined) out.icon = clean(body.icon, 40) || null;
  if (body.isActive !== undefined) out.isActive = !!body.isActive;
  if (body.sortOrder !== undefined) out.sortOrder = Number.isInteger(Number(body.sortOrder)) ? Number(body.sortOrder) : 0;
  return { data: out };
};

/** POST /admin/services */
const createService = async (req, res, next) => {
  const input = serviceInput(req.body || {});
  if (input.error) return fail(res, 422, input.error);
  try {
    const vendorId = scopedVendorId(req) || await Vendor.getDefaultVendorId();
    if (await Service.findOne({ where: { code: input.data.code, vendorId } })) return fail(res, 409, `Code ${input.data.code} is already used`);
    const service = await Service.create({ ...input.data, vendorId });
    await audit(req, { action: 'service.create', entity: 'service', entityId: service.id, after: service });
    return sendSuccess(res, 201, `Service ${service.name} added`, service);
  } catch (error) {
    next(error);
  }
};

/** PUT /admin/services/:id { …, isDefault? } — isDefault moves the default to this service */
const updateService = async (req, res, next) => {
  if (!isUuid(req.params.id)) return fail(res, 404, 'Service not found');
  const input = serviceInput(req.body || {}, true);
  if (input.error) return fail(res, 422, input.error);
  const t = await sequelize.transaction();
  try {
    const service = await Service.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!service || !canAccessVendor(req, service.vendorId)) { await t.rollback(); return fail(res, 404, 'Service not found'); }
    if (input.data.code && input.data.code !== service.code && await Service.findOne({ where: { code: input.data.code, vendorId: service.vendorId }, transaction: t })) {
      await t.rollback(); return fail(res, 409, `Code ${input.data.code} is already used`);
    }
    if (service.isDefault && input.data.isActive === false) { await t.rollback(); return fail(res, 422, 'The default service can\'t be turned off. Make another service the default first.'); }
    const before = service.toJSON();
    if (req.body.isDefault === true && !service.isDefault) {
      await Service.update({ isDefault: false }, { where: { isDefault: true, vendorId: service.vendorId }, transaction: t });
      input.data.isDefault = true;
      input.data.isActive = true;
    }
    await service.update(input.data, { transaction: t });
    await audit(req, { action: 'service.update', entity: 'service', entityId: service.id, before, after: service }, t);
    await t.commit();
    return sendSuccess(res, 200, 'Service saved', service);
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/** DELETE /admin/services/:id — deletes an unused service; one in use is turned off instead */
const deleteService = async (req, res, next) => {
  if (!isUuid(req.params.id)) return fail(res, 404, 'Service not found');
  try {
    const service = await Service.findByPk(req.params.id);
    if (!service || !canAccessVendor(req, service.vendorId)) return fail(res, 404, 'Service not found');
    if (service.isDefault) return fail(res, 422, 'The default service can\'t be deleted');
    const used = (await BookingGarment.count({ where: { serviceId: service.id } })) + (await BookingItem.count({ where: { serviceId: service.id } }));
    if (used) {
      await service.update({ isActive: false });
      await audit(req, { action: 'service.deactivate', entity: 'service', entityId: service.id });
      return sendSuccess(res, 200, `${service.name} is used on orders, so it was turned off instead of deleted`, service);
    }
    await service.destroy();
    await audit(req, { action: 'service.delete', entity: 'service', entityId: service.id, before: service });
    return sendSuccess(res, 200, `${service.name} deleted`);
  } catch (error) {
    next(error);
  }
};

/** GET /admin/services/:id/prices — every catalogue item with its price for this service (null = catalogue price) */
const getServicePrices = async (req, res, next) => {
  if (!isUuid(req.params.id)) return fail(res, 404, 'Service not found');
  try {
    const service = await Service.findByPk(req.params.id);
    if (!service || !canAccessVendor(req, service.vendorId)) return fail(res, 404, 'Service not found');
    const [items, prices] = await Promise.all([
      Item.findAll({ where: { isActive: true, vendorId: service.vendorId }, include: [{ model: Category, as: 'category', attributes: ['name'] }], order: [['name', 'ASC']] }),
      ServiceItemPrice.findAll({ where: { serviceId: service.id } }),
    ]);
    const byItem = new Map(prices.map(p => [p.itemId, p]));
    return sendSuccess(res, 200, 'Service prices', {
      service,
      items: items.map(i => ({
        itemId: i.id, name: i.name, category: i.category?.name || null, basePrice: Number(i.price),
        price: byItem.has(i.id) ? Number(byItem.get(i.id).price) : null, isAvailable: byItem.has(i.id) ? byItem.get(i.id).isAvailable : true,
      })),
    });
  } catch (error) {
    next(error);
  }
};

/** PUT /admin/services/:id/prices { prices: [{ itemId, price (null = catalogue price), isAvailable }] } */
const updateServicePrices = async (req, res, next) => {
  if (!isUuid(req.params.id)) return fail(res, 404, 'Service not found');
  const rows = Array.isArray(req.body?.prices) ? req.body.prices : null;
  if (!rows) return fail(res, 422, 'Send prices');
  for (const r of rows) {
    if (!isUuid(r.itemId)) return fail(res, 422, 'Invalid item');
    if (r.price !== null && r.price !== undefined && r.price !== '' && !isAmount(r.price, 100000)) return fail(res, 422, 'Prices must be from 0 to 100000');
  }
  const t = await sequelize.transaction();
  try {
    const service = await Service.findByPk(req.params.id, { transaction: t });
    if (!service || !canAccessVendor(req, service.vendorId)) { await t.rollback(); return fail(res, 404, 'Service not found'); }
    let saved = 0;
    for (const r of rows) {
      const hasPrice = r.price !== null && r.price !== undefined && r.price !== '';
      const available = r.isAvailable !== false;
      if (!hasPrice && available) {
        saved += await ServiceItemPrice.destroy({ where: { serviceId: service.id, itemId: r.itemId }, transaction: t });
        continue;
      }
      const item = await Item.findByPk(r.itemId, { attributes: ['id', 'price'], transaction: t });
      if (!item) continue;
      const [row] = await ServiceItemPrice.findOrCreate({ where: { serviceId: service.id, itemId: r.itemId }, defaults: { price: hasPrice ? fromPaise(toPaise(r.price)) : item.price }, transaction: t });
      await row.update({ price: hasPrice ? fromPaise(toPaise(r.price)) : row.price, isAvailable: available }, { transaction: t });
      saved += 1;
    }
    await audit(req, { action: 'service.prices', entity: 'service', entityId: service.id, after: { rows: rows.length } }, t);
    await t.commit();
    return sendSuccess(res, 200, `${service.name} prices saved`, { saved });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// ===== Invoice & printing settings =====

/** Store a manager / admin is editing: a manager only their own; an admin any (null = global) */
const settingsTarget = (req, raw) => {
  if (req.user.role === 'manager') return { locationId: req.user.locationId };
  if (raw === undefined || raw === null || raw === '' || raw === 'global') return { locationId: null };
  return isUuid(raw) ? { locationId: raw } : { error: 'Invalid store' };
};

/** GET /admin/invoice-settings?locationId= — defaults, the global settings, the store override and the result */
const getInvoiceSettings = async (req, res, next) => {
  const target = settingsTarget(req, req.query.locationId);
  if (target.error) return fail(res, 422, target.error);
  // A merchant edits only its own stores' invoice settings; the global default stays platform-owned.
  if (req.user.role === 'vendor' && (!target.locationId || !canAccessLocation(req, target.locationId))) {
    return fail(res, 403, 'Choose one of your own stores');
  }
  try {
    const { global, local } = await settingsService.getRows(target.locationId);
    return sendSuccess(res, 200, 'Invoice settings', {
      locationId: target.locationId,
      defaults: settingsService.DEFAULTS,
      global: global?.settings || {},
      override: target.locationId ? (local?.settings || {}) : null,
      effective: await settingsService.getEffectiveSettings(target.locationId),
      canEditGlobal: req.user.role === 'admin',
      managerKeys: req.user.role === 'manager',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /admin/invoice-settings { locationId?, settings, reset? }
 * Admins save the global settings or a store's override; managers only their own store's allowed fields.
 * reset: true removes the store override (or restores the global settings to the defaults).
 */
const saveInvoiceSettings = async (req, res, next) => {
  const target = settingsTarget(req, req.body?.locationId);
  if (target.error) return fail(res, 422, target.error);
  // A merchant may only save its own stores' overrides, never the platform global row.
  if (req.user.role === 'vendor' && (!target.locationId || !canAccessLocation(req, target.locationId))) {
    return fail(res, 403, 'Choose one of your own stores');
  }
  try {
    if (target.locationId && !(await Location.findByPk(target.locationId))) return fail(res, 404, 'Store not found');
    const row = await InvoiceSettings.findOne({ where: { locationId: target.locationId } });
    const before = row?.settings || {};
    if (req.body?.reset === true) {
      if (row) await row.destroy();
      await audit(req, { action: 'invoice_settings.reset', entity: 'invoice_settings', entityId: target.locationId || 'global', before });
      return sendSuccess(res, 200, target.locationId ? 'Store override removed' : 'Settings restored to defaults', { effective: await settingsService.getEffectiveSettings(target.locationId) });
    }
    let clean = settingsService.sanitize(req.body?.settings || {});
    if (req.user.role === 'manager') clean = settingsService.managerSubset(clean);
    const merged = target.locationId ? clean : settingsService.deepMerge(before, clean);
    const saved = await settingsService.saveSettings(target.locationId, merged, req.user.id);
    await audit(req, { action: 'invoice_settings.update', entity: 'invoice_settings', entityId: target.locationId || 'global', before, after: saved.settings });
    return sendSuccess(res, 200, 'Invoice settings saved', { effective: await settingsService.getEffectiveSettings(target.locationId), saved: saved.settings });
  } catch (error) {
    next(error);
  }
};

/** Sample order for the live preview and test prints */
const sampleInvoice = (settings, locationName = 'Main Store', code = 'MAIN') => ({
  invoiceNumber: 'INV-00042', revision: 1, status: 'issued', issuedAt: new Date(), taxMode: 'exclusive',
  subtotal: 190, discount: 10, deliveryFee: 0, taxableAmount: 180, gstRate: 18, cgst: 16.2, sgst: 16.2, igst: 0, taxTotal: 32.4, roundOff: 0.4, total: 213,
  totalGarments: 3,
  lines: [
    { sn: 1, name: 'Shirt', service: 'Dry Cleaning', description: 'White · Raymond', quantity: 1, unitPrice: 50, discount: 0, lineTotal: 50, tags: ['NCL-MAIN-0042-001'] },
    { sn: 2, name: 'Shirt', service: 'Dry Cleaning', description: 'Blue', quantity: 1, unitPrice: 60, discount: 0, lineTotal: 60, tags: ['NCL-MAIN-0042-002'] },
    { sn: 3, name: 'Shirt', service: 'Dry Cleaning', description: 'Silk', quantity: 1, unitPrice: 80, discount: 0, lineTotal: 80, tags: ['NCL-MAIN-0042-003'] },
  ],
  seller: {
    companyName: settings.companyName, legalName: settings.legalName, branchName: locationName, branchCode: code,
    address: settings.address || '12 Sample Road, Bengaluru, Karnataka 560001', phone: settings.phone || '+91 90000 00000', email: settings.email, website: settings.website,
    gstin: settings.gstin || '29ABCDE1234F1Z5', hsnCode: '9971', logoUrl: settings.logoUrl, signatureUrl: settings.signatureUrl, sealUrl: settings.sealUrl,
  },
  customer: { name: 'Sample Customer', phone: '98XXXXXX21', address: 'Flat 4B, Green Residency, Bengaluru 560034', state: 'Karnataka' },
  meta: {
    ...Object.fromEntries(['template', 'paperSize', 'copies', 'fontSize', 'marginMm', 'dateFormat', 'header', 'footer', 'terms', 'instructions', 'thankYou', 'show'].map(k => [k, settings[k]])),
    title: settings.invoiceTitle, orderNumber: '0042', orderSource: 'Store counter', paymentMethod: 'UPI', pickupDate: null,
    deliveryDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), placeOfSupply: 'Karnataka',
  },
  payment: { total: 213, amountPaid: 100, balanceDue: 113, creditDue: 0, paymentState: 'partially_paid' },
  payments: [{ kind: 'payment', amount: 100, method: 'upi', reference: 'UPI-SAMPLE', at: new Date() }],
});

/** POST /admin/invoice-settings/preview { locationId?, settings?, size?, kind?: 'invoice' | 'tags' } — HTML of a sample */
const previewSettings = async (req, res, next) => {
  const target = settingsTarget(req, req.body?.locationId);
  if (target.error) return fail(res, 422, target.error);
  try {
    const location = target.locationId ? await Location.findByPk(target.locationId, { attributes: ['name', 'code'] }) : null;
    const effective = settingsService.deepMerge(await settingsService.getEffectiveSettings(target.locationId), settingsService.sanitize(req.body?.settings || {}));
    let html;
    if (req.body?.kind === 'tags') {
      const tags = [1, 2, 3].map(i => ({
        brand: effective.companyName.toUpperCase(), name: 'Shirt', index: i, count: 3, seq: `${i}/3`, service: 'Dry Cleaning',
        tagNumber: `${effective.tag.brand}-${location?.code || 'MAIN'}-0042-00${i}`, orderNumber: '0042', branch: location?.code || 'MAIN',
        orderDate: print.fmtDate(new Date(), 'DD/MM/YYYY'), deliveryDate: effective.tag.showDeliveryDate ? print.fmtDate(new Date(Date.now() + 2 * 86400000), 'DD/MM/YYYY') : '',
        customerRef: effective.tag.showCustomerRef ? 'Ref ••4321' : '', remarks: effective.tag.showRemarks && i === 2 ? 'Collar stain' : '',
      }));
      html = print.renderTagsHtml(tags, effective.tag, { size: req.body?.size, title: 'Test tags' });
    } else {
      html = print.renderInvoiceHtml(sampleInvoice(effective, location?.name, location?.code), { size: req.body?.size });
    }
    return sendSuccess(res, 200, 'Preview', { html });
  } catch (error) {
    next(error);
  }
};

/** POST /admin/invoice-settings/upload { kind: logo | signature | seal, image: data URL } (admins) */
const uploadBrandImage = async (req, res, next) => {
  const kind = req.body?.kind;
  if (!['logo', 'signature', 'seal'].includes(kind)) return fail(res, 422, 'kind must be logo, signature or seal');
  try {
    const url = await saveDataUrlImage(req.body?.image, 'branding', kind);
    await audit(req, { action: 'invoice_settings.upload', entity: 'invoice_settings', entityId: kind, after: { url } });
    return sendSuccess(res, 201, 'Image uploaded', { url: `${baseUrl(req)}${url}`, path: url });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

// ===== Integrations (Razorpay, Twilio) — admins only =====

const auditView = (view) => ({
  enabled: view.enabled,
  environment: view.environment,
  environments: Object.fromEntries(Object.entries(view.environments).map(([e, v]) => [e, { config: v.config, secretsSet: Object.fromEntries(Object.entries(v.secrets).map(([k, s]) => [k, s.set])) }])),
});

/** GET /admin/integrations */
const getIntegrations = async (req, res, next) => {
  try {
    const [rzp, tw, yb] = await Promise.all([integrations.getRow('razorpay'), integrations.getRow('twilio'), integrations.getRow('yourbulksms')]);
    return sendSuccess(res, 200, 'Integrations', {
      razorpay: { ...integrations.publicView('razorpay', rzp), webhookUrl: `${baseUrl(req)}/api/v1/payments/razorpay/webhook`, activeSource: integrations.razorpaySource() },
      twilio: integrations.publicView('twilio', tw),
      yourbulksms: integrations.publicView('yourbulksms', yb),
      encryptionKeySet: !!process.env.SETTINGS_ENCRYPTION_KEY,
    });
  } catch (error) {
    next(error);
  }
};

/** PUT /admin/integrations/:provider */
const saveIntegration = async (req, res, next) => {
  const { provider } = req.params;
  if (!integrations.PROVIDERS[provider]) return fail(res, 404, 'Unknown integration');
  try {
    const before = integrations.publicView(provider, await integrations.getRow(provider));
    const { row, liveHeldBack } = await integrations.saveIntegration(provider, req.body || {}, req.user.id);
    // Changing an environment's settings means it must be tested again
    const touched = Object.keys(req.body?.environments || {});
    if (touched.length && row.config?._verified) {
      row.config = { ...row.config, _verified: Object.fromEntries(Object.entries(row.config._verified).filter(([e]) => !touched.includes(e))) };
      row.changed('config', true);
      await row.save();
    }
    const after = integrations.publicView(provider, row);
    await audit(req, { action: `integration.${provider}.update`, entity: 'integration', entityId: provider, before: auditView(before), after: auditView(after) });
    return sendSuccess(res, 200, liveHeldBack ? 'Saved. Live mode stays off until "Test connection" passes for live.' : 'Saved', after);
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

const razorpayTest = async (creds) => {
  if (!creds.keyId || !creds.keySecret) return { ok: false, error: 'Enter the Key ID and Key Secret' };
  try {
    const r = await fetch('https://api.razorpay.com/v1/orders?count=1', { headers: { Authorization: `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}` } });
    if (r.ok) return { ok: true };
    return { ok: false, error: r.status === 401 ? 'Razorpay rejected the Key ID or Key Secret' : `Razorpay error ${r.status}` };
  } catch (error) {
    return { ok: false, error: 'Could not reach Razorpay' };
  }
};

/**
 * POST /admin/integrations/:provider/test { environment?, enable?, action?, code? }
 * Razorpay: checks the keys with the API (and that a webhook secret is set). Twilio: action 'connection'
 * checks the account and Verify service; 'send' sends a code to the test number; 'check' verifies it.
 * enable: true switches live mode on when its test passes and test mode was verified before.
 */
const testIntegration = async (req, res, next) => {
  const { provider } = req.params;
  if (!integrations.PROVIDERS[provider]) return fail(res, 404, 'Unknown integration');
  try {
    const row = await integrations.getRow(provider);
    if (!row) return fail(res, 422, 'Save the settings first');
    const environment = ['test', 'live'].includes(req.body?.environment) ? req.body.environment : row.environment;
    let ok = false;
    let error = null;
    let message = '';
    if (provider === 'razorpay') {
      const creds = integrations.razorpayCredentials(row, environment);
      ({ ok, error } = await razorpayTest(creds));
      if (ok && !creds.webhookSecret) { ok = false; error = 'Keys work, but add the webhook secret (Razorpay Dashboard → Webhooks) before going live'; }
      message = ok ? `Razorpay ${environment} keys verified` : error;
    } else if (provider === 'yourbulksms') {
      const creds = integrations.yourbulksmsCredentials(row, environment);
      const action = req.body?.action || 'connection';
      const key = `${environment}:${creds.testPhone}`;
      if (action === 'connection') {
        try {
          yourbulksms.validateConfig(creds);
          return sendSuccess(res, 200, 'Settings look complete. Send a test OTP to confirm the DLT template delivers.');
        } catch (e) {
          return fail(res, e.statusCode || 422, e.message);
        }
      }
      if (!creds.testPhone) return fail(res, 422, 'Enter a test mobile number first');
      if (action === 'send') {
        const otp = sms.generateOtp();
        try {
          await yourbulksms.sendOtpSms(creds, creds.testPhone, otp);
        } catch (e) {
          await integrations.markTested(row, false, e.message);
          return fail(res, e.statusCode || 502, e.message);
        }
        ybTestOtps.set(key, { hash: sms.hashOtp(creds.testPhone, otp), at: Date.now() });
        return sendSuccess(res, 200, `Test OTP sent to ••••${String(creds.testPhone).slice(-4)}. Enter it to finish the check.`);
      }
      // action 'check': verify the code the admin received against the hash stored on send
      if (!/^\d{4,10}$/.test(String(req.body?.code || ''))) return fail(res, 422, 'Enter the code you received');
      const sent = ybTestOtps.get(key);
      if (!sent || Date.now() - sent.at > YB_TEST_TTL_MS) { ybTestOtps.delete(key); return fail(res, 410, 'The test code has expired. Send a new test OTP.'); }
      ok = sms.otpMatches(creds.testPhone, String(req.body.code), sent.hash);
      if (ok) ybTestOtps.delete(key);
      error = ok ? null : 'The code was not accepted';
      message = ok ? `YourBulkSMS ${environment} verified end to end` : error;
    } else {
      const creds = integrations.twilioCredentials(row, environment);
      const action = req.body?.action || 'connection';
      if (action === 'connection') {
        try {
          const info = await twilio.fetchService(creds);
          return sendSuccess(res, 200, `Connected to Verify service "${info.friendlyName}" (code length ${info.codeLength}${Number(info.codeLength) !== 4 ? '; set it to 4 to match the apps' : ''}). Send a test OTP to finish the check.`, { codeLength: info.codeLength });
        } catch (e) {
          return fail(res, e.statusCode || 502, e.message);
        }
      }
      if (!creds.testPhone) return fail(res, 422, 'Enter a test mobile number first');
      if (action === 'send') {
        try {
          await twilio.startVerification(creds, creds.testPhone);
          return sendSuccess(res, 200, `Test OTP sent to ••••${String(creds.testPhone).slice(-4)}. Enter it to finish the check.`);
        } catch (e) {
          await integrations.markTested(row, false, e.message);
          return fail(res, e.statusCode || 502, e.message);
        }
      }
      if (!/^\d{4,10}$/.test(String(req.body?.code || ''))) return fail(res, 422, 'Enter the code you received');
      try {
        ok = await twilio.checkVerification(creds, creds.testPhone, req.body.code);
        error = ok ? null : 'The code was not accepted';
      } catch (e) {
        ok = false;
        error = e.message;
      }
      message = ok ? `Twilio ${environment} verified end to end` : error;
    }

    const verified = { ...(row.config?._verified || {}) };
    if (ok) verified[environment] = new Date().toISOString();
    row.config = { ...(row.config || {}), _verified: verified };
    row.changed('config', true);
    let enableLive = false;
    if (ok && req.body?.enable === true && environment === 'live') {
      if (!verified.test) return fail(res, 422, 'Verify test mode first, then switch on live mode');
      enableLive = true;
    }
    if (environment === row.environment || enableLive) {
      if (enableLive) row.environment = 'live';
      await integrations.markTested(row, ok, error, { enableLive });
    } else {
      await row.save();
    }
    await audit(req, { action: `integration.${provider}.test`, entity: 'integration', entityId: provider, after: { environment, ok, enabledLive: enableLive } });
    return ok ? sendSuccess(res, 200, enableLive ? `${message}. Live mode is on.` : message, integrations.publicView(provider, row)) : fail(res, 422, message);
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

module.exports = {
  listServices, createService, updateService, deleteService, getServicePrices, updateServicePrices,
  getInvoiceSettings, saveInvoiceSettings, previewSettings, uploadBrandImage,
  getIntegrations, saveIntegration, testIntegration, sampleInvoice,
};
