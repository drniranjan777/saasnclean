# NClean marketplace — Phase 2: customer discovery & storefront (backend)

Date: 2026-12-10. Environment: local development only. Nothing deployed, nothing pushed,
live DB untouched. Builds on [MARKETPLACE-PHASE1.md](MARKETPLACE-PHASE1.md).

Phase 2 adds the **marketplace customer experience** at the API level: discovering and
ranking stores, a store storefront, search, store favourites, configurable ranking
weights, and **vendor-scoped vs global coupons**. Everything is additive — the existing
pincode→store checkout, the current app, and all existing (global) coupons keep working.

## 1. Safety & status

| Item | Status |
|---|---|
| Baseline before Phase 2 | 90/90 green |
| After Phase 2 | **102/102 green** (90 + 12 new marketplace tests) |
| Evidence | `docs/evidence/marketplace-phase2-tests-20261210.txt` |
| Migration | `033` applied cleanly; app boots; reversible `down` |
| Pre-change backups | Phase 1's `backups/*-20261210-145804.*` still apply (Phase 2 is additive on top) |

## 2. Database — migration `033` (additive only)

| Change | Detail |
|---|---|
| `locations` storefront fields | `latitude`, `longitude`, `service_radius_km`, `logo_url`, `banner_url`, `description`, `hours` (JSONB), `is_sponsored`, `sponsored_until`. |
| `promo_codes.vendor_id` | Nullable FK → vendors. **null = global NClean code**; set = vendor-funded coupon valid only at that vendor's stores. |
| `favorite_stores` (new) | `user_id`, `location_id`, unique together. Store favourites, separate from the existing item favourites. |
| `marketplace_settings` (new) | Single row holding `ranking_weights` (JSONB). Seeded with defaults, so weights are **configurable, not hard-coded**. |

Rollback: `down` drops the two new tables, `promo_codes.vendor_id` and the nine location
columns. No existing column is altered.

## 3. New customer APIs (`/api/v1/stores`)

| Endpoint | Purpose |
|---|---|
| `GET /stores/discover?lat&lng&limit` | Nearby active stores, ranked. Without lat/lng, all active stores ranked by rating & reliability. Excludes stores outside their service radius and stores of suspended/inactive vendors. |
| `GET /stores/search?q&lat&lng` | Stores by name / vendor / city, plus matching catalogue categories and services. Basic case-insensitive substring match. |
| `GET /stores/:id` | Storefront: branding, address, hours + open/closed, rating, catalogue categories, services, eligible offers (global + that vendor's), minimum order, favourite flag. |
| `GET /stores/favorites` | The signed-in customer's favourite stores. |
| `POST /stores/:id/favorite`, `DELETE /stores/:id/favorite` | Favourite / unfavourite a store. |

Discovery, search and storefront are public but personalise the `isFavorite` flag for a
signed-in customer (`optionalAuthenticate`).

## 4. Ranking (`services/store-discovery.service.js`)

A store's score combines, with the configurable weights:

- **Distance** — great-circle (haversine) distance, scored relative to the result set (nearer = higher). Neutral when the customer has no coordinates.
- **Rating** — **Bayesian-smoothed** average of visible reviews for orders at that store, so a store with few reviews is shrunk toward the platform mean. Computed from the *existing* item reviews joined to their orders — no review-schema change.
- **Reliability** — completed orders ÷ non-cancelled orders (neutral prior for new stores).
- **Sponsored boost** — added to a labelled sponsored store's score (placement is labelled; billing is a later phase).

Service radius and open/closed (from `hours`) are computed per store. Default weights:
distance 0.45, rating 0.30, reliability 0.25, sponsored boost 0.15, Bayesian prior 5
reviews.

## 5. Coupons: vendor-scoped vs global

- `promo_codes.vendor_id` null = global; set = vendor-funded.
- `calculatePromoDiscount` now takes the order's `vendorId` (the store's vendor) and
  refuses a vendor coupon at another vendor's store. Global coupons apply anywhere —
  so **existing coupons are unaffected**.
- Checkout (`booking.controller`) passes the store's vendor, enforcing this live without
  changing behaviour for the current all-global coupon set.
- `POST /promocodes/apply` accepts `storeId`/`vendorId` for store context.
- `GET /promocodes` lists global codes by default; a vendor's codes appear only when
  scoped with `?vendorId=`.
- Super admin can create a vendor-funded coupon by passing `vendorId` to
  `POST /admin/promos`.

## 6. New super-admin APIs

| Endpoint | Purpose |
|---|---|
| `GET /admin/marketplace/ranking-weights` | Current weights + defaults. |
| `PUT /admin/marketplace/ranking-weights` | Update weights (audit-logged). |
| `POST /admin/promos` (extended) | Optional `vendorId` → vendor-funded coupon. |

## 7. Files

**New:** `database/migrations/20240101000033-marketplace-discovery.js`,
`src/models/marketplace.model.js`, `src/services/store-discovery.service.js`,
`src/controllers/store.controller.js`, `src/controllers/marketplace-admin.controller.js`,
`src/routes/store.routes.js`, `tests/integration/marketplace.test.js`.

**Edited:** `src/models/location.model.js`, `src/models/promocode.model.js`,
`src/models/index.js`, `src/controllers/promocode.controller.js`,
`src/controllers/booking.controller.js`, `src/controllers/admin-manage.controller.js`,
`src/routes/admin.routes.js`, `src/routes/index.js`.

No changes to the Flutter apps, the admin React UI, the order workflow, payments, or the
existing pincode→store checkout.

## 8. Test evidence (12 new)

Discovery (nearby + radius + suspended-vendor exclusion; distance ranking); search (name
match + min-length); storefront (branding/hours/rating/categories/offers; 404 for a
suspended vendor); store favourites (add/list/remove + flags); vendor coupons (global
anywhere; vendor coupon only at its vendor; cross-vendor rejected; list scoping); ranking
weights read/update. Full run **102/102**.

## 9. Deliberately deferred → Phase 2b / later

- **Flutter customer UI** — the home discovery feed, store cards, storefront screen,
  search box with voice input, My Favourites, and the per-store cart screen. This phase
  delivered the backend they consume.
- **Per-store cart & "one store per cart" switch prompt** — tied to the live checkout and
  the app's cart screen; today the order already resolves to one serving store. Will land
  with the Flutter cart rework.
- **Voice search** (speech-to-text) and **typo tolerance beyond substring** (pg_trgm) — UI
  and a Postgres extension respectively.
- **Polygon service areas** — Phase 2 does radius + pincode; polygons are a later refinement.
- **Sponsored-placement billing/eligibility** — the flag and label exist; monetisation is
  a platform-finance (Phase 4) concern.
- **Store-level review schema** — ratings are aggregated from existing item reviews for
  now; a dedicated per-order store review can come with the reviews UI.

## 10. Acceptance gate

Phase 2 backend is complete and green with a full rollback path. Per the master prompt,
Phase 3 (vendor dashboard & unified POS, incl. the vendor-owner self-service surface from
Phase 1) should begin only after this phase is accepted.
