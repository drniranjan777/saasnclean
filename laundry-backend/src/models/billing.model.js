const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

const id = { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true };
const uuid = (field, allowNull = true) => ({ type: DataTypes.UUID, allowNull, field });
const money = (field, extra = {}) => ({ type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0, ...(field ? { field } : {}), ...extra });

// Service master: Wash & Iron (code LAUNDRY, catalogue price), Wash & Fold, Dry Cleaning, Steam Ironing… (admin managed)
const Service = sequelize.define('Service', {
  id,
  name: { type: DataTypes.STRING(80), allowNull: false },
  nameAr: { type: DataTypes.STRING(80), allowNull: true, field: 'name_ar' },
  code: { type: DataTypes.STRING(30), allowNull: false, unique: true },
  description: { type: DataTypes.TEXT, allowNull: true },
  icon: { type: DataTypes.STRING(40), allowNull: true },
  isDefault: { type: DataTypes.BOOLEAN, defaultValue: false, field: 'is_default' },
  isActive: { type: DataTypes.BOOLEAN, defaultValue: true, field: 'is_active' },
  sortOrder: { type: DataTypes.INTEGER, defaultValue: 0, field: 'sort_order' },
}, { tableName: 'services' });

// An item's price for a service (no row = the item's catalogue / store price)
const ServiceItemPrice = sequelize.define('ServiceItemPrice', {
  id,
  serviceId: uuid('service_id', false),
  itemId: uuid('item_id', false),
  price: { type: DataTypes.DECIMAL(10, 2), allowNull: true }, // null: not set yet, so it can't be billed
  isAvailable: { type: DataTypes.BOOLEAN, defaultValue: true, field: 'is_available' },
}, { tableName: 'service_item_prices' });

// One physical garment of an order, with its own price and tag
const BookingGarment = sequelize.define('BookingGarment', {
  id,
  bookingId: uuid('booking_id', false),
  bookingItemId: uuid('booking_item_id'),
  itemId: uuid('item_id'),
  serviceId: uuid('service_id'),
  sequence: { type: DataTypes.INTEGER, allowNull: false },
  tagNumber: { type: DataTypes.STRING(48), allowNull: false, unique: true, field: 'tag_number' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.STRING(255), allowNull: true },
  brand: { type: DataTypes.STRING(80), allowNull: true },
  fabric: { type: DataTypes.STRING(60), allowNull: true },
  color: { type: DataTypes.STRING(60), allowNull: true },
  size: { type: DataTypes.STRING(30), allowNull: true },
  condition: { type: DataTypes.STRING(60), allowNull: true },
  remarks: { type: DataTypes.TEXT, allowNull: true },
  defaultPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'default_price' },
  price: money(),
  kg: { type: DataTypes.DECIMAL(8, 3), allowNull: true }, // billed by weight: price is the amount for all of it
  kgRate: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'kg_rate' },
  pieces: { type: DataTypes.INTEGER, allowNull: true }, // how many clothes are in the weight
  discount: money(),
  extraCharges: money('extra_charges'),
  lineTotal: money('line_total'),
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'received' },
  tagPrintCount: { type: DataTypes.INTEGER, defaultValue: 0, field: 'tag_print_count' },
  tagPrintedAt: { type: DataTypes.DATE, allowNull: true, field: 'tag_printed_at' },
  clonedFromId: uuid('cloned_from_id'),
  createdBy: uuid('created_by'),
  updatedBy: uuid('updated_by'),
}, { tableName: 'booking_garments' });

// Garment history: created, cloned, price changes, status moves, tag prints and reprints, removal
const GarmentEvent = sequelize.define('GarmentEvent', {
  id,
  garmentId: uuid('garment_id'),
  bookingId: uuid('booking_id', false),
  tagNumber: { type: DataTypes.STRING(48), allowNull: true, field: 'tag_number' },
  type: { type: DataTypes.STRING(30), allowNull: false },
  fromValue: { type: DataTypes.STRING(60), allowNull: true, field: 'from_value' },
  toValue: { type: DataTypes.STRING(60), allowNull: true, field: 'to_value' },
  note: { type: DataTypes.TEXT, allowNull: true },
  actorId: uuid('actor_id'),
}, { tableName: 'garment_events', updatedAt: false });

