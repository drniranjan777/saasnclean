// Model associations registry
const User = require('./user.model');
const Address = require('./address.model');
const { Wallet, WalletPackage, WalletTransaction } = require('./wallet.model');
const { SubscriptionPlan, UserSubscription } = require('./subscription.model');
const { PromoCode, UserPromoCode } = require('./promocode.model');
const { Category, SubCategory, Item } = require('./category.model');
const { CartItem, Favorite } = require('./cart.model');
const { TimeSlot, Booking, BookingItem } = require('./booking.model');
const BookingEvent = require('./booking-event.model');
const Review = require('./review.model');
const { Content, FAQ } = require('./content.model');
const OnboardingSlide = require('./onboarding.model');
const ServiceablePincode = require('./serviceable-pincode.model');
const Driver = require('./driver.model');
const Notification = require('./notification.model');
const { Location, LocationItemPrice, LocationTimeSlot } = require('./location.model');
const { PickupSettings, PickupDateException, SlotDateOverride, DeliveryChargeRule, AdminAuditLog } = require('./pickup.model');
const {
  Service, ServiceItemPrice, BookingGarment, GarmentEvent, Invoice, Payment, PaymentWebhookEvent,
  InvoiceSettings, IntegrationSetting, AuthAuditLog,
} = require('./billing.model');
const Vendor = require('./vendor.model');
const { getDefaultVendorId } = require('./vendor.model');
const { FavoriteStore, MarketplaceSetting } = require('./marketplace.model');
const {
  CommissionRule, OrderSettlement, LedgerEntry, VendorBalance, Withdrawal, PlatformFinanceSetting,
} = require('./finance.model');
const SaasPlan = require('./saas-plan.model');
const VendorSubscription = require('./vendor-subscription.model');

// Vendor (tenant) associations: a vendor owns stores, staff and orders.
Vendor.hasMany(Location, { foreignKey: 'vendor_id', as: 'locations' });
Location.belongsTo(Vendor, { foreignKey: 'vendor_id', as: 'vendor' });
Vendor.hasMany(User, { foreignKey: 'vendor_id', as: 'staff' });
User.belongsTo(Vendor, { foreignKey: 'vendor_id', as: 'vendor' });
Vendor.hasMany(Booking, { foreignKey: 'vendor_id', as: 'bookings' });
Booking.belongsTo(Vendor, { foreignKey: 'vendor_id', as: 'vendor' });

// A vendor-funded coupon belongs to a vendor; a global coupon has none.
Vendor.hasMany(PromoCode, { foreignKey: 'vendor_id', as: 'promoCodes' });
PromoCode.belongsTo(Vendor, { foreignKey: 'vendor_id', as: 'vendor' });

// SaaS subscription: a vendor is on at most one plan; a plan has many subscribed vendors.
Vendor.hasOne(VendorSubscription, { foreignKey: 'vendor_id', as: 'subscription' });
VendorSubscription.belongsTo(Vendor, { foreignKey: 'vendor_id', as: 'vendor' });
SaasPlan.hasMany(VendorSubscription, { foreignKey: 'plan_id', as: 'subscriptions' });
VendorSubscription.belongsTo(SaasPlan, { foreignKey: 'plan_id', as: 'plan' });

// Favourited stores.
User.hasMany(FavoriteStore, { foreignKey: 'user_id', as: 'favoriteStores' });
FavoriteStore.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
FavoriteStore.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
Location.hasMany(FavoriteStore, { foreignKey: 'location_id', as: 'favoritedBy' });

// A store created without a vendor is attached to the default vendor, so it is
// never tenant-less (keeps existing store-creation code and tests working).
Location.addHook('beforeValidate', async (location) => {
  if (!location.vendorId) {
    const defaultId = await getDefaultVendorId();
    if (defaultId) location.vendorId = defaultId;
  }
});

// An order inherits its vendor from its store when one is not set explicitly.
// Defensive: a lookup failure never blocks saving the order. Runs only until the
// order has a vendor (the common case after the first save is a no-op).
Booking.addHook('beforeSave', async (booking) => {
  if (!booking.vendorId && booking.locationId) {
    try {
      const location = await Location.findByPk(booking.locationId, { attributes: ['vendorId'] });
      if (location && location.vendorId) booking.vendorId = location.vendorId;
    } catch (error) {
      // non-fatal: the order saves without a vendor and can be backfilled later
    }
  }
});

// User associations
User.hasMany(Address, { foreignKey: 'user_id', as: 'addresses' });
Address.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasOne(Wallet, { foreignKey: 'user_id', as: 'wallet' });
Wallet.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(UserSubscription, { foreignKey: 'user_id', as: 'subscriptions' });
UserSubscription.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(Booking, { foreignKey: 'user_id', as: 'bookings' });
Booking.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Booking.belongsTo(User, { foreignKey: 'driver_id', as: 'driver' });

