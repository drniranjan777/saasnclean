# N Clean Laundry enhancement: deliverables report

Date: 2026-12-08. Environment: local development only (backend on port 5002, admin on port 5173, dev database `laundry_db`). Nothing was deployed to production, and nothing was pushed to GitHub.

**How to read the status column**

| Status | Meaning |
|---|---|
| **Tested** | Implemented and covered by the automated backend suite (`npx jest`: 78/78 pass). |
| **Verified** | Implemented and exercised by hand in a browser against the dev backend and database. |
| **Built** | Implemented; compiles and passes static analysis, but not exercised end to end. |
| **Pending** | Not done in this release (reason given). |
| **Blocked** | Cannot be finished without something only the business can provide (credentials, hardware, approval). |

---

## 1. Existing software audit report

See [ENHANCEMENT-AUDIT.md](ENHANCEMENT-AUDIT.md). It covers:
- stack and current state
- gaps G1 to G10
- decisions D1 to D10
- the database and API plan
- risks and the test plan

The pre-change backups are:
- **Source:** `backups/source-20261208-144406.tgz`
- **Database:** `backups/db-laundry_db-20261208-144406.dump`

## 2. Root cause analysis (online invoices)

Only the POS created invoices: `pos.controller.createOfflineOrder` was the one place that assigned an invoice number. App orders (confirm, and payment verification) and bulk pickups (billing after counting) never did. The admin panel could also print only from the POS screen right after a sale.

**Fix:** one idempotent invoice service (`invoice.service.issueInvoice`).
- It locks the booking row, and a partial unique index allows one issued invoice per order.
- It is called when an order's price becomes final:
  - an app order is confirmed (wallet or COD), or its card/UPI payment is verified
  - a pickup is billed
  - garment pricing is finalized
- Staff can also press **Generate invoice**.
- Corrections cancel the invoice and issue a new revision with a new number.

**Backfill on dev:** 18 orders without invoices received them, leaving 0 missing ([evidence](evidence/invoice-backfill-20261208.txt)). Backfilled invoices carry the date they were issued, not the order date.

## 3. Completed feature summary

| Area | What was delivered | Status |
|---|---|---|
| Online invoice generation | Automatic and idempotent; manual generate; missing-invoice recovery; cancel and re-issue as a revision | Tested, Verified |
| Service master | Wash & Iron (called Laundry before migration 040), Wash & Fold, Dry Cleaning and Steam Ironing (editable); default service; per-item service prices; deleting a used service deactivates it | Tested, Verified |
| Pickup app | Garment list with service per garment, +/− counts, remarks and total; no prices for the partner; count-only mode for bags | Verified (web build) |
| Branch receiving | Counts against the pickup; condition; reason required for any difference; extra pieces; manager/admin approval of differences; history | Tested, Verified |
| Individual garment pricing | One row per garment; price, discount and extra charges; clone, duplicate, split and remove (with reason); status per garment; bill preview; finalize then invoice | Tested, Verified |
| POS | Standard and "price each piece" modes; clone/remove per piece; advance payment (Pay Later); idempotency key against double submit; invoice and tags after the sale | Tested, Verified |
| Garment tags | Unique tag per garment (`NCL-<store>-<order>-<seq>`); Code 128 barcode; 40×25, 50×25, 50×30 mm and A4 sheet; reprint with reason, logged; scan/lookup by tag; status history | Tested, Verified |
| Invoice templates | A4, A5, 80 mm and 58 mm; signed 30-minute print links; Print / Save as PDF; Share | Tested, Verified |
| Invoice & Printing settings | Global settings plus per-store overrides; logo, signature and seal uploads; live preview; test print; restore defaults; managers limited to their store's fields | Verified |
| Payments ledger | Partial payments; history; balance due and credit; refund to wallet; delivery collection by cash or UPI (with reference) | Tested, Verified |
| Razorpay | Keys in Integrations (secrets encrypted); test and live modes, where live needs a passing test; webhook with raw-body signature check, duplicate detection, partial capture and refunds | Tested (signed test webhooks); live **Blocked** |
| Twilio Verify OTP | REST integration; OTP stored only as an HMAC hash; 4 digits; production returns 503 when no provider is set; rate limits | Tested (provider stubbed); real SMS **Blocked** |
| RBAC | Admin-only: services, integrations, backfill, refunds. Managers are scoped to their own store on every new endpoint | Tested (TC11) |
| Customer app | "View invoice" on the order detail; Paid and Balance due rows; "Part paid" label | Verified (web build): "View invoice" opened INV-00009 |

## 4. Modified files list

Compared with the pre-change source snapshot: 30 files added, 33 changed, 0 removed. No npm or pub dependencies were added (`package.json` and `pubspec.yaml` are unchanged in all four projects).

**Backend: added**
- `database/migrations/20240101000030-garments-invoices-payments.js`
- `database/migrations/20240101000031-otp-hash-column.js`
- Controllers:
  - `src/controllers/billing.controller.js`
  - `src/controllers/partner.controller.js`
  - `src/controllers/print.controller.js`
  - `src/controllers/receiving.controller.js`
  - `src/controllers/settings.controller.js`
  - `src/controllers/webhook.controller.js`
- `src/middlewares/rate-limit.middleware.js`
- `src/models/billing.model.js`
- Services:
  - `src/services/garment.service.js`
  - `src/services/integration.service.js`
  - `src/services/invoice-settings.service.js`
  - `src/services/invoice.service.js`
  - `src/services/payment-ledger.service.js`
  - `src/services/print.service.js`
  - `src/services/twilio.service.js`
- Utilities: `src/utils/code128.js`, `src/utils/money.js`
- Tests: `tests/integration/enhancement.test.js`
- Docs:
  - `docs/ENHANCEMENT-AUDIT.md`
  - `docs/ENHANCEMENT-DELIVERABLES.md`
  - `docs/evidence/*`

**Backend: changed**
- Config and entry points: `.env.example`, `server.js`, `src/app.js`
- Controllers:
  - `src/controllers/auth.controller.js`
  - `src/controllers/booking.controller.js`
  - `src/controllers/driver.controller.js`
  - `src/controllers/order-workflow.controller.js`
  - `src/controllers/pickup-admin.controller.js`
  - `src/controllers/pickup.controller.js`
  - `src/controllers/pos.controller.js`
- Models:
  - `src/models/booking-event.model.js`
  - `src/models/booking.model.js`
  - `src/models/index.js`
  - `src/models/user.model.js`
- Routes:
  - `src/routes/admin.routes.js`
  - `src/routes/auth.routes.js`
  - `src/routes/booking.routes.js`
  - `src/routes/driver.routes.js`
  - `src/routes/index.js`
- Services: `src/services/auth.service.js`, `src/services/sms.service.js`
- Utilities: `src/utils/helpers.js`

**Admin panel**
- Added:
  - `src/pages/GarmentBillingPage.jsx`
  - `src/pages/IntegrationsPage.jsx`
  - `src/pages/InvoiceSettingsPage.jsx`
  - `src/pages/ReceivingPage.jsx`
  - `src/pages/ServicesPage.jsx`
  - `src/utils/billing.js`
