# NClean marketplace — Phase 1: vendor/tenant foundation

Date: 2026-12-10. Environment: local development only (backend, dev database `laundry_db`).
Nothing was deployed to production, and nothing was pushed to GitHub.

This is the first phase of converting NClean from a single-business, multi-branch app
into a multi-vendor marketplace. It is **additive and backward-compatible**: the data
model gains a *vendor* (tenant) layer above the existing *location* (store/branch), and
every existing store, order and staff account is mapped to one default vendor. The
customer app, partner app and current admin panel behave exactly as before.

See [ENHANCEMENT-AUDIT.md](ENHANCEMENT-AUDIT.md) for the full pre-marketplace audit.

## 1. Safety

| Item | Status |
|---|---|
| Source snapshot (pre-change) | `backups/source-20261210-145804.tgz` |
| Database backup (pre-change) | `backups/db-laundry_db-20261210-145804.dump` (`pg_dump -Fc`) |
| Baseline before changes | Backend suite green: **79/79** |
| After Phase 1 | Backend suite green: **90/90** (79 existing + 11 new vendor tests) |
| Production / live DB | Not touched |

Restore the database with `pg_restore --clean -d laundry_db backups/db-laundry_db-20261210-145804.dump`.

## 2. What a "vendor" is

A **vendor** is a tenant: the business that owns one or more **stores** (the existing
`locations`), their staff and their orders. The platform itself is modelled as the
**default vendor** (`code = NCLEAN`); all pre-marketplace data belongs to it. So the
current single-business setup is simply *one vendor among many* from now on — no data
was moved or reshaped, only tagged.

Ownership hierarchy after Phase 1:

```
Vendor (NEW, tenant)
  └── Location (existing store/branch)
        └── Booking (existing order)        ← also tagged with vendor_id directly, for fast reporting
  └── User (staff: vendor owner / manager / driver)
```

Catalogue (categories, items, services) is **still global** in Phase 1 — making it
vendor-scoped is Phase 2/3 work, deferred deliberately so the customer app's catalogue
is untouched.

## 3. Database changes — migration `032` (additive only)

File: `database/migrations/20240101000032-create-vendors.js`

| Change | Detail |
|---|---|
| `vendors` table | id, name, unique `code`, legal_name, email, phone, `status` (active/pending/suspended), `commission_percent`, is_active, sort_order. |
| `locations.vendor_id` | Nullable FK → vendors (`ON DELETE RESTRICT`), indexed. |
| `users.vendor_id` | Nullable FK → vendors (`ON DELETE SET NULL`), indexed. |
| `bookings.vendor_id` | Nullable FK → vendors (`ON DELETE SET NULL`), indexed. |
| `users.role` enum | Added value `vendor` (vendor owner). Platform admin stays `admin`; branch staff stay `manager`. |
| Default vendor | Inserted as `NClean` / `NCLEAN`, taking name & contact from GST settings when present. |
| Backfill | All `locations` → default vendor; all `bookings` → their store's vendor; all `manager`/`driver` users → default vendor. |

Columns are **nullable** on purpose (matching the location rollout in migration 021), so
existing code and tests that create rows without a vendor keep working. The ORM fills in
the vendor automatically (section 5).

**Backfill verified on the dev DB:** 1 vendor (NClean, active); 1/1 locations tagged;
18/18 orders tagged; 0 orders with a store but no vendor; 3 drivers tagged.

Rollback: migration `down` drops `bookings.vendor_id`, `users.vendor_id`,
`locations.vendor_id`, the `vendors` table and its status enum type, and switches off any
`vendor`-role accounts (Postgres cannot drop an enum value). Restoring the pre-change dump
is the complete rollback.

## 4. Scoping model (how tenant isolation is enforced)

A new `src/utils/vendor-scope.js` mirrors the existing `location-scope.js`:

- **Vendor owner (`vendor`) / branch manager (`manager`)** are locked to their own
  `vendor_id` and cannot widen it.
- **Platform admin (`admin`)** sees every vendor, and may narrow to one with the
  `X-Vendor-Id` request header — the super-admin **vendor switcher**. No header = all
  vendors, which is exactly what the current admin panel sends, so its behaviour is
  unchanged.

