import api from './axios';

// Super-admin (platform owner) API client. Endpoints live under /admin/platform and are
// guarded server-side by authorize('super_admin'). Grows with each SA phase.
export const platformApi = {
  overview: () => api.get('/admin/platform/overview').then((r) => r.data),

  // Vendors (tenants)
  listVendors: () => api.get('/admin/platform/vendors').then((r) => r.data),
  getVendor: (id) => api.get(`/admin/platform/vendors/${id}`).then((r) => r.data),
  createVendor: (body) => api.post('/admin/platform/vendors', body).then((r) => r.data),
  updateVendor: (id, body) => api.put(`/admin/platform/vendors/${id}`, body).then((r) => r.data),
  approveVendor: (id) => api.post(`/admin/platform/vendors/${id}/approve`).then((r) => r.data),
  suspendVendor: (id) => api.post(`/admin/platform/vendors/${id}/suspend`).then((r) => r.data),
  reactivateVendor: (id) => api.post(`/admin/platform/vendors/${id}/reactivate`).then((r) => r.data),
  resetVendorOwner: (id) => api.post(`/admin/platform/vendors/${id}/owner/reset`).then((r) => r.data),
  assignPlan: (id, body) => api.post(`/admin/platform/vendors/${id}/plan`, body).then((r) => r.data),

  // SaaS subscription plans
  listPlans: () => api.get('/admin/platform/plans').then((r) => r.data),
  createPlan: (body) => api.post('/admin/platform/plans', body).then((r) => r.data),
  updatePlan: (id, body) => api.put(`/admin/platform/plans/${id}`, body).then((r) => r.data),

  // Finance & payouts (reuse /admin/finance/*, which super_admin passes; new ones under /platform)
  financeSettings: () => api.get('/admin/finance/settings').then((r) => r.data),
  withdrawals: (params) => api.get('/admin/finance/withdrawals', { params }).then((r) => r.data),
  approveWithdrawal: (id) => api.post(`/admin/finance/withdrawals/${id}/approve`).then((r) => r.data),
  rejectWithdrawal: (id, reason) => api.post(`/admin/finance/withdrawals/${id}/reject`, { reason }).then((r) => r.data),
  markWithdrawalPaid: (id, reference) => api.post(`/admin/finance/withdrawals/${id}/mark-paid`, { reference }).then((r) => r.data),
  failWithdrawal: (id, reason) => api.post(`/admin/finance/withdrawals/${id}/fail`, { reason }).then((r) => r.data),
  settlements: (params) => api.get('/admin/finance/settlements', { params }).then((r) => r.data),
  runSettlement: () => api.post('/admin/finance/settlements/run').then((r) => r.data),
  releaseSettlements: () => api.post('/admin/finance/settlements/release').then((r) => r.data),
  transactions: (params) => api.get('/admin/platform/finance/transactions', { params }).then((r) => r.data),
  runPayoutCycle: (cadence) => api.post('/admin/platform/finance/run-payout-cycle', cadence ? { cadence } : {}).then((r) => r.data),

  // Platform offers
  listOffers: (params) => api.get('/admin/platform/offers', { params }).then((r) => r.data),
  createOffer: (body) => api.post('/admin/platform/offers', body).then((r) => r.data),
  updateOffer: (id, body) => api.put(`/admin/platform/offers/${id}`, body).then((r) => r.data),

  // Reports & dashboard
  reportOverview: () => api.get('/admin/platform/reports/overview').then((r) => r.data),
  vendorReport: (params) => api.get('/admin/platform/reports/vendors', { params }).then((r) => r.data),
};

export const WITHDRAWAL_STATUS = {
  reserved: 'bg-amber-100 text-amber-700',
  approved: 'bg-blue-100 text-blue-700',
  paid: 'bg-green-100 text-green-700',
  rejected: 'bg-gray-100 text-gray-500',
  failed: 'bg-red-100 text-red-700',
  reversed: 'bg-purple-100 text-purple-700',
};

// Limit keys a plan caps (null = unlimited). Mirrors backend LIMIT_KEYS.
export const LIMIT_KEYS = [
  { key: 'maxStores', label: 'Stores' },
  { key: 'maxStaff', label: 'Staff' },
  { key: 'maxPromos', label: 'Promos' },
  { key: 'maxOrdersPerMonth', label: 'Orders / month' },
];

// Platform finance works in integer paise (see backend finance.model.js). Render with inr().
export const inr = (paise) =>
  `₹${((Number(paise) || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

// Status → Tailwind badge classes.
export const vendorStatusBadge = (status) => ({
  active: 'bg-green-100 text-green-700',
  pending: 'bg-amber-100 text-amber-800',
  suspended: 'bg-red-100 text-red-700',
}[status] || 'bg-gray-100 text-gray-600');

export default platformApi;
