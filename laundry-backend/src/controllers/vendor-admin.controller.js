const { Op } = require('sequelize');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const Vendor = require('../models/vendor.model');
const { Location } = require('../models/location.model');
const User = require('../models/user.model');
const { Booking } = require('../models/booking.model');
const { VendorBalance, Withdrawal } = require('../models/finance.model');
const VendorSubscription = require('../models/vendor-subscription.model');
const SaasPlan = require('../models/saas-plan.model');
const entitlements = require('../services/entitlement.service');
const { sequelize } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { audit } = require('../services/audit.service');
const { sendEmail } = require('../services/email.service');

// Platform-admin-only management of vendors (tenants). Vendor owners and branch
// managers never reach these routes (guarded by authorize('admin' | 'super_admin')).

const CODE_PATTERN = /^[A-Z0-9]{2,16}$/;
const STATUSES = ['active', 'pending', 'suspended'];
const STAFF_ROLES = ['vendor', 'manager', 'driver'];
const OWNER_FIELDS = ['id', 'name', 'email', 'phone', 'isActive', 'lastLoginAt'];

const cleanCode = (value) => String(value || '').trim().toUpperCase();
const blankToNull = (value) => (value === undefined ? undefined : (String(value).trim() || null));
const withoutUndefined = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
const pick = (obj, fields) => Object.fromEntries(fields.map((f) => [f, obj[f]]));

// A readable one-time password for a freshly created vendor owner. Delivered by invite
// email and returned once to the creating super admin; the owner changes it on first login.
const tempPassword = () => `Nc-${crypto.randomBytes(6).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}`;

const vendorInput = (body) => withoutUndefined({
  name: body.name !== undefined ? String(body.name).trim() : undefined,
  legalName: blankToNull(body.legalName),
  email: blankToNull(body.email),
  phone: blankToNull(body.phone),
  commissionPercent: body.commissionPercent === undefined ? undefined
    : (body.commissionPercent === null || body.commissionPercent === '' ? null : Number(body.commissionPercent)),
  isActive: body.isActive === undefined ? undefined : !!body.isActive,
  sortOrder: body.sortOrder !== undefined ? parseInt(body.sortOrder, 10) || 0 : undefined,
});

const summarise = async (vendor) => {
  const [stores, orders, staff] = await Promise.all([
    Location.count({ where: { vendorId: vendor.id } }),
    Booking.count({ where: { vendorId: vendor.id } }),
    User.count({ where: { vendorId: vendor.id, role: { [Op.in]: STAFF_ROLES } } }),
  ]);
  return { ...vendor.toJSON(), counts: { stores, orders, staff } };
};

const inviteEmail = async (owner, vendor, password) => {
  const where = process.env.ADMIN_URL || 'your vendor portal';
  await sendEmail({
    to: owner.email,
    subject: `Your ${vendor.name} vendor account on NClean`,
    html: `<h2>Welcome to NClean</h2>
      <p>A vendor account has been created for <strong>${vendor.name}</strong>.</p>
      <p>Sign in at ${where} with:</p>
      <ul><li>Email: <strong>${owner.email}</strong></li>
      <li>Temporary password: <strong>${password}</strong></li></ul>
      <p>Please change your password after your first sign-in.</p>`,
  });
};