Applied in Phase 1 to the ownership-defining surfaces:

- `GET /admin/locations` — filtered by the picked/owned vendor.
- Staff order lists & counts (`utils/booking-filters.js`) — filtered by vendor as well as store.
- Store mutations (`update`, `delete`, managers, per-store prices, slot capacity, move
  order) — a cross-vendor request is refused with **403**.
- New store creation — attached to the chosen vendor (`vendorId` in the body, or the
  `X-Vendor-Id` switcher), falling back to the default vendor.

## 5. ORM guarantees (so nothing is ever tenant-less)

In `src/models/index.js`:

- **Location `beforeValidate`** — a store saved without a vendor gets the default vendor.
- **Booking `beforeSave`** — an order without a vendor inherits it from its store
  (defensive: a lookup failure never blocks the save).

`src/models/vendor.model.js` caches the default vendor's id after first lookup.

## 6. New super-admin capability — vendor onboarding

`src/controllers/vendor-admin.controller.js`, wired under the admin-only section of
`admin.routes.js`:

- `GET /api/v1/admin/vendors` — all vendors with store/order/staff counts.
- `POST /api/v1/admin/vendors` — onboard a vendor (name, unique code, status, commission).
- `PUT /api/v1/admin/vendors/:id` — edit, activate/deactivate, suspend, set commission.

The reserved `NCLEAN` code and duplicate codes are rejected. Changes are written to the
existing admin audit log.

## 7. Login now carries vendor context

`POST /api/v1/admin/login` accepts the `vendor` role, blocks login when the vendor is
suspended/inactive, and returns a `vendor: { id, name, code, status }` field (null for a
platform admin). This is the hook the admin UI will use to show the acting vendor and the
super-admin vendor switcher.

## 8. Files changed

**New**
- `database/migrations/20240101000032-create-vendors.js`
- `src/models/vendor.model.js`
- `src/utils/vendor-scope.js`
- `src/controllers/vendor-admin.controller.js`
- `tests/integration/vendor.test.js`

**Edited**
- `src/models/index.js` (associations + hooks + export)
- `src/models/user.model.js` (`vendor_id`, `vendor` role)
- `src/models/location.model.js` (`vendor_id`)
- `src/models/booking.model.js` (`vendor_id`)
- `src/middlewares/auth.middleware.js` (carry `vendorId`; guard `vendor` role)
- `src/utils/booking-filters.js` (vendor filter)
- `src/controllers/location-admin.controller.js` (vendor scope + cross-vendor guards)
- `src/controllers/admin.controller.js` (login: vendor role + context)
- `src/routes/admin.routes.js` (vendor routes)

No changes to the customer app, partner app, admin React UI, catalogue, payments, or the
order workflow.

## 9. Test evidence

`tests/integration/vendor.test.js` (11 tests, self-cleaning) covers: backfill integrity;
vendor create/list/update; reserved + duplicate code rejection; store→vendor ownership;
the default-vendor and order-vendor ORM hooks; the `X-Vendor-Id` filter; and the
cross-vendor write guard (403). Full run: **90/90** — see
`docs/evidence/marketplace-phase1-tests-20261210.txt`.

## 10. Deliberately deferred (not in Phase 1)

- **Vendor-owner self-service UI** — a `vendor`-role login reaching a fully vendor-scoped
  admin surface (dashboard, finance, catalogue, POS). The role, model and login context
  exist; wiring every admin endpoint for a vendor login is **Phase 3 (vendor dashboard)**.
- **Vendor-scoped catalogue** — categories/items/services per vendor (Phase 2/3).
- **Commission, settlements, Razorpay Route, vendor SaaS billing** — **Phase 4**.
- **Marketplace discovery / ranking / per-vendor carts & coupons** in the customer app — **Phase 2**.
- **OTP provider switch** (Twilio Verify → YourBulkSMS + DLT) — scheduled in the partner/security phase.

## 11. Acceptance gate

Phase 1 is complete and green on the dev database, with a full rollback path. Per the
master prompt, Phase 2 should begin only after this phase is accepted.
