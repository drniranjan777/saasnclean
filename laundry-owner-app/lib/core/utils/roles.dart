/// Store user levels and what each may do. The same matrix as the web dashboard (laundry-admin/src/utils/roles.js)
/// and the server (laundry-backend/src/utils/roles.js), which enforces it; this copy only decides what the app shows.
///
///   admin          = Owner: every store, every page
///   manager        = Branch Manager: one store; runs it (no catalogue, prices, team or business settings)
///   counter_staff  = Counter Staff: one store; front desk
///   workshop_staff = Workshop Staff: one store; processing only
enum Cap {
  ordersView,
  ordersCreate,
  ordersAccept,
  ordersProcess,
  ordersHandover,
  ordersSchedule,
  ordersCancel,
  ordersCorrect,
  billing,
  receiving,
  receivingApprove,
  customersView,
  customersManage,
  dashboard,
  invoicesView,
  reports,
  schedulePickup,
  partnersView,
  partnersManage,
  invoiceSettings,
  team,
  catalogue,
  business,
  settings,
}

const storeRoles = {'admin', 'manager', 'counter_staff', 'workshop_staff'};
const _front = {'admin', 'manager', 'counter_staff'};
const _mgmt = {'admin', 'manager'};
const _owner = {'admin'};

const _caps = <Cap, Set<String>>{
  Cap.ordersView: storeRoles,
  Cap.ordersCreate: _front,
  Cap.ordersAccept: _front,
  Cap.ordersProcess: storeRoles,
  Cap.ordersHandover: _front,
  Cap.ordersSchedule: _front,
  Cap.ordersCancel: _mgmt,
  Cap.ordersCorrect: _owner,
  Cap.billing: _front,
  Cap.receiving: storeRoles,
  Cap.receivingApprove: _mgmt,
  Cap.customersView: _front,
  Cap.customersManage: _owner,
  Cap.dashboard: _mgmt,
  Cap.invoicesView: _mgmt,
  Cap.reports: _mgmt,
  Cap.schedulePickup: _front,
  Cap.partnersView: _front,
  Cap.partnersManage: _mgmt,
  Cap.invoiceSettings: _mgmt,
  Cap.team: _owner,
  Cap.catalogue: _owner,
  Cap.business: _owner,
  Cap.settings: _owner,
};

bool can(String? role, Cap cap) => _caps[cap]!.contains(role);

const roleLabels = {
  'admin': 'Owner',
  'manager': 'Branch Manager',
  'counter_staff': 'Counter Staff',
  'workshop_staff': 'Workshop Staff',
  'superadmin': 'Super Admin',
  'driver': 'Delivery partner',
  'customer': 'Customer',
};
String roleLabel(String? role) => roleLabels[role] ?? role ?? '';

const _workshopMoves = {'confirmed>in_process', 'picked_up>in_process', 'in_process>ready'};

/// May this role move an order from one status to another? The role's own moves and the ability behind the step.
bool canMove(String? role, String from, String to) {
  if (!storeRoles.contains(role)) return false;
  if (role == 'workshop_staff' && !_workshopMoves.contains('$from>$to')) return false;
  if (to == 'cancelled') return can(role, Cap.ordersCancel);
  if (const ['confirmed', 'pickup_scheduled', 'picked_up'].contains(to)) return can(role, Cap.ordersAccept);
  if (to == 'in_process' || (to == 'ready' && from == 'in_process')) return can(role, Cap.ordersProcess);
  return can(role, Cap.ordersHandover);
}
