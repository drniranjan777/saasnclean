# OTP provider switch — YourBulkSMS + India DLT

Date: 2026-12-10. Adds **YourBulkSMS** (and any compatible `sendhttp.php` gateway) as an OTP
sender alongside the existing **Twilio Verify**, configurable from Super Admin → Integrations.
Additive and reversible: Twilio and the dev/console fallback are unchanged.

## How OTP delivery is chosen

`sms.service.dispatchOtp(phone)` picks the first enabled sender, in this order:

1. **Twilio Verify** — if enabled. Twilio generates, sends, checks and expires the code.
2. **YourBulkSMS (DLT)** — if enabled. A plain SMS gateway: **NClean generates the 4-digit
   code**, sends it inside a DLT-approved template, and stores only a keyed hash
   (`hashOtp`). `verifyStoredOtp` checks the entered code locally (`otpMatches`) — the code
   itself is never stored.
3. **Console (dev)** — outside production, the code is written to the server log.
4. **503** in production with no provider enabled (unchanged).

To switch *to* YourBulkSMS: enable it and leave Twilio disabled. To switch back: disable
YourBulkSMS (and/or re-enable Twilio). No code change or deploy is needed — settings are read
from the DB and refreshed every 5 minutes (and immediately on save).

## What the admin configures (Super Admin → Integrations → "YourBulkSMS + DLT")

Secrets are AES-256-GCM encrypted (`SETTINGS_ENCRYPTION_KEY`) and never returned to the browser.
Each provider has independent **Test** and **Live** key sets; Live can only be switched on after
its end-to-end test passes and Test has been verified.

| Field | Notes |
|---|---|
| **Auth key** (secret) | YourBulkSMS API auth key for the account. |
| **Sender ID / header (DLT)** | The DLT-approved header, e.g. `NCLEAN` (usually 6 letters). |
| **DLT template ID** (`DLT_TE_ID`) | The content-template id registered on the DLT portal. |
| **DLT entity / PE ID** (`DLT_PE_ID`) | Principal-entity id — optional; send only if the account requires it. |
| **Message template** | Must match the approved DLT template **exactly** apart from the variable. Must contain `{otp}` (a `{#var#}` placeholder is also accepted); the code is substituted in. |
| **API URL** | Defaults to `https://sms.yourbulksms.com/api/sendhttp.php`. Override if the account uses a different host/path. |
| **Route** | Transactional/OTP route; default `4`. |
| **Country code** | Bare digits, default `91`. 10-digit numbers are prefixed with it. |
| **Resend cooldown / Max wrong codes / Test mobile** | Test mobile receives the "Send test OTP" check. |

### Test flow (no real SMS until you ask for one)

1. **Save** the Test keys.
2. **Check test settings** — validates that auth key, sender and DLT template id are present
   and the template contains `{otp}` (no SMS sent).
3. **Send test OTP** → to the test mobile (one real SMS).
4. Enter the received code → **Verify code**. On success the Test environment is marked verified.
5. Repeat on **Live keys**, then **Go live…** (sends a live test OTP and switches Live on only
   when the code verifies).

## Request shape sent to the gateway

`GET {apiUrl}?authkey=…&mobiles=91XXXXXXXXXX&message=…&sender=NCLEAN&route=4&country=91&DLT_TE_ID=…[&DLT_PE_ID=…]`

A non-2xx response, or a 200 body naming an error (these gateways return 200 even on failure),
is surfaced as a send failure; a request/message id in the body is treated as success.

## Files

- `src/services/yourbulksms.service.js` — new: MSISDN formatting, DLT param building, template
  rendering, send, and config validation.
- `src/services/integration.service.js` — `yourbulksms` provider in the registry,
  `yourbulksmsCredentials`, runtime load, `activeYourbulk()`.
- `src/services/sms.service.js` — `dispatchOtp` sends via YourBulkSMS when enabled (Twilio
  first). Verify needs no change — the stored-hash path already handles it.
- `src/controllers/settings.controller.js` — `/admin/integrations` includes `yourbulksms`;
  `/admin/integrations/yourbulksms/test` supports `connection` / `send` / `check`.
- `laundry-admin/src/pages/IntegrationsPage.jsx` — the "YourBulkSMS + DLT" panel.

Legacy `SMS_API_KEY` / `SMS_SENDER_ID` in `.env` remain unused; all SMS config now lives in the
encrypted Integrations settings.

## Verification (this change)

- Unit tests (throwaway): MSISDN normalisation, `{otp}`/`{#var#}` rendering, DLT param building
  (incl. optional PE id), failure-body sniffing, config validation, send against a mocked
  gateway (default + custom endpoint), failure-body throw, and the OTP generate→hash→verify
  roundtrip — all pass.
- `laundry-admin` build passes clean with the new panel.
- Module-load check confirms the integration service and settings controller wire up.

## Remaining (needs the account owner)

The account-specific values — YourBulkSMS **auth key**, the **exact API endpoint** for the
account, the DLT **sender header**, **template id** (and **PE id** if required), and the
**approved template text** — must be entered in the admin panel and the end-to-end test run on a
real number. These are registration data, intentionally not in code. Confirm the account's exact
`sendhttp.php` parameter names match the defaults above (they are the common reseller contract);
if the account differs, only the API URL / param mapping needs adjusting.
