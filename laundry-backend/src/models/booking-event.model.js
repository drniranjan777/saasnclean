const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

/**
 * Driver-app history of an order. type:
 * - status: a status change (fromStatus → toStatus)
 * - pickup_failed / delivery_failed: an attempt that didn't happen, with a reason
 * - cash_collected: COD cash taken at the door (amount)
 * Staff actions use the same table: status, driver_assigned, billed, payment, received, discrepancy_approved,
 * correction (details.undo: a wrong tap undone right away), rescheduled (pickup date / slot or due date / time
 * changed; details: { from, to }), process_step (the cleaning step; details: { from, to, garments, undo? }), and
 * pickup_started (out for pickup; details.undo: taken back).
 */
const BookingEvent = sequelize.define('BookingEvent', {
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
  actorId: {
    type: DataTypes.UUID,
    allowNull: true,
    field: 'actor_id',
  },
  type: {
    type: DataTypes.STRING(30),
    allowNull: false,
  },
  fromStatus: {
    type: DataTypes.STRING(30),
    allowNull: true,
    field: 'from_status',
  },
  toStatus: {
    type: DataTypes.STRING(30),
    allowNull: true,
    field: 'to_status',
  },
  reason: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  note: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  photoUrl: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'photo_url',
  },
  amount: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
  },
  itemCount: {
    type: DataTypes.INTEGER,
    allowNull: true,
    field: 'item_count',
  },
  // Who received the clothes (delivery or shop collection)
  receiverName: {
    type: DataTypes.STRING(100),
    allowNull: true,
    field: 'receiver_name',
  },
  // The delivery partner who handed it over (the actor may be the staff member who confirmed it)
  partnerId: {
    type: DataTypes.UUID,
    allowNull: true,
    field: 'partner_id',
  },
  // Structured extras, e.g. a receiving discrepancy: [{ name, pickup, received, reason }]
  details: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
}, {
  tableName: 'booking_events',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: false,
});

module.exports = BookingEvent;
