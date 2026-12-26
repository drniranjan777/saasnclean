# NClean POS: owner app

The store panel (`laundry-admin`) as a phone app, for the owner, branch managers and store staff. Everyone signs in with
the same email and password as on the web panel, and sees what their role allows (`lib/core/utils/roles.dart`; the server
enforces it). The Super Admin panel stays on the web.

## Run

```
flutter pub get
flutter run --dart-define-from-file=env/dev.json      # Android emulator, backend on this computer (port 5002)
```

On a real phone, copy `env/dev.json`, put in this computer's network address (`http://192.168.x.x:5002/api/v1`) and use
that file. Phones only allow plain `http` in debug builds, so a live server needs `https`.

## Company Codes

With `DIRECTORY_URL` set (the address of `laundry-directory`), one app serves every client: people type their Company Code
at sign-in and the app talks to that client's own server. Without it, the app serves the one server in `API_BASE_URL`.
To try it: `{ "DIRECTORY_URL": "http://10.0.2.2:5050" }` on the emulator.

## Check

```
flutter analyze
flutter test
flutter test --dart-define=DIRECTORY_URL=http://directory.test test/company_test.dart    # Company Codes on
```

`test/bill_cases.json` holds bills worked out by the dashboard's own `billMath.js`: the counter must give the same totals.

## Release

1. `env/prod.json` holds the company directory, `https://stores.ncleanpos.com`: one app for every client.
   (`env/nclean-only.json` builds an app for NClean's server alone, without Company Codes.)
2. Signing: put this app's own key in `android/key.properties` (`storePassword`, `keyPassword`, `keyAlias`, `storeFile`).
   Without that file the build uses the debug key, which Google Play refuses. Back both files up; they stay out of git.
3. `flutter build appbundle --dart-define-from-file=env/prod.json`

App id: `com.ncleanpos.owner` (it can never change once published).

## Where things are

- `lib/core`: API client, session, chosen store, theme, shared widgets (`kit.dart`, `forms.dart`)
- `lib/features`: one folder per part of the app; `orders/order_logic.dart` and `pos/bill_math.dart` hold the rules
- `assets/icon/app_icon.png`: after changing it, run `dart run flutter_launcher_icons`

## Good to know

- Without internet: pages of the daily work show the last answers kept on the phone (`core/api/offline_cache.dart`, emptied
  at sign-out), and bills are saved on the phone and sent when the server answers again (`features/pos/offline_bills.dart`).
  Each keeps its `idempotencyKey`, so the server never makes two orders of one bill. An order gets the date and invoice
  number of the moment it is sent. Everything else that changes something needs internet.
- New orders ring and show a banner while the app is open. Alerts with the app closed need push messages (Firebase).
- Invoices and tags open as a page in the phone's browser, to print or save as PDF from there.
