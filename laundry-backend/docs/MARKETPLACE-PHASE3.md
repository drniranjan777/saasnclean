# NClean marketplace — Phase 3: vendor dashboard (self-service API)

Date: 2026-12-10. Environment: local development only. Nothing deployed, nothing pushed,
live DB untouched. Builds on [MARKETPLACE-PHASE1.md](MARKETPLACE-PHASE1.md) and
[MARKETPLACE-PHASE2.md](MARKETPLACE-PHASE2.md).

Phase 3 activates the **vendor-owner self-service surface** that Phase 1 set up: a
vendor-scoped `/api/v1/vendor` API where a vendor owner (and their branch managers)
manage **only their own** stores, orders, catalogue pricing, promotions and staff. Every
handler is enforced to the caller's tenant; cross-vendor access and owner-only writes are
refused.

## 1. Status

| Item | Status |
|---|---|
| Baseline before Phase 3 | 102/102 green |
| After Phase 3 | **114/114 green** (102 + 12 new vendor-dashboard tests) |
| Evidence | `docs/evidence/marketplace-phase3-tests-20261210.txt` |
| Schema | **No migration** — reuses Phase 1/2 columns |
| App boot | Loads clean |

## 2. New vendor API (`/api/v1/vendor`)

Open to roles `vendor` (owner) and `manager` (branch staff). Reads are available to both;
writes marked **owner-only** require the `vendor` role. Scoping: a vendor owner is limited
to their vendor; a branch manager is further limited to their own store.

| Endpoint | Purpose |
|---|---|
| `GET /vendor/me` | Acting vendor, role, and (manager) store. |
| `GET /vendor/dashboard` | Vendor-scoped KPIs: total/today/pending orders, paid revenue, refunds, counts by status. |
| `GET /vendor/orders`, `GET /vendor/orders/:id`, `GET /vendor/orders/status-counts` | Vendor-scoped order list, detail (404 for another vendor's order) and status tab counts. |
| `GET /vendor/stores` | The vendor's stores (a manager sees only their own). |
| `POST /vendor/stores` *(owner)* | Add a branch under this vendor. |
| `PUT /vendor/stores/:id` *(owner)* | Store setup: name, address, **hours, logo/banner, description, coordinates, service radius**, GSTIN, active. |
| `GET/PUT /vendor/stores/:id/prices` *(PUT owner)* | Per-store catalogue price overrides. |
| `GET/PUT /vendor/stores/:id/time-slots` *(PUT owner)* | Per-store pickup slot capacity. |
| `GET /vendor/staff` | Branch managers in this vendor (a manager sees only themselves). |
| `POST /vendor/stores/:id/managers` *(owner)* | Create a branch manager (tagged to the vendor). |
| `PUT /vendor/staff/:id` *(owner)* | Edit / move / (de)activate a manager, within this vendor. |
| `GET /vendor/promos`, `POST /vendor/promos` *(owner)*, `PUT /vendor/promos/:id` *(owner)* | Vendor-funded coupons; `vendorId` is always forced to the caller's vendor; a global/other-vendor coupon cannot be edited. |

The order, store, price, slot and manager handlers **reuse the scoped controllers from
Phase 1** (`location-admin`, `order-workflow`, `booking-filters`), so there is one source
of truth for tenant isolation.

## 3. Reinforced tenant isolation

- `location-admin.createManager` / `updateManager` now set and check `vendor_id`, so a
  branch manager always belongs to their store's vendor and an owner can only manage staff
  in their own vendor (moving a manager to another vendor's store is refused).
- Store setup fields added to `locationInput` (coordinates, radius, logo/banner,
  description, hours), shared by the admin and vendor update paths.
- The vendor dashboard/orders use the same `staffOrderFilters` where-clause (store +
  vendor) as the admin lists, so a vendor can never see another tenant's orders.

## 4. Files

**New:** `src/controllers/vendor.controller.js`, `src/routes/vendor.routes.js`,
`tests/integration/vendor-dashboard.test.js`.

**Edited:** `src/controllers/location-admin.controller.js` (store-setup fields + manager
vendor scoping), `src/routes/index.js` (mount `/vendor`).

No changes to the Flutter apps, the admin React UI, payments, the order workflow, or the
existing checkout.

## 5. Test evidence (12 new)

Vendor context; dashboard KPIs scoped (2 of the 3 orders, only the paid one's revenue);
orders list/detail scoped (another vendor's order 404s); stores list scoped; store setup
persists hours/branding/coordinates; cross-vendor store update & price read refused (403);
promotions create/list/update with `vendorId` forced, and global/other-vendor coupon edit
refused; staff creation tagged to the vendor, cross-vendor staff creation refused; a
branch manager sees only their store and themselves and cannot create promotions. Full run
**114/114**.

## 6. Deliberately deferred

- **Unified POS (Phase 3b)** — the offline-counter + online-order POS already exists for
  admins/managers (`pos.controller`, receiving, garments, invoices). Making it reachable
  and tenant-scoped for a vendor login is a focused follow-up; it was kept out of this
  phase because it touches the receiving/garment/invoice chain.
- **Vendor dashboard React UI** — this phase delivered the API the dashboard consumes.
- **Finance: settlements, withdrawals, commission payouts, Razorpay Route** — these are
  **Phase 4 (super admin & financial platform)** per the master prompt.
- **Invoices/reports export for vendors** — read endpoints exist for admin; vendor-scoped
  exports land with the POS/finance work.

## 7. Acceptance gate

Phase 3 (vendor self-service API) is complete and green. Phase 3b (unified POS for
vendors) or Phase 4 (financial platform: commission, ledger, settlements, Razorpay Route)
should begin only after this phase is accepted.
