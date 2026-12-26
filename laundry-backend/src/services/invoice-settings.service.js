const { InvoiceSettings } = require('../models/billing.model');
const { TAX, ARABIC } = require('../config/store-country');
const { cleanTaxId } = require('../utils/tax');

// Each client runs its own copy of this server: its name comes from the .env until the owner sets one
const BUSINESS = process.env.APP_NAME || 'N Clean Laundry';

/**
 * Invoice & printing settings. One global row (location_id null) and optional per-store overrides that are
 * merged over it. Statutory fields (invoice number and date, seller GSTIN when GST applies, taxes, totals) are
 * always printed and have no switch.
 */
const DEFAULTS = Object.freeze({
  companyName: BUSINESS,
  legalName: '',
  address: '',
  phone: '',
  email: '',
  website: '',
  gstin: '',
  logoUrl: '',
  signatureUrl: '',
  sealUrl: '',
  paymentQrUrl: '', // the store's own payment QR code, printed on invoices with something left to pay
  paymentId: '', // its UPI ID, printed under the code
  invoiceTitle: 'Tax Invoice',
  dateFormat: 'DD MMM YYYY', // DD MMM YYYY | DD/MM/YYYY | YYYY-MM-DD
  financialYearStartMonth: TAX.split ? 4 : 1, // April (Indian financial year); January with VAT
  template: 'standard', // standard | compact
  ...(ARABIC && { language: 'ar' }), // ar | en: only in an Arabic-speaking country, where invoices open in Arabic unless the owner chooses English
  paperSize: 'a4', // a4 | a5 | 80mm | 58mm
  copies: 1,
  fontSize: 12,
  marginMm: 10,
  header: '',
  footer: '',
  terms: 'Garments are processed at the owner\'s risk. Colour fastness and shrinkage are not guaranteed. Claims must be made within 24 hours of delivery.',
  instructions: '',
  thankYou: `Thank you for choosing ${BUSINESS}!`,
  roundOff: false, // round new bills to the nearest rupee
  show: {
    logo: true,
    customerAddress: true,
    customerPhone: true,
    orderSource: true,
    pickupDate: true,
    deliveryDate: true,
    garmentDetails: true,
    itemPictures: false,
    serviceType: true,
    discount: true,
    paymentHistory: true,
    balance: true,
    paymentQr: true,
    signature: false,
    seal: false,
    terms: true,
    thankYou: true,
  },
  tag: {
    brand: process.env.TAG_BRAND || 'NCL',
    format: '{BRAND}-{BRANCH}-{ORDER}-{SEQ}',
    labelSize: '50x25', // 40x25 | 50x25 | 50x30 | a4
    showDeliveryDate: true,
    showCustomerRef: false,
    showRemarks: true,
    offsetXmm: 0, // printer calibration
    offsetYmm: 0,
  },
  receiving: {
    requireDiscrepancyApproval: true,
  },
});

const PAPER_SIZES = ['a4', 'a5', '80mm', '58mm'];
const LABEL_SIZES = ['40x25', '50x25', '50x30', 'a4'];
// What a branch manager may override for their own store
const MANAGER_KEYS = ['phone', 'email', 'address', 'header', 'footer', 'terms', 'instructions', 'thankYou', 'paperSize', 'copies', 'tag.labelSize', 'tag.offsetXmm', 'tag.offsetYmm'];

const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

