const GstSettings = require('../models/gst-settings.model');
const Vendor = require('../models/vendor.model');
const { sendSuccess, sendError } = require('../utils/response');
const { scopedVendorId } = require('../utils/vendor-scope');

// The vendor whose GST row this request reads/writes: the caller's vendor, else the platform default (admin).
const gstVendorId = async (req) => scopedVendorId(req) || Vendor.getDefaultVendorId();

/**
 * GET /api/v1/admin/gst
 * Get the caller-vendor's GST settings (creates a default row if none exists).
 */
const getGstSettings = async (req, res, next) => {
  try {
    const vendorId = await gstVendorId(req);
    let settings = await GstSettings.findOne({ where: { vendorId } });
    if (!settings) {
      settings = await GstSettings.create({
        vendorId,
        gstRate: 18.00,
        gstType: 'exclusive',
        hsnCode: '9971',
        isEnabled: true,
        invoicePrefix: 'INV',
        invoiceCounter: 0,
      });
    }
    return sendSuccess(res, 200, 'GST settings fetched', settings);
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/admin/gst
 * Update the caller-vendor's GST settings.
 */
const updateGstSettings = async (req, res, next) => {
  try {
    const vendorId = await gstVendorId(req);
    let settings = await GstSettings.findOne({ where: { vendorId } });
    const { gstin, businessName, businessAddress, businessPhone, gstRate, gstType, hsnCode, isEnabled, invoicePrefix } = req.body;
    if (!settings) {
      settings = await GstSettings.create({ vendorId, gstin, businessName, businessAddress, businessPhone, gstRate, gstType, hsnCode, isEnabled, invoicePrefix });
    } else {
      await settings.update({ gstin, businessName, businessAddress, businessPhone, gstRate, gstType, hsnCode, isEnabled, invoicePrefix });
    }
    return sendSuccess(res, 200, 'GST settings updated', settings);
  } catch (error) {
    next(error);
  }
};

// Invoice numbers come from each location's own series (location.service nextInvoiceNumber)

/**
 * Calculate GST for an amount (internal use). Pass the order's vendor so the right merchant's GST applies.
 */
const calculateGst = async (subtotal, vendorId = null) => {
  const settings = await GstSettings.findOne({ where: vendorId ? { vendorId } : {} });
  if (!settings || !settings.isEnabled) {
    return { gstAmount: 0, cgst: 0, sgst: 0, totalWithGst: subtotal, gstRate: 0 };
  }

  const rate = parseFloat(settings.gstRate);
  let gstAmount, totalWithGst;

  if (settings.gstType === 'exclusive') {
    // GST added on top of subtotal
    gstAmount = (subtotal * rate) / 100;
    totalWithGst = subtotal + gstAmount;
  } else {
    // GST already included in subtotal
    gstAmount = subtotal - (subtotal * 100) / (100 + rate);
    totalWithGst = subtotal;
  }

  gstAmount = Math.round(gstAmount * 100) / 100;
  const cgst = Math.round((gstAmount / 2) * 100) / 100;
  const sgst = Math.round((gstAmount / 2) * 100) / 100;

  return { gstAmount, cgst, sgst, totalWithGst: Math.round(totalWithGst * 100) / 100, gstRate: rate };
};

module.exports = { getGstSettings, updateGstSettings, calculateGst };
