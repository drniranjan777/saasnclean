# NClean marketplace — Phase 2b: customer app UI

Date: 2026-12-10. App: `laundry-user-app` (Flutter 3.47 / Riverpod 3 / go_router / Dio).
Additive only — no existing screen, flow, route or model was removed, and the published
package id (`com.tallygen.customer`) is untouched. This is the Flutter front end for the
Phase 2 discovery backend (`/stores/*`).

## 1. Status

| | |
|---|---|
| `flutter analyze lib test` | **No issues found** |
| `flutter test` | **55/55 passing** (49 existing + 6 new) |
| Scope | New `marketplace` feature + one entry point on Home + 4 routes |
| Backend | Consumes the existing Phase 2 endpoints; no backend change |

## 2. What was built

A new feature module `lib/features/marketplace/` following the app's existing
data / presentation split, wired to the Phase 2 store APIs:

- **Discover** (`/stores`) — nearby stores ranked by the backend (distance, rating,
  reliability, sponsored). Uses `geolocator` to pass `lat/lng` when available and falls
  back gracefully to top-rated stores with a "turn on location" hint when it is not.
  Pull-to-refresh re-requests the location and the list.
- **Search** (`/stores/search`) — debounced (300 ms) search over store name / vendor /
  city, with matching catalogue categories and services shown as chips that refine the
  query. Honours the backend's 2-character minimum.
- **Storefront** (`/stores/:id`) — banner + logo, rating, open/closed, description,
  address, phone, minimum order, eligible offers (store vs global, tap to copy the code),
  a browse-services chip row, services offered, and opening hours. A sticky **"Order from
  this store"** button makes the store the customer's active store and returns Home.
- **Favourites** (`/stores/favorites`) — the customer's hearted stores, with an optimistic
  heart toggle shared across every list via a single `StoreFavoriteButton`.

### Integration with the existing single-store flow

The app already resolves a customer's store from their pincode (`ServiceArea`). Phase 2b
layers discovery on top without disturbing that: picking **Order from this store** writes a
`ServiceArea` built from the storefront (store id + pincode + minimum order), so the
existing catalogue, cart, pricing and checkout continue to work unchanged against the
chosen store. Browsing a category from a storefront sets the store first, then opens the
existing category screen. The Home screen gains one "Explore stores near you" card as the
entry point; nothing else on Home changed.

## 3. Files

**New** (`lib/features/marketplace/`):
- `data/store_models.dart` — `StoreCard`, `Storefront`, `StoreCategory`, `StoreService`,
  `StoreOffer`, `StoreHours`, `StoreSearchResults` (+ `Storefront.toServiceArea()`).
- `data/store_repository.dart` — `StoreRepository` (discover / search / storefront /
  favourites / optional device location) and the Riverpod providers
  (`nearbyStoresProvider`, `storeSearchProvider`, `storefrontProvider`,
  `favoriteStoresProvider`, `deviceOriginProvider`) + `toggleStoreFavorite`.
- `presentation/discover_screen.dart`, `store_search_screen.dart`,
  `storefront_screen.dart`, `store_favorites_screen.dart`,
  `presentation/widgets/store_card.dart` (`StoreCardTile`, `StoreThumb`, `RatingPill`,
  `StoreFavoriteButton`).

**Edited:**
- `lib/core/router/app_router.dart` — `/stores`, `/stores/search`, `/stores/favorites`,
  `/stores/:id` (static sub-paths declared before `:id`).
- `lib/features/home/presentation/home_screen.dart` — the "Explore stores near you" entry
  card.

**Tests:** `test/marketplace_test.dart` — model parsing (card, storefront, hours, offers,
service-area build, search grouping) and widget render (discover list, storefront details
/ offers / order action).

## 4. Conventions followed

Reused the app's `ApiException`, `unwrap`, `publicRequest`, `AsyncView` / `EmptyState` /
`ErrorState`, `AppColors` / theme, `mediaUrl`, `cached_network_image`, and the existing
`geolocator` permission pattern. Discovery, search and storefront are sent as public
requests (no token required), matching the backend's `optionalAuthenticate`; favourites use
the authenticated client.

## 5. Deliberately deferred

- **Per-store cart enforcement** — the cart stays single-store via `ServiceArea`; a true
  multi-store cart with switch-store prompts is a later step.
- **Map view / polygon service areas / voice search** — list-based discovery only for now.
- **In-storefront item browsing without leaving the page** — currently routes into the
  existing category screen after selecting the store.
- **Localised open/closed countdown and richer hours** — basic open/closed + weekly hours
  only.

## 6. Acceptance gate

Phase 2b (customer marketplace UI) is complete: analyzer clean, 55/55 tests green, additive
and backward-compatible, published package id untouched. Ready for review on a device /
emulator against a running backend.