- Changed:
  - `src/App.jsx`
  - `src/layouts/AdminLayout.jsx`
  - `src/pages/BookingsPage.jsx`
  - `src/pages/OrderStatusPage.jsx`
  - `src/pages/PosPage.jsx`

**Partner (driver) app**
- Added: `lib/features/orders/data/partner_billing.dart`
- Changed:
  - `lib/features/orders/data/driver_order.dart`
  - `lib/features/orders/data/order_actions.dart`
  - `lib/features/orders/presentation/order_actions_panel.dart`
  - `lib/features/orders/presentation/order_detail_screen.dart`

**Customer app**
- Changed:
  - `lib/features/orders/data/orders_repository.dart`
  - `lib/features/orders/presentation/order_detail_screen.dart`

## 5. Database migration summary

Both migrations are additive: no existing column is removed or renamed, and existing enums are unchanged.

| Migration | Adds |
|---|---|
| 030 `garments-invoices-payments` | **Tables:**<br>• `services`, `service_item_prices`<br>• `booking_garments`, `garment_events`<br>• `invoices`, `payments`, `payment_webhook_events`<br>• `invoice_settings`, `integration_settings`<br>• `auth_audit_logs`<br>**Columns on `booking_items`:** `service_id`, `pickup_quantity`, `received_quantity`, `receive_condition`, `receive_note`<br>**Columns on `bookings`:** `amount_paid`, `order_source`, `received_at`, `received_by_id`, `verification_status`, `pricing_status`, `pricing_finalized_at`<br>**Other:** `booking_events.details` (JSONB); unique index for POS idempotency keys; partial unique index for one issued invoice per order; unique gateway payment id. Paid orders are backfilled into the payments ledger. |
| 031 `otp-hash-column` | Widens `users.otp` so it can hold an HMAC hash instead of the plain code. |

Rollback is described in section 20.

## 6. Updated API documentation

All existing endpoints keep their request and response shape; new fields are only added. Base path: `/api/v1`.

**Admin and branch manager** (managers are limited to their own store; endpoints marked *admin* are store admin only). Integrations and OTP & SMS have since moved to the separate Super Admin API: see section 23.

| Method and path | Purpose |
|---|---|
| `GET /admin/receiving/search?q=` | Find orders to receive by order number, mobile, name, invoice number or tag |
| `GET /admin/receiving/:id` | Receiving sheet: ordered, picked-up and received counts per line |
| `POST /admin/receiving/:id/verify` | Record the counts: `{ lines:[{ bookingItemId, receivedQuantity, condition?, reason?, note? }], extra?:[{ itemId?, name?, serviceId?, receivedQuantity, reason }], note? }`. A difference needs a reason and marks the order `discrepancy`. |
| `POST /admin/receiving/:id/approve` | Approve a difference: `{ note }` |
| `GET /admin/bookings/:id/garments` | Garments, bill totals and pricing state |
| `POST /admin/bookings/:id/garments` | Add a garment |
| `POST /admin/bookings/:id/garments/expand` | Split quantity lines into one row per garment |
| `PATCH /admin/garments/:id` | Change price, discount, extra charges, service, colour, brand or remarks |
| `POST /admin/garments/:id/clone` | Clone or duplicate a garment (new id and tag) |
| `DELETE /admin/garments/:id` | Remove a garment: `{ reason }` |
| `PATCH /admin/garments/:id/status`, `PATCH /admin/bookings/:id/garments/status` | Status for one garment, or for many at once |
| `GET /admin/garments/by-tag/:tag` | Look up a garment by scanned tag, with its history |
| `POST /admin/bookings/:id/finalize-pricing` | Finalize totals (in paise on the server), sync payment state, issue or revise the invoice |
| `POST /admin/bookings/:id/reopen-pricing` | Reopen pricing: `{ reason }` |
| `POST /admin/bookings/:id/tags/print` | Signed print link for tags: `{ garmentIds?, size?, reason? }`. A reprint needs a reason and is logged. |
| `POST /admin/bookings/:id/invoice` | Generate the invoice (idempotent) |
| `GET /admin/bookings/:id/invoice` | Current invoice and its revisions |
| `POST /admin/invoices/:id/link` | Signed print link: `{ size: a4 \| a5 \| 80mm \| 58mm, print? }` |
| `POST /admin/invoices/:id/cancel` | Cancel: `{ reason, reissue }` (re-issue makes a new revision with a new number) |
| `GET /admin/invoices` | The invoice list with search, tabs, dates and totals (Owner, Branch Manager; section 27) |
| `GET /admin/invoices/missing` | Orders that should have an invoice but don't |
| `POST /admin/invoices/backfill` (*admin*) | Generate every missing invoice that is ready |
| `GET /admin/bookings/:id/payments` | Payment history and summary |
| `POST /admin/bookings/:id/payments` | Collect a payment: `{ amount, method, reference?, requestId }` |
| `POST /admin/bookings/:id/refund-credit` (*admin*) | Refund an overpayment to the customer's wallet |
| `GET /admin/services` | List services |
| `POST/PUT/DELETE /admin/services[/:id]` (*admin*) | Manage services |
| `GET/PUT /admin/services/:id/prices` (*admin*) | Per-item prices for a service |
| `GET/PUT /admin/invoice-settings[?locationId=]` | Global settings or a store override |
| `POST /admin/invoice-settings/preview` | Live preview HTML |
| `POST /admin/invoice-settings/upload` | Logo, signature or seal (data URL, 2 MB maximum) |
| `GET /superadmin/integrations` (*Super Admin*, was `/admin/integrations`) | Razorpay, Twilio and YourBulkSMS settings. Secrets are never returned, only whether each is set. |
| `PUT /superadmin/integrations/:provider` (*Super Admin*) | Save configuration and secrets (encrypted) |
| `POST /superadmin/integrations/:provider/test` (*Super Admin*) | Test the credentials; required before going live |
| `POST /admin/pos/create-order` (changed) | Adds `pricingMode: 'individual'` with `garments[]`, `idempotencyKey` and `amountReceived`. The response adds `invoiceId`, `garments`, `payment` and `links`. |

**Customer**

| Method and path | Purpose |
|---|---|
| `GET /bookings/:id` (changed) | Adds `payment { total, amountPaid, balanceDue, creditDue, paymentState }` and `invoice { id, invoiceNumber, total, issuedAt }` |
| `GET /bookings/:id/invoice` | Invoice data for one of the customer's own orders |
| `GET /bookings/:id/invoice-link` | Signed 30-minute link to the printable invoice |

**Pickup and delivery partner**

