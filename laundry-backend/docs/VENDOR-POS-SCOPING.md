# Unified POS — vendor (tenant) scoping

Date: 2026-12-10. Lets a **vendor owner and their branch managers run the counter POS**, bounded to
their own vendor's stores, by reusing the existing POS controller under the vendor API. Additive and
reversible: the admin/manager POS at `/admin/pos` is unchanged.

## What changed

The POS already stamped every order with the correct `vendor_id` (derived from the store's location on
save), but it was reachable only by `admin` and `manager` roles under `/admin/*`. Now the same controller
is also mounted under the vendor API, scoped so a vendor can bill and read **only their own stores**.

### Backend

- **`utils/location-scope.js`** is now tenant-aware. When `req.scope.locationIds` is present (an array of the
  store ids the caller may act on), it bounds the three helpers:
  - `scopedLocationId` — a chosen `X-Location-Id` is honoured only if it is one of the caller's stores.
  - `locationFilter` — with no single store picked, filters to `locationId IN (caller's stores)` instead of all.
  - `canAccessLocation` — the location must be one of the caller's stores.
  When `req.scope` is absent (the admin area today) behaviour is exactly as before, so nothing else changes.
- **`middlewares/scope.middleware.js`** (`attachLocationScope`) computes `req.scope.locationIds`:
  - vendor owner → every active store of their vendor;
  - branch manager → only their own store;
  - unscoped platform admin → `null` (unbounded).
  It uses `scopedVendorId` from `utils/vendor-scope.js`, so a vendor/manager cannot widen past their own vendor.
- **`routes/vendor.routes.js`** mounts the POS endpoints behind the vendor auth (`vendor` + `manager`) and
  `attachLocationScope`:
  `POST /vendor/pos/create-order`, `GET /vendor/pos/orders`, `GET /vendor/pos/stats`,
  `GET /vendor/pos/orders/:id`, `PATCH /vendor/pos/orders/:id/barcode-printed`, `POST /vendor/pos/scan-barcode`.
- **`controllers/pos.controller.js`** — `createOfflineOrder` now rejects a bill for a store the caller may not
  access (`canAccessLocation` → 403). This is the tenant boundary and is a no-op for an unscoped admin.

### Frontend (`laundry-admin`)

- **`pages/vendor/VendorPosPage.jsx`** — a counter page in the vendor portal with two tabs:
  - **New bill** — store picker (the vendor's own stores), catalogue with store-specific prices
    (`/categories` + `/categories/:id/items`, public), a bill (item lines with qty/price, discount, payment
    method), create, and a confirmation screen with invoice/tag print links. GST and rounding are computed
    server-side and shown on the result.
  - **Orders** — stat cards (counter orders, today, paid revenue, pending) from `/vendor/pos/stats`, and a
    searchable, status-filterable, paginated table from `/vendor/pos/orders` (order/invoice no., store,
    customer, status + payment badges, total, time). Scoped to the vendor's own stores.
- `api/vendor.js` — `posCreate` / `posOrders` / `posStats` / `posOrder`.
- `App.jsx` + `layouts/VendorLayout.jsx` — the `/vendor/pos` route and a "Counter (POS)" nav item.

The advanced admin POS features (barcode scanning, per-garment individual pricing, keyboard shortcuts) stay
in the admin POS for now; the vendor page covers standard counter billing. The admin `PosPage` was not reused
because it is bound to the admin `LocationContext` and three admin-only endpoints.

## Verification (this change)

- Unit tests (throwaway) on the tenant-aware scope helpers: a vendor scoped to [A,B] may pick A, is refused C,
  and with no pick filters to `IN (A,B)`; a manager is locked to their own store (header ignored); an unscoped
  admin is unchanged (any store, no filter). All pass.
- Live API boundary test with two seeded vendors (V1 owner, V2 rival): billing V1's own store → **201** (order
  created, `vendor_id = V1` verified in the DB); billing V2's store → **403** "That store belongs to another
  vendor"; `GET /vendor/pos/orders` → only V1's order.
- Live UI end-to-end: logged in as the vendor owner, opened Counter (POS), added items, created an order →
  invoice `DMG…-00002` for **₹177** (₹150 + 18% GST), paid in full, with invoice/tag print links. Store-prefixed
  invoice numbering confirmed.
- `laundry-admin` build clean. All demo data (two vendors, stores, owner, POS orders and their invoice/ledger
  children) removed afterwards; DB restored.

## Notes / deferred

- The vendor POS store picker also sets the shared `X-Location-Id` (store switcher) so the header and the
  billed store agree; `create-order` additionally sends `locationId` in the body.
- Not yet: per-garment individual pricing and barcode scan from the vendor page (these stay in the admin POS).
