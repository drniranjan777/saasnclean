# N Clean Laundry: audit report and plan for the enhancement release

Date: 2026-12-08. This covers the code in `laundry-backend`, `laundry-admin`, `laundry-driver-app` and `laundry-user-app`, and the dev database `laundry_db`.

## 0. Safety before changes

| Item | Status |
|---|---|
| Git branch | The local project folder is not a git repo on purpose: the GitHub repo keeps one branch per app, and checking one out at the root would delete the other folders. No branch was pushed, because pushing to GitHub needs the owner's go-ahead. Instead, a full source snapshot was taken (see below). |
| Source snapshot | `backups/source-20261208-144406.tgz` (backend, admin, both Flutter apps' `lib/` and `pubspec.yaml`). |
| Database backup | `backups/db-laundry_db-20261208-144406.dump` (`pg_dump -Fc`, 35 tables). Restore it with `pg_restore --clean -d laundry_db <file>`. |
| Live database | Not touched. All work is on the local dev database. |

## 1. Stack and current state

| Part | Technology | Notes |
|---|---|---|
| Backend | Node 18+, Express 4, Sequelize 6, PostgreSQL 18 | 29 migrations applied. JWT auth. Roles: `customer`, `driver`, `manager` (branch manager, tied to one store), `admin`. |
| Admin / branch panel / POS | React 18, Vite 8, Tailwind 3 | One panel: admins see every store (with a store switcher), managers see only their own. The POS is a page inside it and works online only (no offline sync exists). |
| Customer app | Flutter 3, Riverpod, Dio, `razorpay_flutter` | Catalogue → cart → checkout (wallet, COD, card/UPI through Razorpay). It can also book a bulk "Schedule Pickup", which the store bills after counting. |
| Partner app (pickup and delivery) | Flutter 3, Riverpod, Dio, `image_picker` | OTP login. Pickups, handover to the store, deliveries with cash collection, failed attempts, proof photos. |

**What works today:** multi-store orders, per-store prices and slots, the POS with item tiles and shortcuts, order status workflow with history, driver assignment, delivery and collection confirmation, Razorpay checkout verification (signature plus fetching the order), wallet, subscriptions, promo codes.

## 2. Bugs and gaps found

| # | Area | Finding | Severity |
|---|---|---|---|
| G1 | **Invoices** | Online orders never get an invoice: 0 of 10 app orders in the dev DB have an invoice number, while all 8 POS orders do. | Critical |
| G2 | Invoices | There is no invoice record. The invoice is just `bookings.invoice_number` plus booking totals, so there is no snapshot of seller details, no revision or cancellation, and no payment history. Changing GST settings would change how old invoices print. | High |
| G3 | Invoices | Printing supports only an 80 mm receipt. Its header comes from global GST settings, not the store, and the "barcode" is text, not a scannable code. | High |
| G4 | Garments | Clothes are recorded as quantity lines (Shirt × 3 at one price). There is no per-garment record, price, tag or status. Barcodes exist per line (POS only), not per garment. | High |
| G5 | Services | There is no service master. Laundry, dry cleaning and ironing can't be told apart, and services can't be priced differently. | High |
| G6 | Receiving | Nothing records what the branch actually received against what the driver collected. The driver's count is stored only as a note in the order history. | High |
| G7 | Payments | Payment is only a status flag. Partial payments, payment history and outstanding balance are not tracked. There is no Razorpay webhook, so a payment that succeeds after the app is closed is never recorded. | High |
| G8 | OTP | `sms.service.sendOtp` sends **nothing** in production: it logs "OTP sent" and returns success, because the provider code is a TODO. OTPs are stored in plain text in `users.otp`. | Critical for go-live |
| G9 | Security | CORS allows only `Content-Type` and `Authorization`. A cross-origin admin panel in production can't send `X-Location-Id`, so the store switcher would fail. There is no request rate limiting on the OTP endpoints apart from the per-number cooldown. | Medium |
| G10 | Secrets | Razorpay keys come only from `.env`. The dev values are placeholders, so online payment can't be tested end to end here. | Info |

### Root cause of G1 (online invoice generation)

`invoiceNumber` and GST are set in only one place: `pos.controller.createOfflineOrder` calls `nextInvoiceNumber()` and `calculateGst()`. These paths never assign an invoice:
- `booking.controller.confirmBooking` (app orders)
- `booking.controller.verifyBookingPayment` (card/UPI confirmation)
- `pickup-admin.controller.billBooking` (bulk pickups billed after counting)

On top of that, the admin panel prints invoices only from the POS screen, right after a sale. So an app order reaches the store with no invoice number and no way to produce one.

## 3. Decisions (safest backward-compatible choices)

| # | Decision |
|---|---|
| D1 | **Roles.** "Super Admin" is the existing `admin` role, and "Branch Manager" is `manager`. POS operators are staff using those accounts. A separate POS-operator role is left for a later release, because adding one would mean auditing every route. |
| D2 | **When online invoices are issued.** One invoice service issues them, and it is idempotent: a second call returns the same invoice. Invoices are issued automatically when an order's price is final: (a) an app order once confirmed (wallet or COD at checkout, card/UPI after verified payment); (b) a bulk pickup when billed; (c) an order priced garment by garment when pricing is finalized. Staff can also press **Generate invoice**. |
| D3 | **GST on app orders.** The app has always charged `subtotal − discount + delivery`, with no GST added. An invoice must match what was charged, so app-order invoices show GST as **included** in the amount charged (back-calculated) and never change the amount. POS bills keep the configured exclusive or inclusive mode. *The business should confirm the app's prices are GST-inclusive.* |
| D4 | **Corrections.** An issued invoice is never edited. A correction cancels it, with a reason, and issues a new revision with a new number. The cancelled one stays on record. |
| D5 | **Payment status.** The existing enum (`pending`, `paid`, `failed`, `refunded`) is kept so old app versions keep working. A new `amount_paid` column and a payments ledger give partial payments, history and balance due. `paid` is set only when the captured amount covers the total. |
| D6 | **Order statuses.** No new order statuses (avoids conflicting stages). Received at Branch, Verified and Pricing are tracked in `verification_status` and `pricing_status`. Washing, dry cleaning, ironing, quality check and packing are tracked per garment. |
| D7 | **Barcodes.** Code 128 barcodes are drawn as SVG in the browser, with no new library. QR codes are not included (they need an encoder library). |
| D8 | **PDF.** "Download PDF" uses the browser's print to PDF, with A4, A5, 80 mm and 58 mm page sizes. A server-side PDF needs a new npm package, which needs approval. |
| D9 | **Providers.** Twilio Verify and Razorpay are called through their REST APIs with `fetch`, so no SDKs are added. Secrets are encrypted with AES-256-GCM using `SETTINGS_ENCRYPTION_KEY` and are never returned to the browser. |
| D10 | **Old records.** No garment records are invented for old orders. Old POS invoices are kept as they are and get an invoice record (copied from the booking) when first opened. |

## 4. Database changes (migration 030, additive only)

| Table / column | Purpose |
|---|---|
| `services`, `service_item_prices` | Service master (Laundry, Dry Cleaning, Steam Ironing; editable) and per-item prices for each service. |
| `booking_items` + `service_id`, `pickup_quantity`, `received_quantity`, `receive_condition`, `receive_note` | Service on each line, plus the counts at pickup and at the branch. |
| `booking_garments` | One row per physical garment: sequence, unique tag number, prices, discount, extra charges, condition, status. Unique `(booking_id, sequence)` and `tag_number`. |
| `garment_events` | Price changes, status moves, tag prints and reprints, clones and removals (the audit trail). |
| `invoices` | Invoice snapshot: lines, seller, customer, taxes, round-off and settings. Unique number; partial unique index so there is one issued invoice per order. |
| `payments` | Payments and refunds ledger. Unique `gateway_payment_id`, so the same Razorpay payment can't be recorded twice. Paid orders are backfilled from existing data. |
| `payment_webhook_events` | Razorpay webhook log. Unique event id for duplicate detection; processing status kept. |
| `invoice_settings` | Global invoice and print settings plus per-store overrides (JSON). |
| `integration_settings` | Razorpay and Twilio configuration. Secrets are encrypted. |
| `auth_audit_logs` | OTP send and verify events (masked number, no OTP values). |
| `bookings` + `amount_paid`, `order_source`, `received_at`, `received_by_id`, `verification_status`, `pricing_status`, `pricing_finalized_at` | Payment balance, where the order came from, and receiving and pricing state. |
| `booking_events` + `details` (JSONB) | Structured history for receiving discrepancies and approvals. |

Rollback: the migration's `down` drops only what it added. Restoring the pre-change dump is the full rollback.

## 5. API changes (all additive; existing endpoints keep their shape)

- **Admin / manager:**
  - Services: `GET/POST/PUT/DELETE /admin/services`, `GET/PUT /admin/services/:id/prices`
  - Receiving: `GET /admin/receiving/search`, `GET /admin/receiving/:bookingId`, `POST /admin/receiving/:bookingId/verify`, `POST /admin/receiving/:bookingId/approve`
  - Garments: `GET /admin/bookings/:id/garments`, `POST …/garments` (add), `POST …/garments/expand`, `POST /admin/garments/:id/clone`, `PATCH /admin/garments/:id`, `DELETE /admin/garments/:id`, `POST /admin/bookings/:id/finalize-pricing`, `POST /admin/garments/print` (records print or reprint), `GET /admin/garments/by-tag/:tag`, `PATCH /admin/garments/:id/status`
  - Invoices: `POST /admin/bookings/:id/invoice` (idempotent), `GET /admin/bookings/:id/invoice`, `POST /admin/invoices/:id/cancel` (with optional reissue), `GET /admin/invoices/missing`, `POST /admin/invoices/backfill`
  - Payments: `GET /admin/bookings/:id/payments`, `POST /admin/bookings/:id/payments` (collect)
  - Settings: `GET/PUT /admin/invoice-settings[?locationId=]`
  - Integrations: `GET/PUT /admin/integrations/:provider`, `POST /admin/integrations/:provider/test` (admin only)
- **Customer:** `GET /bookings/:id/invoice` (own orders), `GET /bookings/:id/invoice-link` (signed link that opens a printable invoice in the browser)
- **Driver:**
  - `GET /drivers/catalogue` (services and garment items)
  - `PUT /drivers/orders/:id/pickup-items` (idempotent; updates the same order)
  - `GET /drivers/orders/:id/summary` (invoice and balance)
  - `POST /drivers/orders/:id/payments` (collect a pending balance)
- **Public:**
  - `GET /invoices/view/:token` (signed, expiring printable invoice)
  - `POST /payments/razorpay/webhook` (raw-body signature check)

## 6. Front-end and app changes

- **Admin:**
  - Receiving page: search by order number, mobile, name or tag; verification table with differences and reasons; manager approval.
  - Garment pricing panel: add, duplicate, clone, split quantity, edit, remove; totals; finalize, then invoice.
  - Tag preview and printing (40×25, 50×30, 50×25 mm and A4 sheet), with reprint logging.
  - Invoice view and print in A4, A5, 80 mm and 58 mm.
  - Settings pages: Invoice & Printing, Services, and Integrations (Razorpay, Twilio).
  - POS: individual pricing per line (split, clone, edit price), tags after the sale, and an idempotency key on create.
- **Partner app:**
  - Pickup sheet: service and garment selection with + and − counts, remarks, and a running total, sent to the new pickup-items endpoint.
  - Delivery: invoice number, total, paid and balance, and collecting the balance (cash or UPI with a reference).
- **Customer app:** "View invoice" on the order detail, which opens the signed invoice link to print, save or share.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Invoice numbering shared by app orders and POS bills | Both use the store's atomic counter (`UPDATE … RETURNING`). Numbers stay unique, though gaps are possible on rollback. |
| Prices changing after an online payment | The order is never re-charged silently. The new total sets the balance due (or credit) for staff to collect or refund. |
| Older app versions | All response fields are additive, and the status enums are unchanged. |
| Provider credentials not available | Razorpay live mode and Twilio stay disabled until they are saved and their test passes. Neither can be verified end to end here. |

## 8. Regression test plan

A supertest suite runs against the dev DB and cleans up its own data. It covers:
- online order → invoice
- pickup with 3 shirts and 2 trousers
- receiving, matching and mismatching
- individual prices ₹50/₹60/₹80 = ₹190
- clone with a unique id and tag
- POS standard and individual pricing
- 10 garments → 10 unique tags, then reprint
- invoice totals
- webhook duplicate, invalid signature and amount checks
- OTP provider-disabled path
- branch isolation
- duplicate-submission checks

Existing checks re-run: the earlier smoke tests, `vite build` for the admin panel, and `flutter analyze` and builds for both apps.
