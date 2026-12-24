/**
 * Store user levels: who signs in to the store panel, which of them are tied to one store, and which order status
 * moves each may make. The single source of truth on the server; the admin panel mirrors it in
 * laundry-admin/src/utils/roles.js (that copy only decides what the panel shows, the API enforces this one).
 *
 *   admin          = Owner: every store, every page
 *   manager        = Branch Manager: one store; runs it (no catalogue, prices, team or business settings)
 *   counter_staff  = Counter Staff: one store; front desk (new orders, accept, payments, handover, customers)
 *   workshop_staff = Workshop Staff: one store; processing only (start cleaning, mark ready, garment stages, receiving count)
 *
 * Super Admin, delivery partners and customers are not store roles (they have their own logins).
 */

/** Everyone who signs in to the store panel (POST /admin/login) */
const STORE_ROLES = ['admin', 'manager', 'counter_staff', 'workshop_staff'];
/** Roles tied to one store (users.location_id): they never see other stores, whatever header or query they send */
const BRANCH_ROLES = ['manager', 'counter_staff', 'workshop_staff'];
/** Staff accounts the owner manages on the Team page (the same list as BRANCH_ROLES) */
const STAFF_ROLES = BRANCH_ROLES;

// Route groups (see routes/admin.routes.js)
const ALL_STORE = STORE_ROLES; // anyone in the store panel: order board, processing, receiving count
const FRONT = ['admin', 'manager', 'counter_staff']; // the front desk: POS, accept, payments, handover, customers
const MGMT = ['admin', 'manager']; // running the store: dashboard, partners, approvals, store invoice settings

const isStoreRole = (role) => STORE_ROLES.includes(role);
/** True for a role that must stay inside its own store (a missing store is never "all stores") */
const isBranchRole = (role) => BRANCH_ROLES.includes(role);

// The only moves Workshop Staff may make: start cleaning (from a confirmed drop-off or a picked-up order) and mark ready
const WORKSHOP_MOVES = new Set(['confirmed>in_process', 'picked_up>in_process', 'in_process>ready']);

/**
 * May this role move an order from one status to another (PATCH /bookings/:id/status)?
 * Checked after the order flow itself (canChangeStatus), so this only narrows it per role:
 * - Workshop Staff: WORKSHOP_MOVES only;
 * - Counter Staff: every move except cancelling;
 * - Manager / Owner: every move.
 * Setting the same status is not a move and is always allowed (the controller saves nothing).
 */
const canMoveStatus = (role, from, to) => {
  if (!isStoreRole(role)) return false;
  if (from === to) return true;
  if (role === 'workshop_staff') return WORKSHOP_MOVES.has(`${from}>${to}`);
  if (to === 'cancelled') return MGMT.includes(role);
  return true;
};

/**
 * May this role set a garment to this processing status (PATCH /admin/garments/:id/status and
 * /admin/bookings/:id/garments/status)? Everyone in the store panel sets the processing stages; 'delivered' is the
 * handover, which is the front desk's (Workshop Staff may not), and a delivered garment can't be changed back.
 */
const canSetGarmentStatus = (role, status) => isStoreRole(role) && (status !== 'delivered' || FRONT.includes(role));

module.exports = {
  STORE_ROLES, BRANCH_ROLES, STAFF_ROLES, ALL_STORE, FRONT, MGMT,
  isStoreRole, isBranchRole, canMoveStatus, canSetGarmentStatus,
};
