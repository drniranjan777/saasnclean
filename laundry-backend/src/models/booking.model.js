const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Time slots configuration (admin managed)
const TimeSlot = sequelize.define('TimeSlot', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  startTime: {
    type: DataTypes.STRING,
    allowNull: false,
    field: 'start_time', // "08:00"
  },
  endTime: {
    type: DataTypes.STRING,
    allowNull: false,
    field: 'end_time', // "10:00"
  },
  label: {
    type: DataTypes.STRING,
    allowNull: false, // "08:00 AM - 10:00 AM"
  },
  maxBookings: {
    type: DataTypes.INTEGER,
    defaultValue: 20,
    field: 'max_bookings', // Max bookings per slot per day
  },
  sortOrder: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    field: 'sort_order',
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    field: 'is_active',
  },
  // Weekdays the slot runs (0 = Sunday … 6 = Saturday)
  days: {
    type: DataTypes.ARRAY(DataTypes.SMALLINT),
    defaultValue: [0, 1, 2, 3, 4, 5, 6],
  },
  // Every store has the slot; when false only stores with their own capacity for it (above 0) do
  allLocations: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    field: 'all_locations',
  },
}, {
  tableName: 'time_slots',
  timestamps: true,
});

// Booking / Order with pickup scheduling
const Booking = sequelize.define('Booking', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: true, // Nullable for offline/walk-in orders
    field: 'user_id',
  },
  orderNumber: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    field: 'order_number',
  },
  addressId: {
    type: DataTypes.UUID,
    allowNull: true, // Nullable for offline orders
    field: 'address_id',
  },
  driverId: {
    type: DataTypes.UUID,
    allowNull: true,
    field: 'driver_id',
  },
  locationId: {
    type: DataTypes.UUID,
    allowNull: true, // Shop location handling the order (from the pickup pincode, or the POS counter)
    field: 'location_id',
  },
  pickupDate: {
    type: DataTypes.DATEONLY,
    allowNull: true, // Nullable for offline orders
    field: 'pickup_date',
  },
  timeSlotId: {
    type: DataTypes.UUID,
    allowNull: true, // Nullable for offline orders
    field: 'time_slot_id',
  },
  subtotal: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 0,
  },
  deliveryFee: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0,
    field: 'delivery_fee',
  },
  discount: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0,
  },
  total: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 0,
  },
  promoCodeId: {
    type: DataTypes.UUID,
    allowNull: true,
    field: 'promo_code_id',
  },
  paymentMethod: {
    type: DataTypes.ENUM('wallet', 'card', 'upi', 'cod'),
    defaultValue: 'wallet',
    field: 'payment_method',
  },
  paymentStatus: {
    type: DataTypes.ENUM('pending', 'paid', 'failed', 'refunded'),
    defaultValue: 'pending',
    field: 'payment_status',
  },
  status: {
    type: DataTypes.ENUM(
      'pending', 'confirmed', 'pickup_scheduled', 'picked_up',
      'in_process', 'ready', 'out_for_delivery', 'delivered', 'cancelled',
      'ready_for_pickup', 'collected'
    ),
    defaultValue: 'pending',
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true, // User notes / disruption info
  },
  disclaimerAccepted: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    field: 'disclaimer_accepted',
  },
  estimatedDeliveryDate: {
    type: DataTypes.DATEONLY,
    allowNull: true,
    field: 'estimated_delivery_date',
  },
  // Time the order is due on estimatedDeliveryDate: "HH:MM" (24-hour, India time), or null for the date only.
  // Set by staff from the order card (PATCH /admin/bookings/:id/schedule).
  dueTime: {
    type: DataTypes.STRING(5),
    allowNull: true,
    field: 'due_time',
  },
  // When the pickup boy left to collect it ("Out for pickup", services/pickup-start.service.js)
  pickupStartedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'pickup_started_at',
  },
  // The cleaning step while in process, for orders without garment tags (services/process-step.service.js)
  processStep: {
    type: DataTypes.STRING(20),
    allowNull: true,
    field: 'process_step',
  },
  // standard: items chosen in the app; bulk_pickup: a scheduled pickup billed at the store after pickup
  bookingType: {
    type: DataTypes.STRING(20),
    defaultValue: 'standard',
    field: 'booking_type',
  },
  // Sent by the app with a booking so a repeated tap or retry returns the same booking
  idempotencyKey: {
    type: DataTypes.STRING(80),
    allowNull: true,
    field: 'idempotency_key',
  },
  // Handover: delivered to the customer, or collected by them at the shop
  deliveredAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'delivered_at',
  },
  receivedBy: {
    type: DataTypes.STRING(100),
    allowNull: true,
    field: 'received_by',
  },
  collectedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'collected_at',
  },
  collectedBy: {
    type: DataTypes.STRING(100),
    allowNull: true,
    field: 'collected_by',
  },
  // POS / Offline order fields
  orderType: {
    type: DataTypes.ENUM('online', 'offline'),
    defaultValue: 'online',
    field: 'order_type',
  },
  invoiceNumber: {
    type: DataTypes.STRING,
    allowNull: true,
    unique: true,
    field: 'invoice_number',
  },
  gstAmount: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0,
    field: 'gst_amount',
  },
  gstRate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0,
    field: 'gst_rate',
  },
  cgst: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0,
  },
  sgst: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0,
  },
  customerNote: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'customer_note',
  },
  customerName: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'customer_name', // For offline orders (walk-in customers)
  },
  customerPhone: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'customer_phone',
  },
  paymentMethodDetail: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'payment_method_detail', // e.g., "Cash", "UPI - PhonePe", "Card - HDFC"
  },
  barcodePrinted: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    field: 'barcode_printed',
  },
  // Captured payments minus refunds (payments ledger); balance due = total - amountPaid
  amountPaid: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0,
    field: 'amount_paid',
  },
  // app | pickup | pos | partner_app | admin
  orderSource: {
    type: DataTypes.STRING(20),
    allowNull: true,
    field: 'order_source',
  },
  // Branch receiving: when the store physically verified the clothes, and by whom
  receivedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'received_at',
  },
  receivedById: {
    type: DataTypes.UUID,
    allowNull: true,
    field: 'received_by_id',
  },
  // null (not received yet) | verified | discrepancy (waiting for a manager) | approved
  verificationStatus: {
    type: DataTypes.STRING(20),
    allowNull: true,
    field: 'verification_status',
  },
  // null (priced at booking) | pending (garment pricing open) | finalized
  pricingStatus: {
    type: DataTypes.STRING(20),
    allowNull: true,
    field: 'pricing_status',
  },
  pricingFinalizedAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'pricing_finalized_at',
  },
}, {
  tableName: 'bookings',
  timestamps: true,
  hooks: {
    // Another pickup boy (or none), or another pickup day: nobody is on the way for it any more
    beforeUpdate: (booking) => {
      if (booking.pickupStartedAt && !booking.changed('pickupStartedAt') && ['pending', 'confirmed', 'pickup_scheduled'].includes(booking.status)
        && (booking.changed('driverId') || booking.changed('pickupDate'))) booking.pickupStartedAt = null;
    },
  },
});

