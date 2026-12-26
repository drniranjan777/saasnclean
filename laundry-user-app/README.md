# Customer app (Flutter), one build per client

Every client gets this app with its own name, logo, colours, app id and server. See [PLAN.md](PLAN.md) for the phases. **Phases 0–3 are done:** setup; login and location; catalogue, cart and favourites; and addresses, scheduling a pickup, offers, payment and placing the order.

## Clients

Each client is a folder in `clients/`: `client.json` and its pictures.

```
dart run tool/client.dart list
dart run tool/client.dart new freshwash              # makes clients/freshwash and says what to fill in
dart run tool/client.dart use freshwash              # puts it in place, to try it on the emulator
dart run tool/client.dart build freshwash apk        # → dist/freshwash-1.0.0-1.apk
dart run tool/client.dart build freshwash appbundle  # for Google Play
```

- `client.json`: `name`, `apiUrl`, `androidId` and `iosId` (they can never change after publishing), `version`, `build` (raise it for every upload), and `colors`. `primary` and `accent` are enough; the other shades are worked out so that text stays readable, and any can be set by name.
- Pictures (PNG): `logo_full`, `logo_wordmark`, `logo_mark` with a clear background, and `app_icon` 1024×1024. Optional: `app_icon_foreground`, and `images/` with the client's own art in place of `clients/_shared/images`.
- Signing for Google Play: each client's own `clients/<code>/key.properties` with its keystore beside it (both stay out of git). NClean uses the existing `android/key.properties`. Never use one client's key for another.
- `assets/images/logo_*`, `assets/icon` and the Android / iOS icons are written by the tool: change them in `clients/`, not there.
- Two clients can't share an app id or a server, and a release build with a mix of two clients stops with an error.
- A store on our own server has the address `https://stores.ncleanpos.com/store/<Store Code>/api/v1`. For a test server: `--api <address>`.

- Flutter 3.47 / Dart 3.13. State: Riverpod 3. Navigation: go_router. HTTP: dio.

## Run it

1. Start the backend (`laundry-backend` on port 5002). In development the backend **prints every OTP in its console** (`[DEV] OTP for 98xxxxxxxx: 1234`); no SMS is sent.
2. Pick the API address:
   - Android emulator: `env/dev.json` already points to `http://10.0.2.2:5002/api/v1`.
   - Real phone on the same Wi-Fi: change `env/dev.json` to `http://<your PC's LAN IP>:5002/api/v1`.
3. Choose a client once (`dart run tool/client.dart use laundrystore`), then run:
   ```
   flutter run --dart-define-from-file=env/dev.json                # The Laundry Store's name and colours
   flutter run --dart-define-from-file=.client/defines.json        # the chosen client's, on its own server
   ```

Debug builds allow plain `http` to the dev backend: on Android it's enabled only in the debug manifest, and on iOS through `NSAllowsLocalNetworking`.

**Browser preview (optional):** run `flutter build web --dart-define-from-file=env/web-dev.json`, then serve `build/web` with `/api` forwarded to `http://localhost:5002`. The dev backend's CORS only allows `localhost:3000`, so call it through that proxy rather than directly.

## Test APK for a phone
The live server (`tallygen.com/nclean`) isn't running the backend yet, so test builds talk to the dev backend on the PC over Wi-Fi:
```
dart run tool/client.dart build <code> apk --api https://<test server>/api/v1
```
- The phone must be on the same Wi-Fi as the PC, and the backend must be running.
- Release builds are signed with the Play upload key when `android/key.properties` exists, and with the debug key otherwise.
- `android/app/proguard-rules.pro` keeps the classes that plugins call over JNI. Without it, the release app stops on the launch screen.

## Play Store bundle
```
dart run tool/client.dart build <code> appbundle
```
- Output: `dist/<code>-<version>-<build>.aab`, which talks to that client's live API over https.
- Signing: see Clients above. Back up each `key.properties` and keystore together: Play only accepts updates signed with the same upload key (resetting a lost one needs Play support).
- compileSdk and targetSdk are 36 (Android 16). Version name and code come from `version:` in `pubspec.yaml`; the build tool takes them from `client.json` instead.

## Check it
```
flutter analyze
flutter test
```

## Structure
```
lib/
  core/       env, dio client (token + refresh-on-401), secure token storage, theme, router (bottom-nav shell), widgets, validators, formatting
  features/
    onboarding/  splash (app-config: maintenance / force update), slides from the API, blocked screen
    auth/        sign in → OTP → name (new users); session restore and sign out
    location/    pin code or GPS → serviceability → store that serves the area
    home/        home tab (sections in `widgets/`): greeting, area, search, order in progress, schedule a pickup, categories, offers, wallet & membership, popular services, order again, how it works
    catalogue/   categories, items, item detail, search, item icons (same keys as the admin icon library)
    cart/        server cart (priced for the chosen store), favourites, cart bar
    address/     saved addresses (list / picker) and the address form (pin code must be served)
    checkout/    schedule pickup: address, date & per-store slot, offer code, instructions, payment (COD / wallet / Razorpay), disclaimer, order placed
    account/     account tab: profile, quick tiles (wallet, orders in progress, membership), menus
    orders/      my orders (tabs), order details with tracker, cancel, reorder, help
    wallet/      balance and history, add money (custom or bonus package, Razorpay), balance chip
    subscriptions/ membership plans, paid from the wallet (free trial once per plan), cancel
    help/        support contacts, FAQs, About / Terms / Privacy pages
```

## Notes
- Colours come from The Laundry Store logo (see `AppColors`; the owner app has the same palette): blue `#0B44A8` for buttons and links, navy `#0A1C56` for headings, orange `#FF6000` / `#D94F00` for the main call to action and badges, sky `#00B4FA` for decoration. Small orange text uses the darker `accentText`. Screen layouts follow `/Screens`. The font is Montserrat via `google_fonts`, pinned to 8.2.1 because 9.x needs the new `material_ui` package. Its files are in `assets/fonts/` and nothing is downloaded, so a new weight needs its file there.
- Logo files are in `assets/images/`: `logo_full.png` (with the tagline; not shown in the app now), `logo_wordmark.png` (splash, foot of Home) and `logo_mark.png` (the orange washing machine).
- The splash is a washing machine's door whose ring fills (about 2.2 s) while the app loads. The line under the logo is the store's `APP_TAGLINE`, from its server's `.env`. It starts exactly like the phone's own launch screen (`launch_background.xml`; Android 12+: `values-v31/styles.xml`), so keep the two alike.
- Items without a photo show a picture from `assets/garments/` when their name fits one (`garmentPicture` in `item_visual.dart`), else an icon.
- The chosen pin code is stored on the device. The backend's `POST /location/save` isn't used because it has a bug (see PLAN.md, B8).
- Firebase (push, Crashlytics) needs the client's Firebase project. It's planned for Phase 4.
- UPI / Card uses `razorpay_flutter` and only works on Android and iOS; on web it's disabled. Release builds need Razorpay's ProGuard rules (see the razorpay_flutter README), and the dev Razorpay keys are currently rejected (PLAN.md B13).
