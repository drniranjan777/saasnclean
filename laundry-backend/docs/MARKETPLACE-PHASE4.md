# NClean marketplace — Phase 4: financial platform

Date: 2026-12-10. Environment: local development only. Nothing deployed, nothing pushed,
live DB untouched, **no money moved**. Builds on Phases 1–3.

Phase 4 adds the marketplace money layer on top of the existing per-order payments
ledger: versioned commission, per-order settlement snapshots, an **immutable double-entry
ledger in integer paise**, vendor balances (pending/available/reserved/paid), and a
withdrawal state machine with **maker-checker** approval. Actual payouts (Razorpay Route /
bank transfer) are **gated OFF** pending account eligibility, linked-account KYC and
contract — exactly as the brief requires.

## 1. Status

| Item | Status |
|---|---|
| Baseline before Phase 4 | 114/114 green |
| After Phase 4 | **124/124 green** (114 + 10 new finance tests) |
| Evidence | `docs/evidence/marketplace-phase4-tests-20261210.txt` |
| Migration | `034` applied; app boots; reversible `down` |
| Money moved | **None.** Payouts gated; settlement is a deliberate accrual, never auto-triggered by a raw payment API call. |

## 2. Principles honoured

- **Integer minor units.** All platform money is computed and stored in paise (BIGINT),
  reusing the existing `utils/money` helpers. No floating-point in the ledger.
- **Immutable double-entry.** Every event posts a balanced group of `ledger_entries`
  (signed paise summing to zero); rows are created, never updated or deleted. The tests
  assert the invariant on both settlement and payout groups.
- **Never settle on an API request alone.** Settlement is an explicit accrual run, not a
  side effect of a webhook/checkout, so the live payment path is untouched (zero
  regression risk) and funds are only accrued, then released after a hold.
- **Payouts gated.** `mark-paid` refuses unless `payouts_enabled` is true and only records
  a manual payout reference from the approved channel — it never contacts a gateway.
- **Maker-checker.** A withdrawal must be approved by a different admin than the requester.

## 3. Database — migration `034` (additive only)

| Table | Purpose |
|---|---|
| `commission_rules` | Versioned commission; `vendor_id` null = platform default. Seeded with a 10% default. |
| `order_settlements` | Per-order snapshot: gross, discount, tax, commission, fee, vendor payable, the commission rule + percent snapshotted, status (accrued→available→settled/reversed), `available_at`. One per order. |
| `ledger_entries` | Immutable double-entry (signed paise, `group_id`, account, entry_type). No `updated_at`. |
| `vendor_balances` | pending / available / reserved / paid per vendor. |
| `withdrawals` | Payout requests: amount, status machine, requested_by / approved_by, idempotency key, payout_reference. |
| `platform_finance_settings` | Single row: default commission, hold days, min withdrawal, reserve %, **payouts_enabled (default false)**. |

Accounts used: `cash_clearing`, `platform_commission`, `platform_fee`, `vendor_payable`,
`payout` (`refund_clearing`, `cod_clearing` reserved for later).

Rollback: `down` drops the six tables. No existing table altered.

## 4. How money flows

1. **Settle** a paid order (`settlement.service.settleOrder`, idempotent): snapshot gross
   and compute commission from the resolved rule (vendor-specific → platform default →
   settings default); `vendor_payable = gross − commission − fee`. Post the balanced group
   (`cash_clearing +gross`, `platform_commission −commission`, `vendor_payable −payable`)
   and add the payable to the vendor's **pending** balance. `available_at = now + hold_days`.
2. **Release** (`releaseMatured`): accrued settlements past their hold move from **pending**
   to **available**.
3. **Request** (vendor): reserves the amount from **available** into **reserved**.
4. **Approve** (admin, ≠ requester) → **Mark paid** (gated; records the manual payout
   reference; posts `vendor_payable +A` / `payout −A`; moves **reserved** → **paid**).
   **Reject/fail** returns **reserved** → **available**.

The example from the brief checks out: a ₹500 sale at 10% → ₹50 commission → ₹450 vendor
payable (the tests assert exactly this, and 20% for a vendor-specific rule → ₹400).

## 5. APIs

**Super admin** (`/admin/finance`, platform admin only):
`GET/PUT /settings`; `GET/POST /commission-rules`; `POST /settlements/run`,
`POST /settlements/release`; `GET /settlements`, `GET /ledger`, `GET /vendor-balance`;
`GET /withdrawals`, `POST /withdrawals/:id/{approve,reject,mark-paid,fail}`. All
state-changing calls are audit-logged.

**Vendor** (`/vendor`, owner/manager): `GET /balance`, `GET /withdrawals`,
`POST /withdrawals` (owner-only; reserves the amount).

## 6. Files

**New:** `database/migrations/20240101000034-marketplace-finance.js`,
`src/models/finance.model.js`, `src/services/settlement.service.js`,
`src/services/withdrawal.service.js`, `src/controllers/finance-admin.controller.js`,
`tests/integration/finance.test.js`.

**Edited:** `src/models/index.js` (register finance models),
`src/controllers/vendor.controller.js` (balance + withdrawals),
`src/routes/admin.routes.js` + `src/routes/vendor.routes.js` (finance routes).

No changes to the existing payments ledger, webhook, checkout, order workflow, or the apps.

## 7. Test evidence (10 new)

Commission snapshot (10% default, 20% vendor rule); balanced settlement ledger group;
pending→available release; vendor balance API; withdrawal reserve on request; maker-checker
(same admin 403, different admin 200); payout gate (disabled → 409, no reference → 422,
then paid with balances moving and a balanced payout group); reject releasing funds;
min-withdrawal and over-available rejection. Full run **124/124**.

## 8. Deliberately deferred

- **Razorpay Route enablement** — the payout structure, approval and reference capture
  exist and are gated. Turning on real transfers needs the account's Route eligibility,
  linked-account KYC and contract, and live credentials; it must then go through
  `payment.service` with signed verification. Not doable here and intentionally off.
- **Settlement scheduling** — `settlements/run` and `release` are deliberate (admin) now; a
  scheduled job can call them once reviewed.
- **COD cash handover ledger** (`cod_clearing`), **partial-refund reversal entries**, and
  **per-category commission** — accounts/rule shape allow for them; wiring is a follow-up.
- **GST / merchant-of-record treatment** — tax is captured per settlement; the
  merchant-of-record and marketplace tax obligations must be confirmed with a qualified
  advisor before launch (as the brief states).
- **Wallet stored-value** — unchanged; the existing wallet stays as-is pending the
  legal/provider review the brief requires.

## 9. Where the programme stands

The backend transformation for all five phases is now in place and green (124 tests):
tenancy (P1), customer discovery/storefront + vendor coupons (P2), vendor self-service
dashboard (P3), and the financial platform (P4). The remaining work is **client/UI and
go-live**, not core backend:

- Flutter **customer marketplace UI** (Phase 2b) and **vendor dashboard web UI** (Phase 3b).
- **Unified POS** vendor-scoping (Phase 3b).
- **OTP provider switch** to YourBulkSMS + India DLT (security/release phase).
- **Razorpay Route** go-live, provider credentials, real-hardware printer tests, and the
  QA/rollout gates (pilot vendors, feature flags, device checks) before any production
  deploy.

## 10. Acceptance gate

Phase 4 (financial platform) is complete and green, additive, reversible, with no money
moved and payouts gated. This closes the core backend of the marketplace conversion.
