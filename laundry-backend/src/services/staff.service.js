const bcrypt = require('bcryptjs');
const { Op, fn, col, where: sqlWhere } = require('sequelize');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { normalisePhone } = require('./auth.service');
const { isUuid } = require('../utils/location-scope');
const { STAFF_ROLES } = require('../utils/roles');

/**
 * Store staff accounts: branch managers, counter staff and workshop staff, each tied to one store. Used by the Team
 * page (/admin/staff) and the older Locations page manager endpoints (/admin/locations/:id/managers, /admin/managers/:id),
 * so both validate and save the same way.
 */

const staffError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// Staff sign in to the store panel with email + password; the phone is a contact number, but it is also unique
// across every account (a customer's or partner's number can't be reused), so it is checked like the driver form does
const isMobile = (phone) => /^[6-9]\d{9}$/.test(phone);
const isEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const DUPLICATE = 'A user with this email or phone already exists';

/**
 * Checked and cleaned fields from a request body. With partial (an edit), a field left out (undefined) stays as it
 * is; a password of '' also means "unchanged". Throws a 422 staffError for the first bad field.
 * Returns only the fields given: { name, email, phone, password, role, locationId, isActive }.
 */
const staffInput = (body = {}, { partial = false } = {}) => {
  const out = {};
  const given = (key) => body[key] !== undefined && body[key] !== null && !(partial && key === 'password' && body[key] === '');

  if (given('name') || !partial) {
    const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    if (name.length < 2 || name.length > 100) throw staffError(422, 'Name must be 2 to 100 characters');
    out.name = name;
  }
  if (given('email') || !partial) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || email.length > 255 || !isEmail(email)) throw staffError(422, 'Enter a valid email');
    out.email = email;
  }
  if (given('phone') || !partial) {
    const phone = normalisePhone(body.phone ?? ''); // +91 / 0 / spaces dropped: the last 10 digits
    if (!isMobile(phone)) throw staffError(422, 'Enter a valid 10-digit mobile number');
    out.phone = phone;
  }
  if (given('password') || !partial) {
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) throw staffError(422, 'Password must be at least 8 characters');
    if (password.length > 128) throw staffError(422, 'Password can be at most 128 characters');
    out.password = password;
  }
  if (given('role') || !partial) {
    if (!STAFF_ROLES.includes(body.role)) throw staffError(422, 'Role must be manager, counter_staff or workshop_staff');
    out.role = body.role;
  }
  if (given('locationId') || !partial) {
    if (!isUuid(body.locationId)) throw staffError(422, 'Choose a store');
    out.locationId = body.locationId;
  }
  if (body.isActive !== undefined && body.isActive !== null) {
    if (typeof body.isActive !== 'boolean') throw staffError(422, 'isActive must be true or false');
    out.isActive = body.isActive;
  }
  return out;
};

/** 409 when another account (any role) already uses this email (any letter case) or phone */
const assertUnique = async ({ email, phone }, exceptId) => {
  const or = [];
  if (email) or.push(sqlWhere(fn('lower', col('email')), email));
  if (phone) or.push({ phone });
  if (!or.length) return;
  const clash = await User.findOne({
    where: { [Op.or]: or, ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}) },
    attributes: ['id'],
  });
  if (clash) throw staffError(409, DUPLICATE);
};

/** The store a staff member is put at: it must exist, and (unless requireActive is false) be active */
const assertStore = async (locationId, { requireActive = true } = {}) => {
  const location = await Location.findByPk(locationId, { attributes: ['id', 'name', 'isActive'] });
  if (!location) throw staffError(422, 'Store not found');
  if (requireActive && !location.isActive) throw staffError(422, 'Choose an active store');
  return location;
};

/** The Team page row */
const staffView = (user, location = user.location) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  isActive: user.isActive,
  lastLoginAt: user.lastLoginAt,
  location: location ? { id: location.id, name: location.name } : null,
});

/** A unique-index race (two saves at once) is the same 409 as the check above */
const isUniqueClash = (error) => error?.name === 'SequelizeUniqueConstraintError';

/**
 * Create a staff account. input is from staffInput (full). Returns { user, location }.
 * requireActiveStore: false keeps the older manager endpoint's rule (a store being set up may still be inactive).
 */
const createStaff = async (input, { requireActiveStore = true } = {}) => {
  const location = await assertStore(input.locationId, { requireActive: requireActiveStore });
  await assertUnique(input);
  try {
    const user = await User.create({
      name: input.name,
      email: input.email,
      phone: input.phone,
      password: await bcrypt.hash(input.password, 12),
      role: input.role,
      locationId: location.id,
      isVerified: true,
      isActive: input.isActive ?? true,
      isProfileComplete: true,
    });
    return { user, location };
  } catch (error) {
    if (isUniqueClash(error)) throw staffError(409, DUPLICATE);
    throw error;
  }
};

/**
 * Apply an edit (staffInput partial) to a staff user. Moving to another store needs an active store; keeping the
 * current store is fine even if it has since been deactivated. Returns { user, location }.
 */
const updateStaff = async (user, input, { requireActiveStore = true } = {}) => {
  await assertUnique({ email: input.email, phone: input.phone }, user.id);
  let location = null;
  if (input.locationId !== undefined && input.locationId !== user.locationId) {
    location = await assertStore(input.locationId, { requireActive: requireActiveStore });
    user.locationId = location.id;
  }
  if (input.name !== undefined) user.name = input.name;
  if (input.email !== undefined) user.email = input.email;
  if (input.phone !== undefined) user.phone = input.phone;
  if (input.role !== undefined) user.role = input.role; // staffInput only lets the three staff roles through
  if (input.isActive !== undefined) user.isActive = input.isActive;
  if (input.password) user.password = await bcrypt.hash(input.password, 12);
  try {
    await user.save();
  } catch (error) {
    if (isUniqueClash(error)) throw staffError(409, DUPLICATE);
    throw error;
  }
  if (!location && user.locationId) location = await Location.findByPk(user.locationId, { attributes: ['id', 'name'] });
  return { user, location };
};

module.exports = { staffInput, assertUnique, assertStore, staffView, createStaff, updateStaff, isMobile, isEmail, DUPLICATE };