/** GET /admin/vendors — every vendor with store/order/staff counts */
const getVendors = async (req, res, next) => {
  try {
    const vendors = await Vendor.findAll({ order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
    return sendSuccess(res, 200, 'Vendors fetched', await Promise.all(vendors.map(summarise)));
  } catch (error) {
    next(error);
  }
};

/** GET /admin/platform/vendors/:id — full detail for one vendor */
const getVendor = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid vendor');
    const vendor = await Vendor.findByPk(req.params.id);
    if (!vendor) return sendError(res, 404, 'Vendor not found');

    const [stores, staff, recentOrders, balance, recentWithdrawals, orderCount, subscription, entitlementUsage] = await Promise.all([
      Location.findAll({ where: { vendorId: vendor.id }, order: [['sortOrder', 'ASC'], ['name', 'ASC']],
        attributes: ['id', 'name', 'code', 'city', 'isActive', 'created_at'] }),
      User.findAll({ where: { vendorId: vendor.id, role: { [Op.in]: STAFF_ROLES } }, order: [['role', 'ASC'], ['created_at', 'ASC']],
        attributes: ['id', 'name', 'email', 'phone', 'role', 'isActive', 'lastLoginAt'] }),
      Booking.findAll({ where: { vendorId: vendor.id }, order: [['created_at', 'DESC']], limit: 10,
        attributes: ['id', 'orderNumber', 'status', 'total', 'paymentStatus', 'created_at'] }),
      VendorBalance.findOne({ where: { vendorId: vendor.id } }),
      Withdrawal.findAll({ where: { vendorId: vendor.id }, order: [['created_at', 'DESC']], limit: 10,
        attributes: ['id', 'amountPaise', 'status', 'payoutReference', 'created_at'] }),
      Booking.count({ where: { vendorId: vendor.id } }),
      VendorSubscription.findOne({ where: { vendorId: vendor.id },
        include: [{ model: SaasPlan, as: 'plan', attributes: ['id', 'name', 'code', 'commissionPercent', 'priceMonthlyPaise', 'priceYearlyPaise', 'payoutCadence', 'limits', 'features'] }] }),
      entitlements.usage(vendor.id),
    ]);

    return sendSuccess(res, 200, 'Vendor fetched', {
      ...vendor.toJSON(),
      counts: { stores: stores.length, staff: staff.length, orders: orderCount },
      stores,
      staff,
      recentOrders,
      balance: balance ? {
        pendingPaise: balance.pendingPaise, availablePaise: balance.availablePaise,
        reservedPaise: balance.reservedPaise, paidPaise: balance.paidPaise,
      } : { pendingPaise: 0, availablePaise: 0, reservedPaise: 0, paidPaise: 0 },
      recentWithdrawals,
      subscription,
      entitlements: entitlementUsage,
    });
  } catch (error) {
    next(error);
  }
};

const validateVendorBody = (req, res) => {
  const input = vendorInput(req.body);
  if (input.commissionPercent !== undefined && input.commissionPercent !== null
    && !(input.commissionPercent >= 0 && input.commissionPercent <= 100)) {
    sendError(res, 422, 'Commission must be between 0 and 100');
    return null;
  }
  return input;
};

/** POST /admin/vendors — onboard a vendor (no owner login; kept for backward compatibility) */
const createVendor = async (req, res, next) => {
  try {
    const input = validateVendorBody(req, res);
    if (input === null) return undefined;
    const code = cleanCode(req.body.code);
    if (!input.name) return sendError(res, 422, 'Vendor name is required');
    if (!CODE_PATTERN.test(code)) return sendError(res, 422, 'Code must be 2-16 letters or digits, e.g. ACME');
    if (code === Vendor.DEFAULT_VENDOR_CODE) return sendError(res, 409, 'That code is reserved');

    const clash = await Vendor.findOne({ where: { code } });
    if (clash) return sendError(res, 409, `Code ${code} is already used by ${clash.name}`);

    let status = 'pending';
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) return sendError(res, 422, 'Unknown status');
      status = req.body.status;
    }

    const vendor = await Vendor.create({ ...input, code, status });
    await audit(req, { action: 'vendor.create', entity: 'vendor', entityId: vendor.id, after: vendor.toJSON() });
    return sendSuccess(res, 201, 'Vendor created', await summarise(vendor));
  } catch (error) {
    next(error);
  }
};

/** POST /admin/platform/vendors — onboard a vendor AND its owner login, then email an invite */
const createVendorWithOwner = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const input = vendorInput(req.body);
    const code = cleanCode(req.body.code);
    const ownerName = String(req.body.ownerName || '').trim();
    const ownerEmail = String(req.body.ownerEmail || '').trim().toLowerCase();
    const ownerPhone = String(req.body.ownerPhone || '').trim();

    if (!input.name) { await t.rollback(); return sendError(res, 422, 'Vendor name is required'); }
    if (!CODE_PATTERN.test(code)) { await t.rollback(); return sendError(res, 422, 'Code must be 2-16 letters or digits, e.g. ACME'); }
    if (code === Vendor.DEFAULT_VENDOR_CODE) { await t.rollback(); return sendError(res, 409, 'That code is reserved'); }
    if (!ownerName || !ownerEmail || !ownerPhone) { await t.rollback(); return sendError(res, 422, 'Owner name, email and phone are required'); }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) { await t.rollback(); return sendError(res, 422, 'A valid owner email is required'); }
    if (input.commissionPercent !== undefined && input.commissionPercent !== null
      && !(input.commissionPercent >= 0 && input.commissionPercent <= 100)) {
      await t.rollback(); return sendError(res, 422, 'Commission must be between 0 and 100');
    }

    let status = 'active'; // super admin is directly onboarding, so default to active
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) { await t.rollback(); return sendError(res, 422, 'Unknown status'); }
      status = req.body.status;
    }

    const codeClash = await Vendor.findOne({ where: { code }, transaction: t });
    if (codeClash) { await t.rollback(); return sendError(res, 409, `Code ${code} is already used by ${codeClash.name}`); }
    const userClash = await User.findOne({ where: { [Op.or]: [{ email: ownerEmail }, { phone: ownerPhone }] }, transaction: t });
    if (userClash) { await t.rollback(); return sendError(res, 409, 'A user with this owner email or phone already exists'); }

    const vendor = await Vendor.create({ ...input, code, status }, { transaction: t });
    const password = tempPassword();
    const owner = await User.create({
      name: ownerName,
      email: ownerEmail,
      phone: ownerPhone,
      password: await bcrypt.hash(password, 12),
      role: 'vendor',
      vendorId: vendor.id,
      isVerified: true,
      isActive: true,
      isProfileComplete: true,
    }, { transaction: t });

    await audit(req, { action: 'vendor.create', entity: 'vendor', entityId: vendor.id, after: { ...vendor.toJSON(), ownerId: owner.id } }, t);
    await t.commit();

    let inviteSent = true;
    try { await inviteEmail(owner, vendor, password); } catch (e) { inviteSent = false; }

    const summary = await summarise(vendor);
    return sendSuccess(res, 201, 'Vendor and owner created', {
      ...summary,
      owner: pick(owner, OWNER_FIELDS),
      tempPassword: password, // shown once to the super admin so they can relay it if email is off
      inviteSent,
    });
  } catch (error) {
    await t.rollback().catch(() => {});
    next(error);
  }
};