| Method and path | Purpose |
|---|---|
| `GET /drivers/catalogue` | Active services and garment items (no prices) |
| `PUT /drivers/orders/:id/pickup-items` | `{ items:[{ itemId?, name?, serviceId?, quantity, remarks? }] }`. Absolute counts on the same order, so a retry gives the same result. |
| `GET /drivers/orders/:id/summary` | Invoice, garment count, total, paid and balance |
| `POST /drivers/orders/:id/payments` | `{ amount, method: cash \| upi, reference (UPI), requestId }`. Cannot exceed the balance; retried with the same `requestId` it returns the first record. |
| `GET /drivers/orders/:id/invoice-link` | Signed invoice link to show or share at the door |
| `GET /drivers/my-orders` (changed) | Adds `pickupCount`, `amountPaid`, `balanceDue` and `paymentState` per order |

**Public**

| Method and path | Purpose |
|---|---|
| `GET /print/invoice/:token?size=` | Printable invoice. The token is a signed JWT (audience `nclean-print`, 30 minutes). Strict CSP. |
| `GET /print/tags/:token?size=` | Printable tags (40x25, 50x25, 50x30, a4) |
| `POST /payments/razorpay/webhook` | Razorpay events. The signature is checked over the raw body, duplicates are detected by event id, and amounts are checked against the order. |

## 7. Admin and branch screens