// Issued invoice: an immutable snapshot (corrections cancel it and issue a new revision)
const Invoice = sequelize.define('Invoice', {
  id,
  bookingId: uuid('booking_id', false),
  locationId: uuid('location_id'),
  invoiceNumber: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'invoice_number' },
  revision: { type: DataTypes.INTEGER, defaultValue: 1 },
  status: { type: DataTypes.STRING(12), defaultValue: 'issued' },
  supersedesId: uuid('supersedes_id'),
  source: { type: DataTypes.STRING(20), allowNull: true },
  taxMode: { type: DataTypes.STRING(12), allowNull: true, field: 'tax_mode' },
  issuedAt: { type: DataTypes.DATE, field: 'issued_at', defaultValue: DataTypes.NOW },
  issuedBy: uuid('issued_by'),
  subtotal: money(),
  discount: money(),
  deliveryFee: money('delivery_fee'),
  taxableAmount: money('taxable_amount'),
  gstRate: { type: DataTypes.DECIMAL(5, 2), defaultValue: 0, field: 'gst_rate' },
  cgst: money(),
  sgst: money(),
  igst: money(),
  taxTotal: money('tax_total'),
  roundOff: money('round_off'),
  total: money(),
  totalGarments: { type: DataTypes.INTEGER, defaultValue: 0, field: 'total_garments' },
  lines: { type: DataTypes.JSONB, defaultValue: [] },
  seller: { type: DataTypes.JSONB, allowNull: true },
  customer: { type: DataTypes.JSONB, allowNull: true },
  meta: { type: DataTypes.JSONB, allowNull: true },
  cancelReason: { type: DataTypes.STRING(255), allowNull: true, field: 'cancel_reason' },
  cancelledAt: { type: DataTypes.DATE, allowNull: true, field: 'cancelled_at' },
  cancelledBy: uuid('cancelled_by'),
}, { tableName: 'invoices' });

// Payments and refunds ledger (amount_paid on the booking is kept in step with it)
const Payment = sequelize.define('Payment', {
  id,
  bookingId: uuid('booking_id'),
  kind: { type: DataTypes.STRING(10), defaultValue: 'payment' }, // payment | refund
  amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  method: { type: DataTypes.STRING(20), allowNull: false }, // cash | upi | card | wallet | razorpay | bank
  source: { type: DataTypes.STRING(20), allowNull: false }, // pos | counter | driver | online | wallet | webhook | legacy
  status: { type: DataTypes.STRING(12), defaultValue: 'captured' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  gatewayOrderId: { type: DataTypes.STRING(60), allowNull: true, field: 'gateway_order_id' },
  gatewayPaymentId: { type: DataTypes.STRING(60), allowNull: true, field: 'gateway_payment_id' },
  collectedBy: uuid('collected_by'),
  note: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'payments' });

const PaymentWebhookEvent = sequelize.define('PaymentWebhookEvent', {
  id,
  provider: { type: DataTypes.STRING(20), allowNull: false },
  eventId: { type: DataTypes.STRING(80), allowNull: false, field: 'event_id' },
  eventType: { type: DataTypes.STRING(60), allowNull: true, field: 'event_type' },
  payload: { type: DataTypes.JSONB, allowNull: true },
  status: { type: DataTypes.STRING(12), defaultValue: 'received' },
  error: { type: DataTypes.STRING(255), allowNull: true },
  processedAt: { type: DataTypes.DATE, allowNull: true, field: 'processed_at' },
}, { tableName: 'payment_webhook_events', updatedAt: false });

// Invoice & printing settings: one global row (locationId null) plus optional per-store overrides
const InvoiceSettings = sequelize.define('InvoiceSettings', {
  id,
  locationId: uuid('location_id'),
  settings: { type: DataTypes.JSONB, defaultValue: {} },
  updatedBy: uuid('updated_by'),
}, { tableName: 'invoice_settings' });

// Payment gateway / SMS provider configuration. Secrets are AES-256-GCM encrypted (services/secret-box)
const IntegrationSetting = sequelize.define('IntegrationSetting', {
  id,
  provider: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  enabled: { type: DataTypes.BOOLEAN, defaultValue: false },
  environment: { type: DataTypes.STRING(10), defaultValue: 'test' },
  config: { type: DataTypes.JSONB, defaultValue: {} },
  secretsEnc: { type: DataTypes.TEXT, allowNull: true, field: 'secrets_enc' },
  status: { type: DataTypes.STRING(20), defaultValue: 'not_configured' },
  lastVerifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_verified_at' },
  lastError: { type: DataTypes.STRING(255), allowNull: true, field: 'last_error' },
  updatedBy: uuid('updated_by'),
}, { tableName: 'integration_settings' });

const AuthAuditLog = sequelize.define('AuthAuditLog', {
  id,
  userId: uuid('user_id'),
  phoneMasked: { type: DataTypes.STRING(20), allowNull: true, field: 'phone_masked' },
  action: { type: DataTypes.STRING(30), allowNull: false },
  outcome: { type: DataTypes.STRING(20), allowNull: false },
  provider: { type: DataTypes.STRING(20), allowNull: true },
  ip: { type: DataTypes.STRING(64), allowNull: true },
}, { tableName: 'auth_audit_logs', updatedAt: false });

module.exports = {
  Service, ServiceItemPrice, BookingGarment, GarmentEvent, Invoice, Payment, PaymentWebhookEvent,
  InvoiceSettings, IntegrationSetting, AuthAuditLog,
};
