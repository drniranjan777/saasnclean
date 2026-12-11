const { sendError } = require('../utils/response');

// Role hierarchy. A user's role "grants" itself plus every role it outranks, so a
// higher role satisfies a check written for a lower one. This keeps every existing
// authorize('admin') / authorize('admin','manager') gate working unchanged once the
// platform owner becomes super_admin: super_admin grants admin and manager too.
//
//   super_admin  (platform owner: all vendors, SaaS plans, platform finance)
//     └─ admin   (platform / NClean operations)
//          └─ manager (one branch/location)
//
// vendor, driver and customer are separate portals, not part of this chain.
const GRANTS = {
  super_admin: ['super_admin', 'admin', 'manager'],
  admin: ['admin', 'manager'],
  manager: ['manager'],
  vendor: ['vendor'],
  driver: ['driver'],
  customer: ['customer'],
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 401, 'Authentication required');
    }
    const granted = GRANTS[req.user.role] || [req.user.role];
    if (!roles.some((role) => granted.includes(role))) {
      return sendError(res, 403, 'You do not have permission to perform this action');
    }
    next();
  };
};

module.exports = { authorize };
