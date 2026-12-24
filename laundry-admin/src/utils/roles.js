// Store user levels and what each may do in the admin panel.
// The server enforces the same rules (laundry-backend/src/utils/roles.js); this copy only decides what the panel shows,
// so a page or button hidden here must also be refused by the API.
//
//   admin          = Owner: every store, every page
//   manager        = Branch Manager: one store; runs it (no catalogue, prices, team or business settings)
//   counter_staff  = Counter Staff: one store; front desk (new orders, accept, payments, handover, customers)
//   workshop_staff = Workshop Staff: one store; processing only (start cleaning, mark ready, garment stages, receiving count)

export const ROLE_LABELS = {
  admin: 'Owner',
  manager: 'Branch Manager',
  counter_staff: 'Counter Staff',
  workshop_staff: 'Workshop Staff',
  superadmin: 'Super Admin',
  driver: 'Delivery partner',
  customer: 'Customer',
};

/** Everyone who signs in to the store panel */
export const STORE_ROLES = ['admin', 'manager', 'counter_staff', 'workshop_staff'];
/** Roles tied to one store (they never see other stores or pick a store) */
export const BRANCH_ROLES = ['manager', 'counter_staff', 'workshop_staff'];
/** Roles an owner can give on the Team page */
export const STAFF_ROLE_OPTIONS = [
  { value: 'manager', label: 'Branch Manager', hint: 'Runs one store: orders, partners, receiving approvals, invoice settings for the store' },
  { value: 'counter_staff', label: 'Counter Staff', hint: 'Front desk: new orders, accept app orders, payments, handover, customers' },
  { value: 'workshop_staff', label: 'Workshop Staff', hint: 'Processing only: start cleaning, mark ready, garment stages, count received bags' },
];

const ALL = STORE_ROLES;
const FRONT = ['admin', 'manager', 'counter_staff'];
const MGMT = ['admin', 'manager'];
const OWNER = ['admin'];

/** capability → roles that have it */
export const CAPS = {
  'orders.view': ALL, //          Orders board, History, order details and timeline
  'orders.create': FRONT, //      New order (POS)
  'orders.accept': FRONT, //      accept new app orders, schedule pickups, assign partners, mark picked up
  'orders.process': ALL, //       start cleaning, mark ready, garment stages (Cleaning / Ironing / Packing)
  'orders.handover': FRONT, //    ready for pickup, send for delivery, delivered, collected, take payments
  'orders.schedule': FRONT, //    edit the pickup date / slot and the due date / time (the card's pencil)
  'orders.cancel': MGMT,
  'orders.correct': OWNER, //     correct a finished status
  billing: FRONT, //              garments & pricing, invoices, payments (Workshop Staff may still print tags and set garment stages)
  receiving: ALL, //              count a bag that reached the store
  'receiving.approve': MGMT, //   approve a count difference
  'customers.view': FRONT, //     Customers list (and the POS customer lookup)
  'customers.manage': OWNER, //   customer detail, block / unblock
  dashboard: MGMT,
  'invoices.view': MGMT, //       Invoices: the list of all invoices with search; a manager's are their store's
  reports: MGMT, //               Reports (sales & GST, orders, services & customers, staff & stores); a manager's are their store's
  schedulePickup: FRONT,
  'partners.view': FRONT,
  'partners.manage': MGMT,
  invoiceSettings: MGMT,
  team: OWNER,
  catalogue: OWNER,
  business: OWNER,
  settings: OWNER,
};

/** May this role do this? */
export const can = (role, cap) => Boolean(CAPS[cap]?.includes(role));
export const isStoreRole = (role) => STORE_ROLES.includes(role);
export const isBranchRole = (role) => BRANCH_ROLES.includes(role);
export const roleLabel = (role) => ROLE_LABELS[role] || role || '';

// Order status moves Workshop Staff may make (everyone else: any move the order flow allows; cancelling needs orders.cancel)
const WORKSHOP_MOVES = new Set(['confirmed>in_process', 'picked_up>in_process', 'in_process>ready']);

/** May this role move an order from one status to another (PATCH /bookings/:id/status)? Mirrors the server. */
export const canMove = (role, from, to) => {
  if (!isStoreRole(role)) return false;
  if (role === 'workshop_staff') return WORKSHOP_MOVES.has(`${from}>${to}`);
  if (to === 'cancelled') return can(role, 'orders.cancel');
  return true;
};
