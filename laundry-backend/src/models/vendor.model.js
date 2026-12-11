const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// A vendor is a tenant: the business that owns one or more stores (locations),
// their catalogue, staff, orders and settlements. The platform itself is modelled
// as the default vendor ("NCLEAN"); every pre-marketplace store and order belongs
// to it, so the existing single-business setup is just one vendor among many.
const Vendor = sequelize.define('Vendor', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  code: {
    type: DataTypes.STRING(16),
    allowNull: false,
    unique: true, // e.g. "NCLEAN"
  },
  legalName: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'legal_name',
  },
  email: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  phone: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  // active | pending (onboarding / approval) | suspended (no new bookings; Phase 4)
  status: {
    type: DataTypes.ENUM('active', 'pending', 'suspended'),
    allowNull: false,
    defaultValue: 'active',
  },
  // Platform commission on this vendor's orders (percent); null = platform default.
  commissionPercent: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
    field: 'commission_percent',
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
    field: 'is_active',
  },
  sortOrder: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
    field: 'sort_order',
  },
}, {
  tableName: 'vendors',
  timestamps: true,
});

// The default vendor (code NCLEAN) owns all pre-marketplace data. A store or order
// created without a vendor is attached to it, so nothing is ever left tenant-less.
// Cached after the first lookup; the id never changes for the life of the process.
const DEFAULT_VENDOR_CODE = 'NCLEAN';
let defaultVendorId = null;

const getDefaultVendorId = async () => {
  if (defaultVendorId) return defaultVendorId;
  const vendor = await Vendor.findOne({
    where: { code: DEFAULT_VENDOR_CODE },
    attributes: ['id'],
  }) || await Vendor.findOne({
    order: [['sortOrder', 'ASC'], ['created_at', 'ASC']],
    attributes: ['id'],
  });
  defaultVendorId = vendor ? vendor.id : null;
  return defaultVendorId;
};

module.exports = Vendor;
module.exports.getDefaultVendorId = getDefaultVendorId;
module.exports.DEFAULT_VENDOR_CODE = DEFAULT_VENDOR_CODE;