// Booking Items
const BookingItem = sequelize.define('BookingItem', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  bookingId: {
    type: DataTypes.UUID,
    allowNull: false,
    field: 'booking_id',
  },
  itemId: {
    type: DataTypes.UUID,
    allowNull: true, // null for custom POS items that aren't in the catalogue
    field: 'item_id',
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false, // Snapshot of item name
  },
  color: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  size: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  quantity: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1,
  },
  price: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false, // Price at time of booking
  },
  lineTotal: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    field: 'line_total',
  },
  // POS fields
  itemNote: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'item_note', // Stitching issue, stain, missing button etc.
  },
  garmentColor: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'garment_color', // Actual garment color for identification
  },
  barcode: {
    type: DataTypes.STRING,
    allowNull: true,
    unique: true, // Unique barcode per item for tracking
  },
  serviceId: {
    type: DataTypes.UUID,
    allowNull: true,
    field: 'service_id',
  },
  // Billed by weight: the kg and the price of 1 kg. price is the amount for the whole weight, the quantity 1
  kg: { type: DataTypes.DECIMAL(8, 3), allowNull: true },
  kgRate: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'kg_rate' },
  pieces: { type: DataTypes.INTEGER, allowNull: true }, // how many clothes are in the weight
  // Pieces the partner collected, and pieces the branch counted on receiving
  pickupQuantity: {
    type: DataTypes.INTEGER,
    allowNull: true,
    field: 'pickup_quantity',
  },
  receivedQuantity: {
    type: DataTypes.INTEGER,
    allowNull: true,
    field: 'received_quantity',
  },
  receiveCondition: {
    type: DataTypes.STRING(60),
    allowNull: true,
    field: 'receive_condition',
  },
  receiveNote: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'receive_note',
  },
}, {
  tableName: 'booking_items',
  timestamps: true,
});

Booking.hasMany(BookingItem, { foreignKey: 'booking_id', as: 'items' });
BookingItem.belongsTo(Booking, { foreignKey: 'booking_id' });
Booking.belongsTo(TimeSlot, { foreignKey: 'time_slot_id', as: 'timeSlot' });

module.exports = { TimeSlot, Booking, BookingItem };