User.hasMany(Review, { foreignKey: 'user_id', as: 'reviews' });
Review.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(Notification, { foreignKey: 'user_id', as: 'notifications' });
Notification.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

// Review - Item
Review.belongsTo(Item, { foreignKey: 'item_id', as: 'item' });
Item.hasMany(Review, { foreignKey: 'item_id', as: 'reviews' });

// Booking - Address
Booking.belongsTo(Address, { foreignKey: 'address_id', as: 'address' });

// Locations
Location.hasMany(Booking, { foreignKey: 'location_id', as: 'bookings' });
Booking.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
Booking.hasMany(BookingEvent, { foreignKey: 'booking_id', as: 'events' });
BookingEvent.belongsTo(Booking, { foreignKey: 'booking_id', as: 'booking' });
BookingEvent.belongsTo(User, { foreignKey: 'actor_id', as: 'actor' });
BookingEvent.belongsTo(User, { foreignKey: 'partner_id', as: 'partner' });
Location.hasMany(ServiceablePincode, { foreignKey: 'location_id', as: 'pincodes' });
ServiceablePincode.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
Location.hasMany(User, { foreignKey: 'location_id', as: 'staff' });
User.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
Location.hasMany(LocationItemPrice, { foreignKey: 'location_id', as: 'itemPrices' });
LocationItemPrice.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
LocationItemPrice.belongsTo(Item, { foreignKey: 'item_id', as: 'item' });
Location.hasMany(LocationTimeSlot, { foreignKey: 'location_id', as: 'slotCapacities' });
LocationTimeSlot.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
LocationTimeSlot.belongsTo(TimeSlot, { foreignKey: 'time_slot_id', as: 'timeSlot' });
TimeSlot.hasMany(LocationTimeSlot, { foreignKey: 'time_slot_id', as: 'locationCapacities' });
SlotDateOverride.belongsTo(TimeSlot, { foreignKey: 'time_slot_id', as: 'timeSlot' });
SlotDateOverride.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
PickupDateException.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
DeliveryChargeRule.belongsTo(Location, { foreignKey: 'location_id', as: 'location' });
AdminAuditLog.belongsTo(User, { foreignKey: 'actor_id', as: 'actor' });

// Services, garments, invoices and payments
Service.hasMany(ServiceItemPrice, { foreignKey: 'service_id', as: 'itemPrices' });
ServiceItemPrice.belongsTo(Service, { foreignKey: 'service_id', as: 'service' });
ServiceItemPrice.belongsTo(Item, { foreignKey: 'item_id', as: 'item' });
BookingItem.belongsTo(Service, { foreignKey: 'service_id', as: 'service' });
Booking.hasMany(BookingGarment, { foreignKey: 'booking_id', as: 'garments' });
BookingGarment.belongsTo(Booking, { foreignKey: 'booking_id', as: 'booking' });
BookingGarment.belongsTo(Service, { foreignKey: 'service_id', as: 'service' });
BookingGarment.hasMany(GarmentEvent, { foreignKey: 'garment_id', as: 'events' });
GarmentEvent.belongsTo(User, { foreignKey: 'actor_id', as: 'actor' });
Booking.hasMany(Invoice, { foreignKey: 'booking_id', as: 'invoices' });
Invoice.belongsTo(Booking, { foreignKey: 'booking_id', as: 'booking' });
Booking.hasMany(Payment, { foreignKey: 'booking_id', as: 'payments' });
Payment.belongsTo(Booking, { foreignKey: 'booking_id', as: 'booking' });
Payment.belongsTo(User, { foreignKey: 'collected_by', as: 'collector' });

module.exports = {
  Vendor,
  FavoriteStore,
  MarketplaceSetting,
  CommissionRule,
  OrderSettlement,
  LedgerEntry,
  VendorBalance,
  Withdrawal,
  PlatformFinanceSetting,
  SaasPlan,
  VendorSubscription,
  User,
  Address,
  Wallet,
  WalletPackage,
  WalletTransaction,
  SubscriptionPlan,
  UserSubscription,
  PromoCode,
  UserPromoCode,
  Category,
  SubCategory,
  Item,
  CartItem,
  Favorite,
  TimeSlot,
  Booking,
  BookingItem,
  Review,
  Content,
  FAQ,
  OnboardingSlide,
  ServiceablePincode,
  Driver,
  Notification,
  Location,
  LocationItemPrice,
  LocationTimeSlot,
  PickupSettings,
  PickupDateException,
  SlotDateOverride,
  DeliveryChargeRule,
  AdminAuditLog,
  BookingEvent,
  Service,
  ServiceItemPrice,
  BookingGarment,
  GarmentEvent,
  Invoice,
  Payment,
  PaymentWebhookEvent,
  InvoiceSettings,
  IntegrationSetting,
  AuthAuditLog,
};
