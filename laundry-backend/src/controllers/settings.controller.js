const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const { Item, Category } = require('../models/category.model');
const { BookingItem } = require('../models/booking.model');
const { Service, ServiceItemPrice, BookingGarment, InvoiceSettings } = require('../models/billing.model');
const { Location } = require('../models/location.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { isBranchRole } = require('../utils/roles');
const { audit } = require('../services/audit.service');
const { saveDataUrlImage } = require('../services/upload.service');
const settingsService = require('../services/invoice-settings.service');
const storeSms = require('../services/store-sms.service');
const storePay = require('../services/store-pay.service');
const integrations = require('../services/integration.service');
const twilio = require('../services/twilio.service');
const bulkSms = require('../services/yourbulksms.service');
const smsService = require('../services/sms.service');
const print = require('../services/print.service');
const { baseUrl } = require('../utils/base-url');
const webhookAddress = require('../services/webhook-address.service');
const checkout = require('../services/gateway-checkout.service');
const storeAccount = require('../services/store-account.service');
const { isAmount, toPaise, fromPaise } = require('../utils/money');
const { TAX, IN_INDIA } = require('../config/store-country');
const { taxIdProblem } = require('../utils/tax');
const { isMobile, normalisePhone, toE164, MOBILE_NEEDED } = require('../utils/phone');
const infobip = require('../services/infobip.service');

const clean = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const fail = (res, code, message) => sendError(res, code, message);

// ===== Service master =====

/** GET /admin/services — all services (inactive ones too) */
const listServices = async (req, res, next) => {
  try {
    const services = await Service.findAll({ order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
    const counts = await ServiceItemPrice.findAll({ attributes: ['serviceId', [sequelize.fn('COUNT', sequelize.col('price')), 'count']], group: ['serviceId'], raw: true });
    const byId = new Map(counts.map(c => [c.serviceId, Number(c.count)]));
    const [items, settled] = await Promise.all([
      Item.findAll({ where: { isActive: true, servicePricesOnly: true }, attributes: ['id'], raw: true }),
      ServiceItemPrice.findAll({ where: { [Op.or]: [{ price: { [Op.ne]: null } }, { isAvailable: false }] }, attributes: ['serviceId', 'itemId'], raw: true }),
    ]);
    const has = new Set(settled.map(p => `${p.serviceId}|${p.itemId}`));
    return sendSuccess(res, 200, 'Services fetched', services.map((s) => {
      const notSet = s.isActive ? items.filter(i => !has.has(`${s.id}|${i.id}`)).length : 0;
      return { ...s.toJSON(), pricedItems: byId.get(s.id) || 0, notSet };
    }));
  } catch (error) {
    next(error);
  }
};

/** GET /admin/catalogue-names — [[name, Arabic name]] of the items and services that have one, for the panel in Arabic */
const catalogueNames = async (req, res, next) => {
  try {
    const query = { where: { nameAr: { [Op.ne]: null } }, attributes: ['name', 'nameAr'], order: [['isActive', 'ASC']], raw: true };
    const rows = [...await Item.findAll(query), ...await Service.findAll(query)];
    return sendSuccess(res, 200, 'Names', [...new Map(rows.map(r => [r.name, r.nameAr]))]);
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
  if (body.nameAr !== undefined) out.nameAr = clean(body.nameAr, 80) || null;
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
    if (await Service.findOne({ where: { code: input.data.code } })) return fail(res, 409, `Code ${input.data.code} is already used`);
    const service = await Service.create(input.data);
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
    if (!service) { await t.rollback(); return fail(res, 404, 'Service not found'); }
    if (input.data.code && input.data.code !== service.code && await Service.findOne({ where: { code: input.data.code }, transaction: t })) {
      await t.rollback(); return fail(res, 409, `Code ${input.data.code} is already used`);
    }
    if (service.isDefault && input.data.isActive === false) { await t.rollback(); return fail(res, 422, 'The default service can\'t be turned off. Make another service the default first.'); }
    const before = service.toJSON();
    if (req.body.isDefault === true && !service.isDefault) {
      await Service.update({ isDefault: false }, { where: { isDefault: true }, transaction: t });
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
    if (!service) return fail(res, 404, 'Service not found');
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

/** GET /admin/services/:id/prices — every catalogue item with its price for this service (null = catalogue price, or not set yet when the item is priced by the service alone) */
const getServicePrices = async (req, res, next) => {
  if (!isUuid(req.params.id)) return fail(res, 404, 'Service not found');
  try {
    const service = await Service.findByPk(req.params.id);
    if (!service) return fail(res, 404, 'Service not found');
    const [items, prices] = await Promise.all([
      Item.findAll({ where: { isActive: true }, include: [{ model: Category, as: 'category', attributes: ['name'] }], order: [['servicePricesOnly', 'DESC'], ['sortOrder', 'ASC'], ['name', 'ASC']] }),
      ServiceItemPrice.findAll({ where: { serviceId: service.id } }),
    ]);
    const byItem = new Map(prices.map(p => [p.itemId, p]));
    return sendSuccess(res, 200, 'Service prices', {
      service,
      items: items.map(i => ({
        itemId: i.id, name: i.name, nameAr: i.nameAr, imageUrl: i.imageUrl, category: i.category?.name || null, basePrice: Number(i.price),
        servicePricesOnly: i.servicePricesOnly, perKg: i.perKg,
        price: (byItem.get(i.id)?.price ?? null) === null ? null : Number(byItem.get(i.id).price), isAvailable: byItem.has(i.id) ? byItem.get(i.id).isAvailable : true,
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
    if (!service) { await t.rollback(); return fail(res, 404, 'Service not found'); }
    let saved = 0;
    for (const r of rows) {
      const hasPrice = r.price !== null && r.price !== undefined && r.price !== '';
      const available = r.isAvailable !== false;
      const item = await Item.findByPk(r.itemId, { attributes: ['id', 'price', 'servicePricesOnly'], transaction: t });
      if (!item) continue;
      if (!hasPrice && available && !item.servicePricesOnly) {
        saved += await ServiceItemPrice.destroy({ where: { serviceId: service.id, itemId: r.itemId }, transaction: t });
        continue;
      }
      const [row] = await ServiceItemPrice.findOrCreate({ where: { serviceId: service.id, itemId: r.itemId }, defaults: { price: hasPrice ? fromPaise(toPaise(r.price)) : item.servicePricesOnly ? null : item.price }, transaction: t });
      await row.update({
        // Emptied, for an item without a price of its own: not set again, so it can't be billed
        price: hasPrice ? fromPaise(toPaise(r.price)) : item.servicePricesOnly ? null : row.price, isAvailable: available,
      }, { transaction: t });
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

/**
 * Store a user is reading / editing: a branch user (manager, counter or workshop staff) only their own; the owner any
 * (null = global). A branch user never reaches the global settings (authenticate refuses one without a store).
 */
const settingsTarget = (req, raw) => {
  if (isBranchRole(req.user.role)) return req.user.locationId ? { locationId: req.user.locationId } : { error: 'Your account is not linked to a store' };
  if (raw === undefined || raw === null || raw === '' || raw === 'global') return { locationId: null };
  return isUuid(raw) ? { locationId: raw } : { error: 'Invalid store' };
};

/** GET /admin/invoice-settings?locationId= — defaults, the global settings, the store override and the result */
const getInvoiceSettings = async (req, res, next) => {
  const target = settingsTarget(req, req.query.locationId);
  if (target.error) return fail(res, 422, target.error);
  try {
    const { global, local } = await settingsService.getRows(target.locationId);
    return sendSuccess(res, 200, 'Invoice settings', {
      locationId: target.locationId,
      defaults: settingsService.DEFAULTS,
      global: global?.settings || {},
      override: target.locationId ? (local?.settings || {}) : null,
      effective: await settingsService.getEffectiveSettings(target.locationId),
      canEditGlobal: req.user.role === 'admin',
      managerKeys: isBranchRole(req.user.role), // a branch user may only set the manager keys of their store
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
    if (taxIdProblem(clean.gstin)) return fail(res, 422, taxIdProblem(clean.gstin));
    // Every branch user is limited to the manager keys (the route lets only the owner and the manager save)
    if (isBranchRole(req.user.role)) clean = settingsService.managerSubset(clean);
    const merged = target.locationId ? clean : settingsService.deepMerge(before, clean);
    const saved = await settingsService.saveSettings(target.locationId, merged, req.user.id);
    await audit(req, { action: 'invoice_settings.update', entity: 'invoice_settings', entityId: target.locationId || 'global', before, after: saved.settings });
    return sendSuccess(res, 200, 'Invoice settings saved', { effective: await settingsService.getEffectiveSettings(target.locationId), saved: saved.settings });
  } catch (error) {
    next(error);
  }
};

// What the sample shows in India, and what is different where the tax isn't split in two (the UAE)
const SAMPLE = TAX.split ? {
  gstRate: 18, cgst: 16.2, sgst: 16.2, taxTotal: 32.4, roundOff: 0.4, total: 213, due: 113,
  address: '12 Sample Road, Bengaluru, Karnataka 560001', phone: '+91 90000 00000', gstin: '29ABCDE1234F1Z5', hsnCode: '9971',
  customer: { phone: '98XXXXXX21', address: 'Flat 4B, Green Residency, Bengaluru 560034', state: 'Karnataka' }, method: 'upi', reference: 'UPI-SAMPLE',
} : {
  gstRate: 5, cgst: 4.5, sgst: 4.5, taxTotal: 9, roundOff: 0, total: 189, due: 89,
  address: 'Shop 12, Al Barsha, Dubai', phone: '+971 4 000 0000', gstin: '100000000000003', hsnCode: '',
  customer: { phone: '+971 50 000 0000', address: 'Flat 4B, Marina Residence, Dubai Marina, Dubai', state: 'Dubai' }, method: 'card', reference: '',
};

/** Sample order for the live preview and test prints */
const sampleInvoice = (settings, locationName = 'Main Store', code = 'MAIN') => ({
  invoiceNumber: 'INV-00042', revision: 1, status: 'issued', issuedAt: new Date(), taxMode: 'exclusive',
  subtotal: 190, discount: 10, deliveryFee: 0, taxableAmount: 180, gstRate: SAMPLE.gstRate, cgst: SAMPLE.cgst, sgst: SAMPLE.sgst, igst: 0, taxTotal: SAMPLE.taxTotal, roundOff: SAMPLE.roundOff, total: SAMPLE.total,
  totalGarments: 11,
  lines: [
    { sn: 1, name: 'Shirt', service: 'Dry Cleaning', description: 'White · Raymond', quantity: 1, unitPrice: 50, discount: 0, lineTotal: 50, tags: ['NCL-MAIN-0042-001'] },
    { sn: 2, name: 'Shirt', service: 'Dry Cleaning', description: 'Blue', quantity: 1, unitPrice: 60, discount: 0, lineTotal: 60, tags: ['NCL-MAIN-0042-002'] },
    { sn: 3, name: 'Clothes', service: 'Wash & Fold', quantity: 1, kg: 2.5, kgRate: 32, pieces: 9, unitPrice: 80, discount: 0, lineTotal: 80, tags: ['NCL-MAIN-0042-003'] },
  ],
  seller: {
    companyName: settings.companyName, legalName: settings.legalName, branchName: locationName, branchCode: code,
    address: settings.address || SAMPLE.address, phone: settings.phone || SAMPLE.phone, email: settings.email, website: settings.website,
    gstin: settings.gstin || SAMPLE.gstin, hsnCode: SAMPLE.hsnCode, logoUrl: settings.logoUrl, signatureUrl: settings.signatureUrl, sealUrl: settings.sealUrl,
  },
  customer: { name: 'Sample Customer', ...SAMPLE.customer },
  meta: {
    ...Object.fromEntries(['template', 'paperSize', 'copies', 'fontSize', 'marginMm', 'dateFormat', 'header', 'footer', 'terms', 'instructions', 'thankYou', 'show'].map(k => [k, settings[k]])),
    title: settings.invoiceTitle, orderNumber: '0042', orderSource: 'Store counter', paymentMethod: SAMPLE.method === 'upi' ? 'UPI' : 'Card', pickupDate: null,
    deliveryDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), placeOfSupply: SAMPLE.customer.state,
  },
  payment: { total: SAMPLE.total, amountPaid: 100, balanceDue: SAMPLE.due, creditDue: 0, paymentState: 'partially_paid' },
  payments: [{ kind: 'payment', amount: 100, method: SAMPLE.method, reference: SAMPLE.reference, at: new Date() }],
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
      html = print.renderInvoiceHtml(sampleInvoice(effective, location?.name, location?.code), { size: req.body?.size, lang: effective.language, pay: effective.show.paymentQr ? { qrUrl: effective.paymentQrUrl, id: effective.paymentId } : null });
    }
    return sendSuccess(res, 200, 'Preview', { html });
  } catch (error) {
    next(error);
  }
};

/** POST /admin/invoice-settings/upload { kind: logo | signature | seal | paymentQr, image: data URL } (admins) */
const uploadBrandImage = async (req, res, next) => {
  const kind = req.body?.kind;
  if (!['logo', 'signature', 'seal', 'paymentQr'].includes(kind)) return fail(res, 422, 'kind must be logo, signature, seal or paymentQr');
  try {
    const url = await saveDataUrlImage(req.body?.image, 'branding', kind);
    await audit(req, { action: 'invoice_settings.upload', entity: 'invoice_settings', entityId: kind, after: { url } });
    return sendSuccess(res, 201, 'Image uploaded', { url: `${baseUrl(req)}${url}`, path: url });
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

// ===== Integrations (Razorpay, Twilio, YourBulkSMS) — admins only =====

const auditView = (view) => ({
  enabled: view.enabled,
  environment: view.environment,
  environments: Object.fromEntries(Object.entries(view.environments).map(([e, v]) => [e, { config: v.config, secretsSet: Object.fromEntries(Object.entries(v.secrets).map(([k, s]) => [k, s.set])) }])),
});

const isRazorpay = (provider) => ['razorpay', 'platform_razorpay'].includes(provider);
const isGateway = (provider) => isRazorpay(provider) || !!checkout.GATEWAYS[provider];
const SENT_BY_US = 'SMS is sent by NClean for all stores. It is set up in NClean’s own Super Admin, not here.';
const sentByUs = (provider) => storeSms.central() && Object.hasOwn(integrations.SMS_LABELS, provider);
const PAID_TO_US = 'Subscription payments go to NClean’s own Razorpay account. Its keys are set up in NClean’s own Super Admin, not here.';
const paidToUs = (provider) => provider === 'platform_razorpay' && storePay.central();
const labelOf = (provider) => checkout.GATEWAYS[provider]?.label || 'Razorpay';

const razorpayView = (req, row) => ({
  ...integrations.publicView('razorpay', row),
  webhookUrl: `${baseUrl(req)}/api/v1/payments/razorpay/webhook`,
  activeSource: integrations.razorpaySource(),
});

/** The gateways a business in this country can connect, each with its settings */
const gatewayViews = async (req) => {
  const [offered, active] = await Promise.all([checkout.gatewaysFor(), checkout.activeGateway()]);
  return Promise.all(offered.map(async (provider) => {
    const row = await integrations.getRow(provider);
    return { label: labelOf(provider), ...(provider === 'razorpay' ? razorpayView(req, row) : integrations.publicView(provider, row)), inUse: active?.provider === provider };
  }));
};

/** Which gateway the owner's request is about: only those of their country, never our own account or SMS */
const ownGateway = async (req, res, next) => {
  try {
    req.params.provider = req.params.provider || 'razorpay';
    if (!(await checkout.gatewaysFor()).includes(req.params.provider)) return fail(res, 404, 'This payment gateway is not available in your country');
    return next();
  } catch (error) { return next(error); }
};

/** GET /admin/payment-gateway — the owner's own gateway accounts, and nothing about the SMS providers */
const getPaymentGateway = async (req, res, next) => {
  try {
    return sendSuccess(res, 200, 'Payment gateway', {
      // razorpay: for owner apps made before the other gateways
      razorpay: razorpayView(req, await integrations.getRow('razorpay')),
      gateways: await gatewayViews(req),
      country: storeAccount.countryView(await storeAccount.readAccount()),
      encryptionKeySet: !!process.env.SETTINGS_ENCRYPTION_KEY,
    });
  } catch (error) {
    next(error);
  }
};

/** GET /superadmin/integrations */
const getIntegrations = async (req, res, next) => {
  try {
    const [rzp, platform, tw, bulk, info] = await Promise.all(['razorpay', 'platform_razorpay', 'twilio', 'bulksms', 'infobip'].map(integrations.getRow));
    // The server .env YourBulkSMS settings (the fallback), so the admin can see and copy them; the key only masked
    const envBulk = integrations.envBulkSms();
    const envSettings = envBulk ? {
      senderId: envBulk.senderId, dltTemplateId: envBulk.dltTemplateId, messageTemplate: envBulk.messageTemplate, route: envBulk.route,
      authKeyMasked: integrations.mask(envBulk.authKey),
    } : null;
    return sendSuccess(res, 200, 'Integrations', {
      razorpay: razorpayView(req, rzp),
      gateways: await gatewayViews(req),
      ...(!storePay.central() && { platform_razorpay: { ...integrations.publicView('platform_razorpay', platform), ...webhookAddress.view(req, platform) } }),
      // A store's SMS is sent by our own server: there is nothing about it here
      ...(storeSms.central() ? { centralSms: true, smsProviders: [] } : {
        twilio: integrations.publicView('twilio', tw),
        bulksms: { ...integrations.publicView('bulksms', bulk), activeSource: integrations.bulkSmsSource(), twilioEnabled: !!tw?.enabled, envSettings },
        ...(integrations.notForCountry('infobip') ? {} : { infobip: { ...integrations.publicView('infobip', info), twilioEnabled: !!tw?.enabled } }),
        smsProviders: ['twilio', 'bulksms', 'infobip'].filter((p) => !integrations.notForCountry(p)), // what delivers in the store's country
      }),
      encryptionKeySet: !!process.env.SETTINGS_ENCRYPTION_KEY,
    });
  } catch (error) {
    next(error);
  }
};

/** Can't switch on a gateway whose keys aren't all there: customers would meet the error */
const refuseIncomplete = async (provider, body) => {
  const row = await integrations.getRow(provider);
  const environment = ['test', 'live'].includes(body.environment) ? body.environment : row?.environment || 'test';
  if (!(typeof body.enabled === 'boolean' ? body.enabled : row?.enabled)) return;
  const input = body.environments?.[environment] || {};
  const secrets = Object.fromEntries(Object.entries(input.secrets || {}).filter(([, v]) => v === null || (typeof v === 'string' && v.trim())));
  const missing = checkout.missingFrom(provider, { ...checkout.settingsOf(row, environment), ...(input.config || {}), ...secrets });
  if (missing.length) throw Object.assign(new Error(`Fill in all the ${environment} keys of ${labelOf(provider)} first`), { statusCode: 422 });
};

/** PUT /superadmin/integrations/:provider */
const saveIntegration = async (req, res, next) => {
  const { provider } = req.params;
  if (!integrations.PROVIDERS[provider]) return fail(res, 404, 'Unknown integration');
  if (sentByUs(provider)) return fail(res, 422, SENT_BY_US);
  if (paidToUs(provider)) return fail(res, 422, PAID_TO_US);
  if (integrations.notForCountry(provider)) return fail(res, 422, `${integrations.SMS_LABELS[provider]} doesn't deliver SMS in this store's country`);
  try {
    const before = integrations.publicView(provider, await integrations.getRow(provider));
    if (checkout.GATEWAYS[provider]) await refuseIncomplete(provider, req.body || {});
    const { row, liveHeldBack, changedEnvs } = await integrations.saveIntegration(provider, req.body || {}, req.user.id);
    // Changing an environment's settings means it must be tested again (and a test OTP sent with the old
    // settings no longer counts); environments saved unchanged keep their check
    const touched = changedEnvs;
    if (touched.length && (row.config?._verified || row.config?._test)) {
      const keep = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([e]) => !touched.includes(e)));
      row.config = { ...row.config, _verified: keep(row.config._verified), _test: keep(row.config._test) };
      row.changed('config', true);
      await row.save();
    }
    if (row.enabled && checkout.CUSTOMER_GATEWAYS.includes(provider)) await checkout.keepOnly(provider);
    const after = integrations.publicView(provider, row);
    await audit(req, { action: `integration.${provider}.update`, entity: 'integration', entityId: provider, before: auditView(before), after: auditView(after) });
    const liveTest = isGateway(provider) ? '"Test connection" passes' : 'a live test OTP is verified';
    return sendSuccess(res, 200, liveHeldBack ? `Saved. Live mode stays off until ${liveTest} for live.` : 'Saved', after);
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

/**
 * POST /superadmin/integrations/bulksms/import-env { environment }: copy the server's .env YourBulkSMS settings (key
 * included, server-side only) into the Test or Live settings, so they can be edited here. The environment must
 * be tested again, as after any change.
 */
const importBulkSmsEnv = async (req, res, next) => {
  if (sentByUs('bulksms')) return fail(res, 422, SENT_BY_US);
  try {
    const environment = ['test', 'live'].includes(req.body?.environment) ? req.body.environment : 'test';
    const creds = integrations.envBulkSms();
    if (!creds) return fail(res, 422, 'The server .env has no complete YourBulkSMS settings to copy (SMS_API_KEY, SMS_SENDER_ID, SMS_DLT_TEMPLATE_ID, SMS_OTP_TEMPLATE)');
    // These settings always use YourBulkSMS's standard address; .env settings sent elsewhere can't be copied
    if (creds.baseUrl && creds.baseUrl.replace(/\/+$/, '') !== bulkSms.DEFAULT_BASE_URL) {
      return fail(res, 422, 'The server .env sends SMS to a custom address (SMS_BASE_URL), which these settings can\'t hold. Keep using the .env settings, or enter the values here by hand.');
    }
    const before = integrations.publicView('bulksms', await integrations.getRow('bulksms'));
    const { row, liveHeldBack, changedEnvs } = await integrations.saveIntegration('bulksms', {
      environments: {
        [environment]: {
          config: { senderId: creds.senderId, dltTemplateId: creds.dltTemplateId, messageTemplate: creds.messageTemplate, route: creds.route, countryCode: creds.countryCode },
          secrets: { authKey: creds.authKey },
        },
      },
    }, req.user.id);
    if (changedEnvs.includes(environment)) {
      const keep = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([e]) => e !== environment));
      row.config = { ...row.config, _verified: keep(row.config?._verified), _test: keep(row.config?._test) };
      row.changed('config', true);
      await row.save();
    }
    const after = integrations.publicView('bulksms', row);
    await audit(req, { action: 'integration.bulksms.import_env', entity: 'integration', entityId: 'bulksms', before: auditView(before), after: auditView(after) });
    const name = environment === 'live' ? 'Live' : 'Test';
    const message = [
      !changedEnvs.includes(environment) ? `The ${name} settings already match the server .env settings.`
        : `Copied the server .env settings into ${name}.${liveHeldBack ? '' : ` Send a test OTP and verify it${environment === 'live' ? ', then Go live' : ''} to use them from here.`}`,
      liveHeldBack ? 'Live mode is off until a live test OTP is verified: OTPs use the server .env settings meanwhile.' : '',
    ].filter(Boolean).join(' ');
    return sendSuccess(res, 200, message, after);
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
 * POST /superadmin/integrations/:provider/test { environment?, enable?, action?, code? }
 * Razorpay: checks the keys with the API (and that a webhook secret is set). Twilio: action 'connection'
 * checks the account and Verify service; 'send' sends a code to the test number; 'check' verifies it.
 * YourBulkSMS: 'connection' checks the auth key and balance (no SMS); 'send' texts a code to the test number
 * through the DLT template (only its hash is kept, for 10 minutes); 'check' verifies it.
 * enable: true switches live mode on when its test passes and test mode was verified before.
 */
const testIntegration = async (req, res, next) => {
  const { provider } = req.params;
  if (!integrations.PROVIDERS[provider]) return fail(res, 404, 'Unknown integration');
  if (sentByUs(provider)) return fail(res, 422, SENT_BY_US);
  if (paidToUs(provider)) return fail(res, 422, PAID_TO_US);
  if (integrations.notForCountry(provider)) return fail(res, 422, `${integrations.SMS_LABELS[provider]} doesn't deliver SMS in this store's country`);
  try {
    const row = await integrations.getRow(provider);
    if (!row) return fail(res, 422, 'Save the settings first');
    const environment = ['test', 'live'].includes(req.body?.environment) ? req.body.environment : row.environment;
    let ok = false;
    let error = null;
    let message = '';

    // OTP providers go live after a live test OTP was verified (recently, with test mode verified too)
    if (!isGateway(provider) && req.body?.enable === true && environment === 'live') {
      const verifiedLive = Date.parse(row.config?._verified?.live || '') || 0;
      if (verifiedLive && Date.now() - verifiedLive < 30 * 60 * 1000 && row.config?._verified?.test) {
        row.environment = 'live';
        await integrations.markTested(row, true, null, { enableLive: true });
        await audit(req, { action: `integration.${provider}.test`, entity: 'integration', entityId: provider, after: { environment, ok: true, enabledLive: true } });
        return sendSuccess(res, 200, 'Live mode is on.', integrations.publicView(provider, row));
      }
      if ((req.body?.action || 'connection') === 'connection') {
        return fail(res, 422, row.config?._verified?.test
          ? 'On the Live tab, send a test OTP and verify the code first, then go live.'
          : 'Verify test mode first (send and verify a test OTP on the Test tab).');
      }
    }

    if (isRazorpay(provider)) {
      const creds = integrations.razorpayCredentials(row, environment);
      ({ ok, error } = await razorpayTest(creds));
      if (ok && !creds.webhookSecret) { ok = false; error = 'Keys work, but add the webhook secret (Razorpay Dashboard → Webhooks) before going live'; }
      message = ok ? `Razorpay ${environment} keys verified` : error;
    } else if (checkout.GATEWAYS[provider]) {
      const settings = checkout.settingsOf(row, environment);
      const account = await storeAccount.readAccount();
      error = checkout.missingFrom(provider, settings).length ? `Fill in all the ${environment} keys first`
        : await checkout.GATEWAYS[provider].test(settings, { environment, country: account.country, currency: storeAccount.countryView(account).currency, baseUrl: baseUrl(req) });
      ok = !error;
      message = ok ? `${labelOf(provider)} ${environment} keys verified` : error;
    } else if (provider === 'twilio') {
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
          if (environment === row.environment) await integrations.markTested(row, false, e.message);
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
    } else {
      const abroad = provider === 'infobip';
      const name = integrations.SMS_LABELS[provider];
      const creds = abroad ? integrations.infobipCredentials(row, environment) : integrations.bulkSmsCredentials(row, environment);
      const action = req.body?.action || 'connection';
      if (action === 'connection' && abroad) {
        const missing = infobip.missingSettings(creds);
        return missing.length ? fail(res, 422, `Still missing: ${missing.join(', ')}`) : sendSuccess(res, 200, 'The settings are complete. Send a test OTP to check them with Infobip.');
      }
      if (action === 'connection') {
        try {
          const { balance } = await bulkSms.fetchBalance(creds);
          const low = !(balance > 0);
          return sendSuccess(res, 200, `Auth key accepted. Balance on route ${creds.route}: ${balance}.${low ? ' YourBulkSMS can report 0 here while SMS still go out (seen on this account), so send a test OTP: if it arrives, sending works; if not, recharge.' : ' Send a test OTP to finish the check.'}`, { balance });
        } catch (e) {
          return fail(res, e.statusCode || 502, e.providerDetail || e.message);
        }
      }
      // Our own server in India also sends the SMS of stores abroad: there the number is written in full
      const inFull = abroad && IN_INDIA;
      const testPhone = inFull ? String(creds.testPhone).replace(/[^\d+]/g, '') : normalisePhone(creds.testPhone);
      if (inFull) { if (!/^\+(?!91)[1-9]\d{7,14}$/.test(testPhone)) return fail(res, 422, 'Enter a test mobile number outside India in full, like +971501234567'); } else if (IN_INDIA ? testPhone.length !== 10 : !isMobile(testPhone)) return fail(res, 422, IN_INDIA ? 'Enter a 10-digit test mobile number first' : MOBILE_NEEDED);
      if (action === 'send') {
        const otp = smsService.generateOtp();
        let reply = null;
        try {
          reply = await (abroad ? infobip.sendOtp(creds, inFull ? testPhone : toE164(testPhone), otp) : bulkSms.sendOtp(creds, testPhone, otp));
        } catch (e) {
          if (!e.timedOut) {
            // Only the environment in use gets a 'failed' status (a test-tab failure must not switch live off)
            if (environment === row.environment) await integrations.markTested(row, false, e.providerDetail || e.message);
            return fail(res, e.statusCode && e.statusCode < 500 ? e.statusCode : 502, e.providerDetail || e.message);
          }
        }
        const tests = { ...(row.config?._test || {}) };
        tests[environment] = { hash: smsService.hashOtp(testPhone, otp), expiresAt: Date.now() + 10 * 60 * 1000, attempts: 0 };
        row.config = { ...(row.config || {}), _test: tests };
        row.changed('config', true);
        await row.save();
        const note = !reply ? ` ${name} did not answer in time, so it may arrive late (or not at all).`
          : (reply.recognised ? '' : ` Provider reply: "${reply.raw || '(empty)'}".`);
        const { length, parts } = bulkSms.smsParts(bulkSms.renderOtpMessage(creds.messageTemplate || infobip.DEFAULT_TEMPLATE, otp));
        const cost = ` The message is ${length} characters: ${parts} SMS credit${parts === 1 ? '' : 's'} per OTP.`;
        return sendSuccess(res, 200, `Test OTP sent to ${smsService.maskPhone(testPhone)}. Enter it to finish the check.${cost}${note}`);
      }
      if (!/^\d{4,10}$/.test(String(req.body?.code || ''))) return fail(res, 422, 'Enter the code you received');
      const pending = row.config?._test?.[environment];
      if (!pending || pending.expiresAt < Date.now() || pending.attempts >= 5) {
        return fail(res, 422, 'No test OTP is waiting (or it expired). Send a new test OTP.');
      }
      ok = smsService.otpMatches(testPhone, String(req.body.code), pending.hash);
      error = ok ? null : 'The code was not accepted';
      const tests = { ...(row.config._test || {}) };
      if (ok) delete tests[environment]; else tests[environment] = { ...pending, attempts: pending.attempts + 1 };
      row.config = { ...row.config, _test: tests };
      row.changed('config', true);
      message = ok ? `${name} ${environment} verified end to end` : error;
    }

    const verified = { ...(row.config?._verified || {}) };
    if (ok) verified[environment] = new Date().toISOString();
    row.config = { ...(row.config || {}), _verified: verified };
    row.changed('config', true);
    let enableLive = false;
    if (ok && req.body?.enable === true && environment === 'live') {
      // The other gateways' live keys are proved by the live test itself; not every account has a test one
      if (!verified.test && !checkout.GATEWAYS[provider]) return fail(res, 422, 'Verify test mode first, then switch on live mode');
      enableLive = true;
    }
    if (environment === row.environment || enableLive) {
      if (enableLive) row.environment = 'live';
      await integrations.markTested(row, ok, error, { enableLive });
      if (enableLive && checkout.CUSTOMER_GATEWAYS.includes(provider)) await checkout.keepOnly(provider);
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

/** PUT /superadmin/integrations/platform_razorpay/webhook-address { url }: empty for this server's own address */
const saveWebhookAddress = async (req, res, next) => {
  if (paidToUs('platform_razorpay')) return fail(res, 422, PAID_TO_US);
  try {
    const { before, ...after } = await webhookAddress.save(req, req.body?.url, req.user.id);
    await audit(req, { action: 'integration.platform_razorpay.webhook-address', entity: 'integration', entityId: 'platform_razorpay', before: { webhookUrl: before }, after: { webhookUrl: after.webhookUrl } });
    return sendSuccess(res, 200, 'Address saved. Enter the same address in Razorpay.', after);
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    next(error);
  }
};

module.exports = {
  catalogueNames,
  saveWebhookAddress,
  listServices, createService, updateService, deleteService, getServicePrices, updateServicePrices,
  getInvoiceSettings, saveInvoiceSettings, previewSettings, uploadBrandImage,
  getIntegrations, getPaymentGateway, ownGateway, saveIntegration, testIntegration, importBulkSmsEnv, sampleInvoice,
};
