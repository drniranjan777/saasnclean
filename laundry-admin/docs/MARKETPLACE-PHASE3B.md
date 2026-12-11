# NClean marketplace — Phase 3b: vendor dashboard UI

Date: 2026-12-10. App: `laundry-admin` (React 18 / Vite / react-router 6 / Tailwind /
recharts). Additive only — no existing admin page, route, or the admin/manager experience
was changed. Drives the Phase 3 `/vendor` API and the Phase 4 vendor finance endpoints.

## 1. Status

| | |
|---|---|
| `npm run build` | **Builds clean** (713 modules) |
| Live smoke test | **Passed** — logged in as a vendor against the running backend and walked Dashboard → Orders → Finance → Promotions (create) → Stores |
| Bug found & fixed | Stale `admin_location_id` from a prior admin session leaked into vendor requests → fixed in `VendorLayout` |
| Scope | New `/vendor/*` portal (own layout + 7 pages) for the `vendor` role only |

## 2. What was built

A dedicated **merchant portal** for the `vendor` role, separate from the operations panel.
Vendors sign in through the same login and are routed to `/vendor`; admins and managers keep
the existing panel exactly as before. Every call uses the vendor-scoped `/vendor` API.

- **Dashboard** — KPI cards (total / active / today orders, paid revenue, refunds), an
  "orders by status" bar chart (recharts), and a balance snapshot linking to Finance.
- **Orders** — vendor-scoped list with server-supported filters (search, payment status,
  channel, date) and pagination, status + payment badges, and an order **detail** page
  (customer, fulfilment, line items, bill totals) — read-only.
- **Finance & Payouts** — balance tiles (available / pending / reserved / paid), commission
  %, a **request-payout** form (owner), and payout history with status badges. Copy makes
  the gating explicit: requests are reviewed and approved by the platform; no money moves
  from the UI.
- **Promotions** — list, create and edit vendor-funded coupons (modal), with an active
  toggle. The API forces every coupon to this vendor.
- **Stores** — cards per branch (address, active state, order/driver/pincode counts), with
  **create and edit** (basics + code/prefix, address & contact, storefront & discovery —
  description, logo/banner, lat/long, service radius — and a weekly opening-hours grid).
- **Staff** — branch managers across the vendor's stores, with **add and edit** (name,
  email, phone, password/reset, active toggle, and moving a manager between stores). Each
  row shows which store the manager belongs to.

### Integration & isolation

- Role routing in `App.jsx`: `VendorArea` keeps non-vendors out of `/vendor`; `AdminArea`
  redirects vendors away from the ops panel; login sends vendors to `/vendor`.
- `VendorLayout` is its own shell (nav, store switcher, logout) and does **not** use the
  admin `LocationContext`, so no admin-only endpoints are called for a vendor.
- The store switcher narrows every page to one branch via the existing `X-Location-Id`
  header, reusing the backend's `locationFilter`.

## 3. Bug caught by the live test (and fixed)

On first load the vendor dashboard showed zeros although the API returned data. Cause: a
`admin_location_id` left in `localStorage` by an earlier admin session on the same origin
was sent as `X-Location-Id` on vendor requests, scoping them to a store that isn't the
vendor's. Fix: `VendorLayout` now reconciles the stored store id against the vendor's own
stores on load and clears it if it doesn't belong to them. Verified: after the fix the
dashboard shows the correct totals (4 orders, ₹1340, status chart) for the demo vendor.

## 4. Files

**New:**
- `src/api/vendor.js` — the `/vendor` endpoint wrapper.
- `src/layouts/VendorLayout.jsx` — merchant portal shell + store switcher.
- `src/pages/vendor/VendorDashboardPage.jsx`, `VendorOrdersPage.jsx`,
  `VendorOrderDetailPage.jsx`, `VendorFinancePage.jsx`, `VendorPromosPage.jsx`,
  `VendorStoresPage.jsx` (+ store editor modal), `VendorStaffPage.jsx` (+ manager editor
  modal).

**Edited:**
- `src/App.jsx` — `VendorArea` / `AdminArea` guards and the `/vendor/*` route tree.
- `src/pages/LoginPage.jsx` — route vendors to `/vendor` after login.

Reused the shared utilities unchanged: `statusLabel`/`statusBadge`/`paymentBadge`/`rupees`/
`formatDateTime` (`utils/orderStatus`), `errMsg` (`utils/billing`), the axios client and its
`X-Location-Id` convention, and react-hot-toast.

## 5. Verification

Smoke-tested in a browser against the live backend with a throwaway demo vendor (seeded,
then fully removed; DB restored to vendors=1): login redirect, dashboard KPIs + chart,
orders list with correct badges, finance balance + gated payout, **promotion created
end-to-end** (POST succeeded, toast + row), and the stores page. All demo data (vendor,
owner, stores, orders, the test coupon) was cleaned up afterwards.

## 6. Store & staff editors (added)

Vendors (owner role) can now manage their own branches and managers from the portal, against
the owner-only `/vendor` endpoints:

- **Stores** — `POST /vendor/stores` and `PUT /vendor/stores/:id`. The editor covers the full
  store setup used for marketplace discovery: name, code & invoice prefix (code required and
  validated on create; immutable fields left untouched on edit unless changed), address &
  contact, GSTIN, storefront description, logo/banner URLs, geo (lat/long + service radius),
  active flag, and a 7-day opening-hours grid (blank open/close = closed that day).
- **Staff** — `POST /vendor/stores/:id/managers` (create) and `PUT /vendor/staff/:id` (edit:
  rename, change contact, reset password, (de)activate, or move to another of the vendor's
  stores). Validation mirrors the backend (password ≥ 8; name/email/phone required).

Verified live: created a second store (DIND), renamed it (the switcher, the manager store
picker, and the staff table all reflected the new name), created a manager under it, then
toggled that manager inactive — each step round-tripped through the API and reloaded.

## 7. Deliberately deferred

- **Order actions from the vendor view** (status changes, invoices) — read-only for now;
  the ops panel still handles workflow. The unified, tenant-scoped POS for vendors remains a
  later step.
- **Per-store catalogue pricing & time-slots** — the `/vendor` API exposes these
  (`GET/PUT /vendor/stores/:id/prices` and `/time-slots`); the store editor handles profile
  and hours, not price overrides yet.
- **Settlement/ledger drill-down** for vendors — balances and payout history are shown;
  per-order settlement lines are an admin-side view for now.

## 8. Acceptance gate

Phase 3b (vendor dashboard UI) is complete: builds clean, live-verified against the backend,
additive and isolated from the admin/manager experience, with one real bug found and fixed
during verification.