const deepMerge = (base, over) => {
  if (!isPlainObject(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = isPlainObject(v) && isPlainObject(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
};

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const int = (v, min, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};
const num = (v, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};
const strip = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

/** Keep only known settings with valid values (unknown keys and bad values are dropped) */
const sanitize = (input = {}) => {
  const out = strip({
    companyName: str(input.companyName, 120),
    legalName: str(input.legalName, 160),
    address: str(input.address, 400),
    phone: str(input.phone, 40),
    email: str(input.email, 120),
    website: str(input.website, 120),
    gstin: typeof input.gstin === 'string' ? cleanTaxId(input.gstin.trim().toUpperCase()).slice(0, 15) : undefined,
    logoUrl: str(input.logoUrl, 255),
    signatureUrl: str(input.signatureUrl, 255),
    sealUrl: str(input.sealUrl, 255),
    paymentQrUrl: str(input.paymentQrUrl, 255),
    paymentId: str(input.paymentId, 80),
    invoiceTitle: str(input.invoiceTitle, 60),
    dateFormat: ['DD MMM YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'].includes(input.dateFormat) ? input.dateFormat : undefined,
    financialYearStartMonth: int(input.financialYearStartMonth, 1, 12),
    template: ['standard', 'compact'].includes(input.template) ? input.template : undefined,
    language: ARABIC && ['ar', 'en'].includes(input.language) ? input.language : undefined,
    paperSize: PAPER_SIZES.includes(input.paperSize) ? input.paperSize : undefined,
    copies: int(input.copies, 1, 5),
    fontSize: int(input.fontSize, 8, 18),
    marginMm: int(input.marginMm, 0, 30),
    header: str(input.header, 300),
    footer: str(input.footer, 300),
    terms: str(input.terms, 1500),
    instructions: str(input.instructions, 500),
    thankYou: str(input.thankYou, 200),
    roundOff: typeof input.roundOff === 'boolean' ? input.roundOff : undefined,
  });
  if (isPlainObject(input.show)) {
    out.show = strip(Object.fromEntries(Object.keys(DEFAULTS.show).map(k => [k, typeof input.show[k] === 'boolean' ? input.show[k] : undefined])));
  }
  if (isPlainObject(input.tag)) {
    out.tag = strip({
      brand: typeof input.tag.brand === 'string' ? input.tag.brand.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || undefined : undefined,
      format: typeof input.tag.format === 'string' && input.tag.format.includes('{SEQ}') && input.tag.format.includes('{ORDER}') ? input.tag.format.trim().slice(0, 60) : undefined,
      labelSize: LABEL_SIZES.includes(input.tag.labelSize) ? input.tag.labelSize : undefined,
      showDeliveryDate: typeof input.tag.showDeliveryDate === 'boolean' ? input.tag.showDeliveryDate : undefined,
      showCustomerRef: typeof input.tag.showCustomerRef === 'boolean' ? input.tag.showCustomerRef : undefined,
      showRemarks: typeof input.tag.showRemarks === 'boolean' ? input.tag.showRemarks : undefined,
      offsetXmm: num(input.tag.offsetXmm, -10, 10),
      offsetYmm: num(input.tag.offsetYmm, -10, 10),
    });
  }
  if (isPlainObject(input.receiving)) {
    out.receiving = strip({ requireDiscrepancyApproval: typeof input.receiving.requireDiscrepancyApproval === 'boolean' ? input.receiving.requireDiscrepancyApproval : undefined });
  }
  return out;
};

/** Only the keys a branch manager may set */
const managerSubset = (clean) => {
  const out = {};
  for (const key of MANAGER_KEYS) {
    const [a, b] = key.split('.');
    if (b) {
      if (clean[a] && clean[a][b] !== undefined) out[a] = { ...(out[a] || {}), [b]: clean[a][b] };
    } else if (clean[a] !== undefined) out[a] = clean[a];
  }
  return out;
};

const getRows = async (locationId, transaction) => {
  const where = locationId ? [{ locationId: null }, { locationId }] : [{ locationId: null }];
  const { Op } = require('sequelize');
  const rows = await InvoiceSettings.findAll({ where: { [Op.or]: where }, transaction });
  return { global: rows.find(r => !r.locationId) || null, local: rows.find(r => r.locationId) || null };
};

/** Effective settings for a store: defaults ← global ← store override */
const getEffectiveSettings = async (locationId = null, transaction) => {
  const { global, local } = await getRows(locationId, transaction);
  return deepMerge(deepMerge(DEFAULTS, global?.settings || {}), local?.settings || {});
};

/** Save settings for the global row (locationId null) or a store override; replaces what was stored */
const saveSettings = async (locationId, settings, actorId, transaction) => {
  const [row] = await InvoiceSettings.findOrCreate({ where: { locationId: locationId || null }, defaults: { settings: {} }, transaction });
  row.settings = settings;
  row.updatedBy = actorId || null;
  row.changed('settings', true);
  await row.save({ transaction });
  return row;
};

module.exports = { DEFAULTS, PAPER_SIZES, LABEL_SIZES, sanitize, managerSubset, deepMerge, getRows, getEffectiveSettings, saveSettings };