/** PUT /admin/vendors/:id — edit, (de)activate or change commission */
const updateVendor = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid vendor');
    const vendor = await Vendor.findByPk(req.params.id);
    if (!vendor) return sendError(res, 404, 'Vendor not found');

    const input = validateVendorBody(req, res);
    if (input === null) return undefined;
    if (input.name === '') return sendError(res, 422, 'Vendor name is required');
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) return sendError(res, 422, 'Unknown status');
      input.status = req.body.status;
    }

    const before = vendor.toJSON();
    await vendor.update(input);
    await audit(req, { action: 'vendor.update', entity: 'vendor', entityId: vendor.id, before, after: vendor.toJSON() });
    return sendSuccess(res, 200, 'Vendor updated', await summarise(vendor));
  } catch (error) {
    next(error);
  }
};

// Status transitions. Each is idempotent-safe: a no-op or wrong starting state returns 409.
const transition = (action, from, to) => async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid vendor');
    const vendor = await Vendor.findByPk(req.params.id);
    if (!vendor) return sendError(res, 404, 'Vendor not found');
    if (vendor.code === Vendor.DEFAULT_VENDOR_CODE) return sendError(res, 409, 'The platform vendor cannot change status');
    if (!from.includes(vendor.status)) {
      return sendError(res, 409, `Cannot ${action} a vendor that is ${vendor.status}`);
    }
    const before = vendor.toJSON();
    await vendor.update({ status: to });
    await audit(req, { action: `vendor.${action}`, entity: 'vendor', entityId: vendor.id, before, after: vendor.toJSON() });
    return sendSuccess(res, 200, `Vendor ${action}d`, await summarise(vendor));
  } catch (error) {
    next(error);
  }
};

const approveVendor = transition('approve', ['pending'], 'active');
const suspendVendor = transition('suspend', ['active', 'pending'], 'suspended');
const reactivateVendor = transition('reactivate', ['suspended'], 'active');

/** POST /admin/platform/vendors/:id/owner/reset — reset the owner's password and resend the invite */
const resetVendorOwner = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid vendor');
    const vendor = await Vendor.findByPk(req.params.id);
    if (!vendor) return sendError(res, 404, 'Vendor not found');

    const owner = await User.findOne({
      where: { vendorId: vendor.id, role: 'vendor' },
      order: [['created_at', 'ASC']],
    });
    if (!owner) return sendError(res, 404, 'This vendor has no owner login');

    const password = tempPassword();
    owner.password = await bcrypt.hash(password, 12);
    await owner.save();
    await audit(req, { action: 'vendor.owner.reset', entity: 'user', entityId: owner.id, after: { vendorId: vendor.id } });

    let inviteSent = true;
    try { await inviteEmail(owner, vendor, password); } catch (e) { inviteSent = false; }

    return sendSuccess(res, 200, 'Owner password reset', {
      owner: pick(owner, OWNER_FIELDS),
      tempPassword: password,
      inviteSent,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getVendors, getVendor, createVendor, createVendorWithOwner, updateVendor,
  approveVendor, suspendVendor, reactivateVendor, resetVendorOwner,
};