| Screen | Where | Who | Status |
|---|---|---|---|
| Branch Receiving (queue, search, receiving sheet, approval) | Operations → Receiving | Admin, manager | Verified |
| Garments, invoice & payments | Orders → order → "Garments, invoice & payments", or Order Status → "Garments & bill" | Admin, manager | Verified |
| Invoice & Printing settings | Settings → Invoice & Printing | Admin (all stores); manager (own store's fields) | Verified |
| Services and per-item prices | Catalogue → Services | Admin | Verified |
| Integrations (Razorpay, Twilio) | Settings → Integrations | Admin | Verified (page and saving); provider calls **Blocked** (no real keys) |
| Order Status quick actions (Receive, Approve count, Garments & bill) | Operations → Order Status | Admin, manager | Built |

## 8. Pickup and delivery application

| Feature | Status |
|---|---|
| Pickup sheet: garment list from the catalogue with search, or a free-text garment; service per garment (Wash & Iron, Dry Cleaning, Steam Ironing and any other service that is on); − / + counts; remark per garment; running total compared with the order; note; photo | Verified in a web build: 2 shirts with a remark, trousers switched to Dry Cleaning, a blazer added. The database showed the counts, services, remark and a 4-piece event. |
| No pricing by the partner | Verified: the catalogue endpoint returns no prices and the sheet shows none |
| Order detail: "Bill & payment" (invoice number, garments, total, paid, balance) and "View / share invoice" | Verified |
| Delivery sheet: bill summary; collect by **Cash** (change shown) or **UPI** (reference required); retry-safe request id | Verified (UPI path: one captured payment with the reference, order delivered and paid). The cash path is the existing single call, covered by backend test TC12. |

Design note: when the partner changes a garment's service at pickup (for example, trousers ordered for Wash & Iron handed over for Dry Cleaning), the change is recorded as a new line, and the original line shows 0 picked up. The store's receiving sheet therefore shows the change explicitly.

## 9. POS functionality

| Feature | Status |
|---|---|
| Standard mode (quantity × price) | Tested (TC06) |
| "Price each piece" mode: each piece has its own price, colour and remarks; clone and remove per piece | Tested (TC06), Verified (Shirt ₹50 + ₹60 + ₹80 = ₹190, plus GST = ₹224.20, invoice and 3 tags) |
| Advance payment with Pay Later; balance shown | Tested |
| Double-submit protection (idempotency key) | Tested (TC13: three simultaneous submits create one order) |
| Invoice and tag printing after the sale, with paper and label size | Verified. When the browser blocks the print window, the POS shows "Allow pop-ups for this site" and does not log a print. |

## 10. Individual garment pricing module

Tested (TC04, TC05 and TC06) and Verified:
- per-garment price, discount and extra charges
- clone, duplicate, split and remove (with reason)
- order discount
- totals worked out in paise on the server (310 + 55.80 = 365.80; 3 × 33.33 = 99.99 → GST 18.00 → 117.99; advance 50 → balance 67.99)
- finalize is blocked while a receiving difference is unapproved
- a higher total after payment leaves a balance due, a lower one leaves a credit

## 11. Garment tagging and printing module

- **Tested (TC07):** 10 garments get 10 unique tags; reprint with reason is logged; scan lookup.
- **Verified:** all four label sizes render, and in this release the 25 mm-high labels were tightened so the last line is no longer clipped. Measured: content fits the label height on 40×25 and 50×25 (94 of 94 px) and on 50×30 and the A4 sheet.
- **Not verified:** a physical label printer (see section 18).

## 12. Online invoice generation fix

Tested (TC01 and TC09) and Verified. See section 2.

## 13. Invoice settings module

Verified:
- global settings and per-store overrides; an override stores only the fields that differ from global
- uploads for logo, signature and seal
- show/hide toggles
- tag and receiving options
- a live preview that updates as you type
- test print
- restore defaults
- a "Missing invoices" panel with per-order and bulk generation

## 14. Razorpay integration module

- **Tested (TC09):** signed webhooks against the real route:
  - invalid signature rejected
  - partial capture recorded as partly paid
  - duplicate event ignored
  - refund recorded
  - 503 when no webhook secret is configured
- **Encryption:** secrets are encrypted with AES-256-GCM and never sent to the browser or apps.
- **Live mode:** needs a passing test in test mode first, then a passing test with the live keys.
- **Blocked:** a real payment through Razorpay needs the business's test and live keys, plus the webhook registered in the Razorpay Dashboard.

## 15. Twilio OTP integration module

- **Tested (TC10):**
  - the OTP is stored as an HMAC hash, never in plain text
  - 4-digit verification works
  - production with no provider returns 503 instead of pretending to send
  - per-phone rate limit
  - OTP values are never returned in production responses
- **Blocked:** real SMS needs the Twilio Account SID, Auth Token and a Verify Service set to **4-digit codes**.

## 16. Test execution report

**Automated** (`cd laundry-backend && npx jest --runInBand --forceExit`): **3 suites, 78 tests, 78 passed.** That is 71 tests in `enhancement.test.js` plus the existing order and auth suites. The suite was re-run after the last backend change (tag layout); it still passes 78/78. The tests run against the dev database on throw-away stores, customers and drivers, and delete everything they create afterwards. Per-test results: [backend-tests-20261208.txt](evidence/backend-tests-20261208.txt).

| Test | Covers |
|---|---|
| TC01 | Online order invoice: COD, wallet, UPI waits for payment, idempotent |
| TC02 | Pickup with Dry Cleaning: 3 shirts and 2 trousers; the partner catalogue has no prices; prices sent by the app are ignored; another partner can't record items |
| TC03 | Receiving: matching count; a difference needs a reason and an approval before pricing, and the original counts are kept |
| TC04 | Individual prices ₹50 / ₹60 / ₹80 = ₹190, finalize, invoice; no re-pricing after finalize until reopened; a correction re-issues the invoice with a new number |
| TC05 | Expand into 5 garments with unique tags; clone copies attributes; duplicate copies category, service and price |
| TC06 | POS standard and individual pricing (310 + 18% GST); paise arithmetic and part payment; bad input rejected |
| TC07 | 10 tags; a reprint keeps the same tag and is logged; scan lookup; garment status history |
| TC08 | Invoice and tag layouts in every size; a tampered or wrong-purpose print link is refused; the settings preview renders every template |
| TC09 | Razorpay webhook: signature, partial capture, duplicate, refund |
| TC10 | OTP: hashed in the database and never returned; wrong and right code; production without a provider returns 503; per-number rate limit |
| TC11 | Branch isolation for managers; integrations, services and backfill are Super Admin only; integration secrets are never returned |
| TC12 | Delivery with balance collection (UPI, then cash) |
| TC13 | Concurrency: one invoice from 5 simultaneous requests; one POS order from 3 identical submits; unique invoice numbers per store |
| TC14 | Regression: existing admin screens, customer order list and detail, and the partner order list still work, with payment and invoice fields added |

**Two real bugs found by the tests and fixed:**
- Bulk pickups were saved without `order_source`.
- Pricing could be finalized while a receiving difference was still unapproved.

**Two problems found in the browser checks and fixed:**
- On 25 mm-high labels, the last line of the tag was clipped. The layout was tightened.
- Issuing an invoice for an app order wrote the included GST into the booking's GST fields. The customer app and the admin order screen then showed it as a separate GST line ("Item total ₹300 · GST ₹45.76 · Total ₹300"), and installed app versions would show the same. App orders now keep 0 in those fields, as before this release; their GST stays on the invoice. The dev rows the backfill had filled (10 online orders) were reset to 0. Suite re-run: 78/78.

**Manual browser checks** (dev backend and database; all test data removed afterwards; the store invoice counter was restored):
- POS individual pricing: sale, invoice and tags
- the A4 invoice page
- the tag pages in all four sizes
- Invoice & Printing settings: focus while typing, preview, missing-invoice recovery
- the garments and billing page
- Services, with the prices modal
- Integrations
- Receiving, where a difference requires a reason
- the print-window-blocked message
- partner app (web build): itemised pickup, delivery with UPI, invoice view
- customer app (web build): order detail bill card and "View invoice"

## 17. Build verification report

| Project | Check | Result |
|---|---|---|
| Backend | `npx jest` | 78/78 pass |
| Admin panel | `vite build` | Pass. The "chunk larger than 500 kB" warning was there before this release. |
| Partner app | `flutter analyze` | No issues |
| Partner app | `flutter build web` | Pass |
| Partner app | `flutter build apk --release` | Pass (section 22) |
| Customer app | `flutter analyze` | No issues |
| Customer app | `flutter build web` | Pass |
| Customer app | `flutter build apk --release` | Pass (section 22) |

## 18. Remaining issues and blockers

| Item | Status | Needed |
|---|---|---|
| Razorpay real payments (test and live) | Blocked | The business's Razorpay keys, and the webhook registered in the dashboard |
| Twilio real SMS OTP | Blocked | Twilio Account SID, Auth Token, and a Verify Service with 4-digit codes |
| Label and thermal printers | Blocked | Physical printers. Print layouts were checked on screen, and the 80 mm and 58 mm receipts as printed PDF pages in the sizes drivers offer (section 28); direct printer compatibility is **not** claimed. |
| GST on app orders shown as included in the price (decision D3) | Needs business confirmation | Confirm the app's prices include GST |
| Server-side PDF | Pending | An npm PDF package needs approval; browser "Save as PDF" is used now |
| QR codes on invoices and tags | Pending | Needs an encoder library (approval) |
| Separate POS-operator role | Pending | Planned for a later release (decision D1) |
| Financial-year reset of invoice numbers | Pending | Business rule needed (prefix and reset date) |
| Doorstep orders created by the partner | Pending | Not in this release |
| Non-Indian phone numbers for OTP | Pending | Only +91 10-digit numbers are supported |
| Release signing for the Play Store | Existing setup | Both apps' release builds use the **debug** signing config (unchanged). A Play Store release needs the business's release keystore; no keys were created or changed. |
| Invoice numbering gaps | Known | Numbers are unique per store, but a failed transaction can leave a gap |
| Hardening | Note | Online-order invoices assume the amount charged equals subtotal − discount + delivery fee, which every current flow guarantees. If a future flow adds GST on top for an online order, the invoice should flag it rather than absorb it into round-off. |

## 19. Production deployment instructions

**Do this only with the owner's approval.**

1. **Back up production:**
   ```
   pg_dump -Fc -d <db> -f nclean-predeploy-<date>.dump
   ```
   Also keep the currently deployed backend and admin builds.
2. **Environment (backend):** set `NODE_ENV=production`, and add:
   - `SETTINGS_ENCRYPTION_KEY`: 64 hex characters. Generate it with:
     ```
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```
     Store it safely: losing it makes saved secrets unreadable (they would need re-entering).
   - `PUBLIC_BASE_URL`: the public API origin, for example `https://nclean.tallygen.com`. Print links sent to apps use it.
   - Keep `CORS_ORIGIN` set to the admin panel's origin. The code now allows the `X-Location-Id` and `Idempotency-Key` headers.
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: needed only to run the admin seed or `scripts/create-admin.js`. Those no longer contain a hardcoded password; without `ADMIN_PASSWORD` they stop with a message. Note that `create-admin.js` resets the admin's password to this value.
3. **Deploy the backend code.** There are no new dependencies (`npm ci` as usual).
4. **Run the migrations:** `npm run migrate` (030, then 031). Both are additive.
5. **Restart the backend.** Check that the API responds and that an admin can sign in.
6. **Deploy the admin panel:** `npm run build`, then publish `dist/`.
7. **Issue missing invoices:** Settings → Invoice & Printing → Missing invoices → **Generate**.
8. **Razorpay:** follow the steps in section 21.
9. **Twilio:** follow the steps in section 21.
10. **Mobile apps:**
    - Build with `--dart-define-from-file=env/prod.json`, using the business's release keystore for store builds.
    - The API changes are additive, so installed older app versions keep working.
11. **Smoke test:**
    - an app order, which should get an invoice
    - a POS sale in "price each piece" mode
    - receiving, then garment pricing, then finalize
    - a tag print
    - a partner pickup, and a delivery with collection

## 20. Rollback instructions

- **Code:** redeploy the previous backend and admin builds. Older mobile app versions work against either backend.
- **Database (structure only):**
  - `npm run migrate:undo` twice, which undoes 031 and then 030.
  - 031's undo clears stored OTP hashes; users simply request a new code.
  - 030's undo drops the new tables and columns. **This deletes** the invoices, payment ledger, garments, receiving data and settings created since the deploy.
- **Database (full):** restore the pre-deploy dump:
  ```
  pg_restore --clean -d <db> nclean-predeploy-<date>.dump
  ```
  This is the only rollback that keeps the data exactly as it was before the deploy.
- **Local dev:** source snapshot `backups/source-20261208-144406.tgz`, database dump `backups/db-laundry_db-20261208-144406.dump`.

## 21. Admin configuration guide

1. **Services** (Catalogue → Services):
   - Check Wash & Iron, Wash & Fold, Dry Cleaning and Steam Ironing; add or rename as needed.
   - Wash & Fold is added turned off. Set its prices first, then turn it on: an item without a price of its own is charged the store's normal (Wash & Iron) price. The same goes for Dry Cleaning and Steam Ironing.
   - Mark the default service.
   - Under **Prices**, set per-item prices for a service. A blank price falls back to the store or catalogue price; untick items the service doesn't offer.
2. **Invoice & Printing** (Settings):
   - Choose **Global** and fill in company details, GSTIN, logo, signature and seal, the default paper size, the footer and terms, and which fields to show.
   - Set the tag label size and printer offsets.
   - For a store that differs, pick the store and change only those fields.
   - Use **Test print** with the real printer and adjust the offsets.
3. **Integrations → Razorpay** (Super Admin panel, `/superadmin`):
   - Enter the test keys and save.
   - Press **Test connection**.
   - In the Razorpay Dashboard, add the webhook:
     - URL: `<PUBLIC_BASE_URL>/api/v1/payments/razorpay/webhook`
     - Events: `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`
     - Secret: the same webhook secret saved here
   - After a successful test payment, enter the live keys, test them, then press **Go live**.
4. **OTP & SMS → Twilio Verify** (Super Admin panel, `/superadmin`):
   - Create a Verify Service with a **code length of 4**.
   - Enter the Account SID, Auth Token and Verify Service SID.
   - Send a test code to your own mobile, then verify it.
   - Enable the provider.
5. **Daily flow for staff:**
   - Receiving: count each order against the pickup, and give a reason for any difference. A manager approves differences.
   - Garments & bill: price each garment, then **Finalize**, which issues the invoice.
   - Print tags, and attach them to the garments.
   - Collect any balance at delivery, in the store or through the partner app.

## 22. Mobile application builds

Test builds for phones on the same Wi-Fi as the dev PC: `API_BASE_URL=http://192.168.0.20:5002/api/v1`. They use the existing debug signing config and the unchanged application ids `com.tallygen.partner` and `com.tallygen.customer`.

| App | File | Status |
|---|---|---|
| Partner | `apk/NClean-partner-1.0.0-test-20261208.apk` | Built (54.2 MB), SHA-256 `421c4b754821d27c9dc4f1e2f39443d0a89bd1a23c55d5be4d105575b5c7c30a`. Not installed on a phone in this session. |
| Customer | `apk/NClean-customer-1.0.0-test-20261208.apk` | Built (59.6 MB), SHA-256 `71bc778c40c68425e0ca599fc0aff55a1554617a6ef1c176b0e5c38a980fd7f6`. Not installed on a phone in this session. |

These builds point at a development PC and are for testing only. They are not production builds. The October test APKs in the same folder were left as they were.

## 23. Super Admin

A separate platform account, role `superadmin`, with its own sign-in at `<admin site>/superadmin/login`. Store admins and branch managers keep signing in at `/login`; neither login accepts the other's accounts, and the two sessions are stored apart in the browser.

The Super Admin manages:
- **Customer Subscriptions:** every customer's plan across all stores (active, trial, ending in 7 days, cancelled but still running, ended). It can extend a subscription, cancel it (benefits stay until the end date) or end it now. These actions make no refund.
- **Subscription Plans:** create, edit, switch off (customers can't buy it; current ones keep it) or delete a plan nobody has used. A new price or length applies to new purchases; a new discount or free-delivery setting also applies to current subscribers' next orders.
- **OTP & SMS:** the static test OTP, SMS limits, YourBulkSMS and Twilio Verify.
- **Integrations:** Razorpay.

The store admin no longer has Integrations or OTP & SMS (menu, pages and API: `/admin/integrations*` and `/admin/otp-settings` return 404). Its activity log shows store changes only. The store admin keeps its own Subscriptions page.

API base: `/api/v1/superadmin`: `POST /login`; `GET /me`; `GET|POST /plans`, `PUT|DELETE /plans/:id`; `GET /subscriptions`, `POST /subscriptions/:id/cancel` `{ endNow? }`, `POST /subscriptions/:id/extend` `{ days }`; `GET|PUT /otp-settings`; and the integration routes in section 6. Ten failed sign-ins for one email, or thirty from one address, block sign-in for 15 minutes.

**Deploying it**
1. Deploy the backend and run `npm run migrate`: 035 adds the `superadmin` role, 036 removes static OTP codes from old audit entries. Until 035 has run, the Super Admin sign-in answers 503.
2. Behind nginx, make sure `.env` has `TRUST_PROXY=1`. Without it every visitor shares one address, so one person's failed sign-ins can block the Super Admin sign-in for everyone (the server logs a warning at start).
3. In `.env`, set `SUPERADMIN_EMAIL` (not the store admin's email) and `SUPERADMIN_PASSWORD` (at least 12 characters), then run `node scripts/create-superadmin.js`. Run it again to reset the password. After changing the email, run it with `--replace` to deactivate the old Super Admin account.
4. Deploy the admin panel (`npm run build`, publish `dist/`) and sign in at `/superadmin/login`.
5. If the server has any hand-made static OTP bypass, remove it: the static test OTP is now switched on and off in Super Admin → OTP & SMS.

## 24. Store staff levels and the order board data

The store panel (`/login`) now has four levels. The server enforces them (`src/utils/roles.js`, `src/routes/admin.routes.js`); the admin panel mirrors the same table in `laundry-admin/src/utils/roles.js`.

| Role (`users.role`) | Label | Store | What they do |
|---|---|---|---|
| `admin` | Owner | every store (store picker) | everything |
| `manager` | Branch Manager | one store | runs the store: orders, cancelling, dashboard, delivery partners, receiving approvals, the store's invoice settings |
| `counter_staff` (new) | Counter Staff | one store | front desk: POS orders, accepting app orders, assigning partners, payments, invoices, handover (deliver / collect), customer lookup, editing dates |
| `workshop_staff` (new) | Workshop Staff | one store | processing only: start cleaning, mark ready, garment stages, tag printing, receiving count |

- Branch users (manager, counter, workshop) only ever see their own store (`users.location_id`). The `X-Location-Id` header and `?locationId=` are ignored for them, and an account without a store is refused (403) on every request.
- Order status moves (`PATCH /api/v1/bookings/:id/status`): Workshop Staff only confirmed → in process, picked up → in process and in process → ready; Counter Staff every move except cancelling; Manager and Owner every move. A refused move answers 403 "Your role can't move an order from X to Y".
- Garment stages (`PATCH /admin/garments/:id/status`, `PATCH /admin/bookings/:id/garments/status`): every level sets the processing stages (received through ready); only Owner, Manager and Counter Staff set `delivered` (the handover, which can't be undone). Workshop Staff get 403 "Only the counter can mark garments delivered" (`canSetGarmentStatus` in `src/utils/roles.js`).
- Schedule Pickup reads for branch users (Manager, Counter): `GET /admin/pickup/delivery-charges` lists the default rules and their own store's rules, and only their store under `applying`; `/admin/pickup/slots` shows only their store's capacity per slot; `/admin/pickup/slot-overrides` and `/admin/pickup/date-exceptions` show the shared rows and their store's. The Owner still sees every store.
- `GET /admin/locations` gives Counter and Workshop Staff their own store without the managers' contact details. A store that still has staff of any level can't be deleted. Staff of every level are left out of `GET /admin/users` (the customer list); branch users (Manager, Counter, Workshop) get customers only there, the owner accounts are listed for the Owner alone.
- Switching a store off ends its staff's sessions at once: every request of a Manager, Counter or Workshop Staff whose store is inactive answers 403 "Your location is not active" (not only the sign-in), and `POST /auth/refresh-token` gives them no new token.
- `GET /api/v1/admin/me` (every store level) returns the signed-in user in the sign-in's shape (`{ id, name, email, phone, role, avatar, location }`). The store panel checks its saved copy against it on load and when the tab is shown again, so a level or store changed on the Team page applies without signing out; an account switched off or a closed store signs the panel out.

**Staff accounts (Owner only).** `GET /api/v1/admin/staff?locationId=&role=` lists managers, counter and workshop staff (`{ id, name, email, phone, role, isActive, lastLoginAt, location: { id, name } }`, by store, level, name). `POST /admin/staff { name, email, phone, password, role, locationId }` creates one (201): email saved in lowercase, phone as the 10-digit mobile, password at least 8 characters, an active store; an email or phone used by any other account is 409. `PUT /admin/staff/:id` edits any of those fields plus `isActive` (an empty password leaves it unchanged); only staff accounts can be edited (404 for anyone else). The Locations page manager endpoints (`POST /admin/locations/:id/managers`, `PUT /admin/managers/:id`) still work and use the same checks.

**Editing dates.** `PATCH /api/v1/admin/bookings/:id/schedule { pickupDate?, timeSlotId?, dueDate?, dueTime?, note? }` (Owner, Manager, Counter Staff). Pickup date and slot only for an app order not yet picked up (today or later; an active slot offered at the store, capacity not checked). Due date (`estimatedDeliveryDate`) not before the order date or the pickup date; due time `HH:MM` (24-hour) or `null`. Delivered, collected and cancelled orders are refused (409). Each change is recorded in the order history as `rescheduled` with `details: { from, to }` (`GET /admin/bookings/:id/events` now returns `details`): the due pair (`dueDate`, `dueTime`) whenever either part changed, and the pickup pair (`pickupDate`, `timeSlotId`, `timeSlot` label) whenever either part changed, so a time-only change still shows its date.

**Order list fields for staff.** Each row of the staff `GET /api/v1/bookings` now also has `services` (`[{ id, name, code, icon }]`, an item without a service counts as the default service), `area` (the serviceable pincode's area), `processStage` (in-process orders: `cleaning`, `ironing`, `packing`, `done` or `received` from the garment stages; otherwise null), `balanceDue`, `paymentState`, `dueTime` and `timeSlot.startTime` / `endTime`. Customers' responses are unchanged apart from the new `dueTime` field.

**Deploying it**
1. Deploy the backend and run `npm run migrate`: 037 adds the `counter_staff` and `workshop_staff` roles, 038 adds `bookings.due_time`. Run them before starting the new code: the order queries read `due_time`.
2. Deploy the admin panel (`npm run build`, publish `dist/`).
3. Sign in as the Owner and add staff on the Team page (or with `POST /api/v1/admin/staff`). Existing managers keep working unchanged.
4. Rollback: 038 can be undone (`npm run migrate:undo` drops `due_time`); 037 can't remove enum values, so deactivate or change the role of any counter or workshop staff accounts before going back to older code.

Tests: `tests/integration/store-staff.test.js` (sign-in, store isolation, the route matrix, status moves, garment stages per level, the staff API, date editing and its history, the Schedule Pickup reads and the new list fields).

## 25. Reports module

Read-only reports for the store panel (More → Operations → Reports, `/reports`) and the Super Admin (`/superadmin/reports`), with CSV download and print / Save as PDF in the browser. One set of report queries serves both panels (`src/services/reports/`); only the store each request covers differs.

| Who | Endpoints | Store covered |
|---|---|---|
| Owner (`admin`) | `GET /api/v1/admin/reports`, `GET /api/v1/admin/reports/:report` | all stores, or the store picked in the top-bar switcher (`X-Location-Id`) |
| Branch Manager (`manager`) | the same | always their own store; the header and `?locationId=` are ignored |
| Counter / Workshop Staff | none | 403 (no menu item) |
| Super Admin | `GET /api/v1/superadmin/reports`, `GET /api/v1/superadmin/reports/:report`, `GET /api/v1/superadmin/locations` (store list for the filter) | all stores, or `?locationId=<store id>`; plus the 4 platform reports, which always cover the whole platform |

- Filters: `from`, `to` (`YYYY-MM-DD` India days, both inclusive, at most 3 years), `group` (`day` | `month`; default day up to 92 days, else month), `type` (`online` | `offline`, for reports that use it). Only Unpaid dues may leave the dates out (all dates).
- Errors: bad dates, dates outside 2000–2099, start after end, more than 3 years, an unknown group or type, and a Super Admin `locationId` that is not a store id or matches no store: 422 (never 403: the Super Admin panel signs out on 403). Unknown report, or a platform report on the store panel: 404. Store staff below manager, and the Super Admin on `/admin/reports`: 403. No token: 401. Any other failure: 500 "Could not build this report. Please try again." (no database details).
- `GET .../reports` returns `{ groups, reports }` (each report with `key, title, group, description, usesType, usesGroup, openRange, platform`). The store panel gets 14 reports in 4 groups; the Super Admin gets 18 in 5.

**The 18 reports**

| Group | Reports (key) |
|---|---|
| Sales & GST | Sales (`sales`), Payments received (`payments`), Unpaid dues (`dues`), Refunds (`refunds`), GST summary (`gst`) |
| Orders | Orders (`orders`), Turnaround & on-time (`turnaround`), Cancellations (`cancellations`) |
| Services & customers | Services & garments (`services`), Customers (`customers`), Discounts, promos & wallet (`promos`) |
| Staff & stores | Delivery partners (`partners`), Staff activity (`staff`), Store comparison (`stores`) |
| Platform (Super Admin only) | Customer subscriptions (`subscriptions`), Wallet top-ups (`wallet`), OTP & SMS (`otp`), Customer sign-ups (`signups`) |

**Output contract.** `GET .../reports/:report` returns `{ key, title, group, description, usesType, usesGroup, openRange, platform, filters: { from, to, group, type, locationId, storeName }, generatedAt, kpis, charts, tables, notes }`. The panel draws every report from this shape alone.
- `kpis[]`: `{ key, label, value, format, hint?, tone? }`. `value` is a number, a string or `null` (shown as "—"); `format` is `money | count | percent | hours | text`; `tone` is `good | bad | warn`.
- `charts[]`: `{ key, title, kind (bar | stacked | line | pie), format, series: [{ key, label }] (1 to 8), data: [{ label, <seriesKey>: number }] }`. Period charts carry `bucket` (`YYYY-MM-DD` or `YYYY-MM`) with every day or month filled in; pie charts use the single series `value`.
- `tables[]`: `{ key, title, columns: [{ key, label, format }], rows, totals (first column 'Total', or null), truncated, totalRows, note?, empty? }`. Column formats add `date` (India day `YYYY-MM-DD`), `datetime` (ISO), `status` (order status key) and `phone`. Long lists stop at 5,000 rows (`truncated: true`).
- Numbers are JSON numbers, money rounded to 2 decimals. `notes[]` are plain-language caveats shown under the report and in print.

**Data caveats (also shown in each report's notes)**
- All days and months are India time. Order-based reports count orders by the day they were placed and leave out app card/UPI checkouts that were never paid. Sales, Services and Customers also leave out cancelled orders; Orders, Turnaround and Store comparison show them separately; Cancellations counts by the day of the cancellation.
- Order step history starts on 8 Dec 2026, so older orders have no ready time: time figures are medians with an "n of N orders" count. Time to ready uses the last in process → ready step (an earlier one was undone by the owner's correction). A move the owner later corrected as a mistake is not counted as marked ready, sent out, a handover or a partner delivery.
- GST comes from issued invoices, by the invoice date, scoped by the invoice's store. The note on how GST sits in prices is built from the invoices in the period (app/pickup and counter, inclusive / on top / none). Invoices back-filled later count in the month they were issued. Invoices of cancelled orders (cancelling an order doesn't cancel its invoice) and cancelled invoices are listed apart, not in the totals; an invoice issued in the period but cancelled after it is listed there too (`Issued in this period, cancelled on <date>: <reason>`, with a note), so a filed month's change can be traced.
- Sales: "Item value" is already after per-garment discounts and includes garment extra charges; "Item discounts" (garment discounts of garment-priced orders, for reference) and "Order discounts" (promo, member plan or staff discount on the order) are shown apart, and Net sales = item value − order discounts + delivery fees + GST added (POS). "GST added (POS)" counts only GST added on top of counter bills; GST already inside counter prices (GST set to inclusive) gets its own note. "Still due" leaves out refunded orders, as Unpaid dues does. Discounts, promos & wallet: "All discounts given" and Discounts by channel add garment discounts to order discounts.
- Cancellations are dated by the cancel itself (the cancel event, else the app cancel's wallet refund, else the order's last change), so saving a cancelled order again later doesn't move it; the Refunds "money kept" list uses the same date. Since this release a customer's cancel in the app (`PATCH /api/v1/bookings/:id/cancel`, optional `{ reason }`, cut to 255 characters) writes an order-history row (actor = the customer, note "Cancelled by the customer in the app"), shown in the admin Order history. With no cancel event, a counter order counts as "Cancelled at the store (not recorded)" by staff; an app order refunded by the app's cancel, or cancelled after the history started, counts as the customer's; an older app order with no refund shows as "Not recorded".
- Payments count on the day the money came in. Cancelled app orders paid online or from the wallet are refunded to the customer wallet, not to the card; POS cancellations are not refunded automatically ("money kept"). An admin overpayment refund is counted once in Refunds.
- Delivery partners: "Cash collected" is only what partners recorded as paid in cash at the door; "UPI at the door" is shown apart (no cash to hand in). A partner still holding open orders of the store is listed even when deactivated or based at another store.
- A Branch Manager's Staff activity shows the owner and other stores' staff by name and what they did on the store's orders, without their sign-in time or home store; their Store comparison says "Shows your store only."
- A POS order with payment method "wallet" is Pay Later, not the customer wallet; a Pay Later advance is recorded as Cash.
- The promo and member-plan discounts are stored together on the order, so the promo discount can include a member discount.

**Deploying it.** No new migration and no new package. Deploy the backend, then the admin panel (`npm run build`, publish `dist/`).

Tests: `tests/integration/reports.test.js` (the access matrix, bad input, the output contract of all 18 reports on the real data and on seeded data, hand-computed figures for a seeded month in throw-away stores, the India-time day boundary, ledger and wallet refunds, the store scope for the Owner's header, the Branch Manager and the Super Admin's `?locationId`, and regression tests for the rules above: out-of-range years, the GST cancelled-later listing, inclusive counter GST, refunded orders not due, item vs order discounts, the customer's cancel through the real endpoint, unrecorded counter cancels, time to ready after a correction, partner cash vs UPI, deactivated partners with open orders, corrected deliveries, the Branch Manager's staff view and the OTP outcome labels).

## 26. Counter billing (New bill)

The billing screen for walk-in customers in the store panel (Billing, `/pos`). Left: search or scan, the service, the categories and the items as picture tiles. Right: the bill, one line per garment with its own tag number and price, then care notes, discount, ready-by day and time, total and payment. Everything can be done from the keyboard (`?` lists the keys: 1–9 adds a garment, F4 customer, F6 hold, F8 tags, F9 pay and print).

| Who | Endpoints (all under `/api/v1/admin/pos`) | Store |
|---|---|---|
| Owner, Branch Manager, Counter Staff | `GET /config` (store, GST, round-off, tag format, active services with their own item prices), `GET /customers?search=` (from 3 characters, at most 8) | Manager and Counter Staff: always their own. Owner: the store in the top bar (`X-Location-Id`), else `locationId` |
| the same | `GET /drafts`, `POST /drafts`, `PUT /drafts/:id` (`{ bill, hold?, holder }`), `POST /drafts/:id/resume` (`{ takeOver? }`), `DELETE /drafts/:id?holder=` | the same; another store's bill answers as if it didn't exist (404) |
| the same | `POST /drafts/:id/tags/print` (`{ bill, sequences?, size?, holder }`): saves the bill and returns the link to the tag page | the same |
| the same | `POST /create-order`: also takes `garments` (one entry per garment), `dueTime`, `draftId` with `draftHolder`, `idempotencyKey` and `earlierKeys` | the same |
| Workshop Staff, partners, customers | none | 403 |

- **Bills in progress and the reserved number.** The first garment on a bill creates a row in `pos_drafts`, which takes the next order number. The garments are tagged at the counter, often before the customer pays, and the tag carries the order number: it must be the real one from the start, and no other bill may get it. The order is later saved under that same number. A bill that is never saved leaves a gap in the order numbers; invoice numbers are only given when the order is saved, so they have none from this.
- **Hold and resume.** The bill is saved on the server about 1.5 seconds after each change, so any counter of the store can continue it, also after a crash or a lost session. Leaving the page, switching store or signing out puts it on hold; without a connection the page keeps trying for a few minutes while the tab is open. The line "on hold" on the bill counts bills on hold, bills this user left open and bills nobody touched for 5 minutes; its list shows every bill in progress.
- **One screen at a time.** Starting or resuming a bill returns a `holder`, which that screen sends with everything it does to the bill. A bill open on another screen is only handed over with "Take over" (409 `DRAFT_OPEN` otherwise), which gives it a new holder. The first screen then gets 409 `DRAFT_TAKEN`, says so, and can't change, print, delete or save the bill any more. Requests without a holder are accepted, except deleting an open bill.
- **Tag numbers.** A printed number stays with its garment and is not given away again, also when the garment is taken off the bill, and also not for garments added to the order later. Garments without a printed tag get the lowest numbers never printed, in bill order, so printing one tag doesn't move the others. Numbers can have gaps (001, 002, 004); the tag also says which piece of how many it is (3/3). The text of a printed tag is kept (`tag_numbers`), so it stays valid when the store code or the tag format changes before payment. The tag shows the same before and after payment, and tags printed at the counter count as printed on the order.
- **Saving.** Garments of the same item, service, price, discount, colour and size become one order line with a quantity; each garment keeps its own record. One order per bill: a repeated submit returns the order already made (200), a second screen gets 409 `DRAFT_DONE` with the order's id, and so does a bill that was changed after a try without an answer when that try was saved after all (`earlierKeys`); a deleted bill 409 `DRAFT_GONE` (the screen then takes a new number and asks for the tags to be printed again). If saving fails, the bill stays as it was. A due date before today is refused (422), so a bill held for days gets a new one. The payload from before this screen (`items` with quantities) still works.
- **Amounts** are worked out by the server, in whole paise; the screen uses the same rules and shows the same figures (GST on top or included, round-off per store). A bill with a total of zero gets no invoice and uses up no invoice number; the browser receipt still prints. The screen takes no payment until the store's service prices, GST and round-off are loaded.
- **Order details.** Each order line from `GET /bookings` (staff) and `GET /bookings/:id` has `serviceName` (null for the default service), and the Orders page shows it. The customer app's order details show it too, from the next app build on. The cart can't hold a service, so Reorder leaves those lines out and says so; an order with only such lines has no Reorder button.
- **Long names on tags.** The garment line of a tag ("WINDOW CURTAIN - 01 WASH & IRON") is printed at 8 pt, or smaller (down to 6 pt) when it would not fit the label. The width is worked out from the letters; not tested on a label printer.
- **Service names on invoices.** An issued invoice keeps the service names it was issued with. Its lines also keep the service's id, so renaming a service never replaces an invoice when the order's pricing is reopened and finalized again without a change. Invoices issued before this have only the name: one for a service that was renamed gets a corrected revision (new number) if its pricing is finalized again.
- **Customer lookup** finds registered customers and walk-ins of the store by name or phone, one row per phone. Staff and partners are never listed.
- **Clean-up.** When a store starts a new bill, its empty bills older than a day and its drafts saved as orders over 30 days ago are deleted (except those that keep a printed number from being used again). Bills with garments are never deleted automatically, and a store with such bills can't be deleted (409). A saved draft keeps no customer details.

**Deploying it**
1. Run `npm run migrate` before starting the new backend code: 039 creates `pos_drafts`, which every bill on the new screen needs. It changes no existing table. 040 renames the service "Laundry" to "Wash & Iron" (same service, code and prices; a name the admin chose is kept) and adds "Wash & Fold", turned off.
2. Deploy the backend, then the admin panel (`npm run build`, publish `dist/`). The old admin panel works with the new backend; the new panel needs the new backend.
3. Rollback: go back to the old code first, then `npm run migrate:undo` twice: 040 goes back to "Laundry" (and removes Wash & Fold if it was never used), 039 drops `pos_drafts`. Bills on hold are lost; orders are not touched.

Tests: `tests/integration/pos-billing.test.js` (135 tests: who may use each route and store isolation, the settings, the customer lookup, the life of a bill including two counters at once and a take-over, every rule for what a bill may hold, tags before and after payment, saving one entry per garment, repeated, changed and simultaneous submits, a save that fails at the last step, the old payload, and the screen's own arithmetic against the server's for GST on top, included and off, with and without round-off, plus 3,000 random bills; that last group is skipped when the admin panel's source is not next to the backend). Not covered: label printers and hand scanners.

## 27. Invoices page

**Invoices** in the store panel's top bar (`/invoices`): every invoice of the store, newest first, 25 to a page. Owner: the store picked in the top bar, or all stores (with each invoice's store). Branch Manager: their own store. Counter and Workshop Staff, partners and customers: none (403). No migration.

`GET /admin/invoices?search=&tab=&dateFrom=&dateTo=&orderType=&page=&limit=` returns `{ invoices, total, page, totalPages, counts, summary }`.

- **Search**: invoice number, order number (with or without `#`), customer name or mobile. An exact number comes first, also a short one ("35" finds INV-00035).
- **Tabs**: `all`, `paid`, `due` (unpaid and part paid), `refunded` (shown when there are some), `cancelled`. Every invoice is in exactly one of the last four, by its order's payments now.
- **Dates** are the invoice date in India time, both days included.
- **Totals** are those of the open tab: invoiced and GST (issued invoices only), and what is still to collect on live orders.
- Cancelling an order does not cancel its invoice. Such an invoice is in Cancelled as "Order cancelled", and still counts as invoiced, as in the GST report.
- An order moved to another store after it was invoiced keeps its invoice in the first store; the manager there sees where it went instead of a link to it.
- View and Print open the signed print page in the store's paper size; the size can be changed there.

Tests: `tests/integration/invoices-list.test.js`.

## 28. Receipts on 80 mm and 58 mm rolls

Receipts used to have no paper size and to start at the very edge of the paper: the left side fell where a thermal printer can't print, on A4 / Letter / PDF the receipt was a strip in the corner, and a long bill could be cut through a line of text.

- The receipt is centred and fills the printable width: 72 mm on an 80 mm roll, 48 mm on a 58 mm roll, also when the driver calls the paper 72 or 48 mm. The 80 mm format fits itself to a 58 mm roll.
- On a roll the printer's own paper is used, so the receipt starts at the top and a bill of any length is printed in full size; a page ends between two lines, never through one. When the printer is set to a big paper (A4, Letter, Save as PDF) the page becomes exactly the receipt.
- Long names wrap, amounts never do; all text is black, because thermal printers turn grey into faint dots; 58 mm text is slightly larger than before.
- The store's header note and care / collection instructions are printed on receipts too, as on A4.
- The browser receipt of a counter bill without an invoice (`InvoicePrint.jsx`) follows the same rules.

In the print dialog: choose the thermal printer, its 80 mm or 58 mm paper, and Scale 100 / Default.

Checked by printing to PDF (Edge) on 80 × 297, 80 × 3276, 72 × 297, 58 × 297, 58 × 3276, 48 × 210 mm, Letter and Save as PDF, with short bills, 30-line bills, 2 copies, very long names and an 18 px font. Not checked on a real thermal printer. Tests: `tests/unit/print-receipt.test.js`.
