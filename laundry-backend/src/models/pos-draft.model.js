const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

/**
 * A bill in progress at the counter (migration 039, services/pos-draft.service.js). It reserves the order number its
 * garment tags are printed with, and keeps the bill while it is on hold.
 * status: open (on a counter's screen) | held (parked) | done (saved as bookingId; bill and customer cleared)
 */
const PosDraft = sequelize.define('PosDraft', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  locationId: { type: DataTypes.UUID, allowNull: false, field: 'location_id' },
  orderNumber: { type: DataTypes.STRING(20), allowNull: false, unique: true, field: 'order_number' },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'open' },
  bookingId: { type: DataTypes.UUID, allowNull: true, field: 'booking_id' },
  bill: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} }, // see cleanBill in the service
  // Copies from the bill, for the list of bills on hold
  customerName: { type: DataTypes.STRING(120), allowNull: true, field: 'customer_name' },
  customerPhone: { type: DataTypes.STRING(20), allowNull: true, field: 'customer_phone' },
  garmentCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'garment_count' },
  total: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
  // Garment sequences whose tag was printed, also of garments taken off the bill since. Once the order is saved, only
  // the ones that aren't on it: a tag may still be pinned to something, so the order must not use its number again.
  printedTags: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'printed_tags' },
  // { sequence: tag number } as printed: the tag stays valid when the store's code or tag format changes before payment
  tagNumbers: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'tag_numbers' },
  // Given to the screen that has the bill (create, resume); a screen with an older one can't change the bill any more
  holder: { type: DataTypes.UUID, allowNull: true },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
  heldAt: { type: DataTypes.DATE, allowNull: true, field: 'held_at' },
}, {
  tableName: 'pos_drafts',
  timestamps: true,
});

module.exports = PosDraft;
