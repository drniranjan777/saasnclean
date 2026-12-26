# ncleanpos.com (हमारी website) को live करना

Website `websites` folder में है. इसके पन्ने, blog, menu और sign-ups **हमारे अपने backend** में रहते हैं (वही जिससे Super Admin चलता है).
Client के server पर इसमें से कुछ नहीं डालना है.

नीचे के commands Ubuntu/Debian, nginx और pm2 मानकर लिखे हैं. Server पर Node.js 20.19 या नया चाहिए (`node -v`).

## 1. Backend

पहले database और `.env` का backup लें. नया backend code डालने के बाद उसकी `.env` में:

```
WEBSITE_ENABLED=1
WEBSITE_URL=https://ncleanpos.com
TRUST_PROXY=1
SMTP2GO_API_KEY=__________
SMTP_FROM="NClean <no-reply@ncleanpos.com>"
```

**इसके बिना कोई sign up पूरा नहीं कर पाएगा**, क्योंकि 6 अंकों का code email से जाता है. `SMTP_FROM` वाला पता या उसका domain
SMTP2GO में **Verified Senders** में होना चाहिए, वरना SMTP2GO email नहीं भेजेगा.

```
npm ci --include=dev
npm run migrate
node scripts/setup-website.js
pm2 restart <NClean backend का नाम>
node scripts/test-email.js आपका@email.com     # एक जाँच वाला email
```

`setup-website.js` पहले पन्ने और articles डालता है. दोबारा चलाने पर आपके बदले हुए पन्ने नहीं छूता.

## 2. Website

`websites` folder को `/var/www/ncleanpos.com` में डालें (`node_modules`, `dist` और `.cache` के बिना), फिर:

```
cd /var/www/ncleanpos.com
cp .env.example .env          # API_URL में backend का port देख लें
npm ci
npm run build
pm2 start server.js --name nclean-website -- --production
pm2 save
curl -I http://127.0.0.1:5180/
```

## 3. Domain, nginx और https

DNS में `ncleanpos.com` और `www.ncleanpos.com` को इसी server के IP पर भेजें. `nginx.conf` को
`/etc/nginx/sites-available/ncleanpos.com` के नाम से रखें, फिर:

```
sudo ln -s /etc/nginx/sites-available/ncleanpos.com /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d ncleanpos.com -d www.ncleanpos.com
```

`nginx -t` में error आए तो आगे न बढ़ें.

## 4. Panel

`stores.ncleanpos.com` का नया panel भी डालें: उसी में Super Admin का **Website** हिस्सा है, और website से आया Company Code login में अपने-आप भरता है.

## 5. खोलने से पहले

Super Admin → Website → **Menus and contact** में ऊपर की पीली list खाली करें: support email, WhatsApp, company का कानूनी नाम, पता, data किस देश में रहता है,
service providers, और trial का data कितने दिन रखा जाता है. जब तक ये खाली हैं, इनसे जुड़े वाक्य website पर नहीं दिखते.

Privacy policy और Terms किसी वकील को दिखा लें. "Liability" और "Governing law" के हिस्से जान-बूझकर नहीं लिखे गए हैं.

## 6. Google

1. [Search Console](https://search.google.com/search-console) में `https://ncleanpos.com` जोड़ें, "HTML tag" चुनें और उसका code Super Admin → Website → Menus and contact → Google में डालें.
2. वहीं Sitemaps में `https://ncleanpos.com/sitemap.xml` दें.

## 7. जाँच

1. `https://ncleanpos.com`, `/uae` और `/uae/ar` खोलें.
2. **See the demo** का form अपने email से भरें और email में आया code डालें: demo store खुले. वही request Super Admin → Website → Demo requests में दिखे, और support email पर उसकी खबर आए.
3. Super Admin में किसी पन्ने का एक शब्द बदलकर Publish करें: 10-20 seconds में website पर दिखे.

## Demo store

Free trials are closed. A visitor fills in the form, confirms the email with a 6-digit code, and the demo store opens. Then you call them.

There are three demo stores. Each uses about 150 MB, and only while someone is in it:

- `DEMOIN` and `DEMOAE` are for visitors (UAE visitors see the UAE one, all others India's). **They can only be looked at: nothing can be saved.** They are made on their own, and made again during the day so the orders are today's.
- `DEMO` is yours, for calls. Everything works in it.

**Email must work** (`SMTP2GO_API_KEY` and `SMTP_FROM` in the NClean backend's `.env`). Without it no code is sent and nobody can see the demo.

**First time, if `laundry-trials` is not on the server yet:** do steps 1 to 6 of the next section. It keeps the demo store too.

**Moving a live website from free trial to demo:**

1. NClean backend: put the new code in, then

   ```
   npm ci --include=dev
   npm run migrate
   node scripts/setup-website.js
   ```

   The last command changes "free trial" to "See the demo" on every page, live at once. A text you changed yourself stays as it is and is listed: change it under Super Admin → Website. Restart the backend.
2. The copy in `/var/www/nclean-trials/backend`: the new code too (no `.env`), `npm ci --include=dev`. The new `laundry-trials` files go into `/var/www/nclean-trials/service` (keep its `.env` and `stores`). There:

   ```
   node prepare.js
   pm2 restart nclean-trials
   ```
   A few seconds later it makes the visitors' stores (`pm2 logs nclean-trials` shows an error if it can't).
3. Put the new `laundry-directory` files in (keep `clients.json`) and run `pm2 restart company-codes`.
4. Build and put in the new panel and the new website. Do this right after step 1: the old website has no demo form.
5. Super Admin → Website → **Demo requests** → choose India or UAE → **Make demo store**. It takes about a minute.

Press **Reset demo** on the day of a demo, so the orders are today's. The Company Code (`DEMO`), email and password for the owner app are on the same page.

- Earlier trials keep working until they end. When none is left, set `MAX_RUNNING=3` in `/var/www/nclean-trials/service/.env`.
- `WEBSITE_TRIALS=1` in the backend's `.env` lets sign-ups in again. The website has no page for it any more unless you add one.

## Trial के अपने-आप बनने वाले stores

**अब नए trial बंद हैं.** यह हिस्सा पुराने trials और demo store की service के लिए है.


Sign up के बाद हर ग्राहक का अपना अलग store बनता है और वह बिना दोबारा login किए `stores.ncleanpos.com` में पहुँचता है.
यह काम `laundry-trials` करता है. हर trial का अपना database है. Store तभी चलता है जब कोई उसे खोले, 15 मिनट खाली रहने पर सो जाता है.

**Server पर एक साथ 10 stores चलने के लिए करीब 1.5 GB memory खाली चाहिए** (`free -h`). कम हो तो `MAX_RUNNING` घटाएँ.

1. Trials के लिए अलग database user बनाएँ (password खुद चुनें, NClean वाला न दें):

   ```
   sudo -u postgres createuser --createdb --no-superuser --no-createrole --pwprompt nclean_trials
   ```
2. Repo से `laundry-trials` को `/var/www/nclean-trials/service` में और `laundry-backend` की **अलग copy** को `/var/www/nclean-trials/backend` में डालें.
   **इस copy में `.env` और `uploads` न डालें**, वरना service चलने से मना कर देगी.

   ```
   cd /var/www/nclean-trials/backend && npm ci --include=dev
   cd ../service && cp .env.example .env && chmod 600 .env
   openssl rand -hex 32        # TRIALS_TOKEN
   nano .env                   # TRIALS_TOKEN और DB_PASSWORD भरें
   node prepare.js
   pm2 start server.js --name nclean-trials && pm2 save
   curl http://127.0.0.1:5070/health
   ```
3. Company Code service को trials का पता दें:

   ```
   cd /var/www/stores.ncleanpos.com/directory
   pm2 delete company-codes
   TRIALS_URL=http://127.0.0.1:5070 TRUST_PROXY=1 PORT=5050 pm2 start server.js --name company-codes && pm2 save
   ```
4. `deploy/stores.ncleanpos.com/nginx.conf` का सिर्फ़ `location /trials/ { … }` वाला हिस्सा server की stores वाली file के https `server` block में जोड़ें, फिर `sudo nginx -t` और `sudo systemctl reload nginx`.
5. NClean backend (step 1 वाला) की `.env` में वही token भरें, `npm run migrate` चलाएँ और restart करें:

   ```
   TRIALS_URL=http://127.0.0.1:5070
   TRIALS_TOKEN=__________
   ```
6. नया panel और नई website build करके डालें.

जाँच: Super Admin → Website → Demo requests से demo store बनाएँ और खोलें.

- **Backend update करने पर:** `/var/www/nclean-trials/backend` में भी नया code डालें, `npm ci --include=dev`, फिर service folder में `node prepare.js` और `pm2 restart nclean-trials`.
- **Logout:** trial का मालिक panel से logout करे तो `ncleanpos.com` का login page खुलता है. असली clients और staff को panel का अपना login page ही मिलता है.
- **Trial खत्म होने पर** store खुद lock हो जाता है. Data अपने-आप नहीं मिटता. Super Admin से दिए 7 और दिन या Block store पर भी लागू होते हैं.
- **कुल 300 trials** तक बनते हैं (`MAX_STORES`). Backup में `/var/www/nclean-trials/service/stores` और `nclean_trial_…` databases भी रखें.
- Bahrain, Kenya, Kuwait, Malaysia, Nigeria, Oman और South Africa का panel अभी नहीं बना है. इन देशों के लोगों को website वाला छोटा dashboard ही मिलता है.
- `TRIALS_URL` खाली करके backend restart करें तो सबको पहले जैसा छोटा dashboard मिलेगा.

## SMS for all stores, one-click sign-in and one login page

Every store sends its login codes (OTP) through **your** SMS provider. The keys are only in NClean's own Super Admin → **OTP & SMS**. A store has no SMS settings, and a new store can send codes at once.

**Updating the live server** (back up the databases and `.env` files first; keep this order):

1. **NClean backend:** put the new code in, `npm ci --include=dev`, `npm run migrate`, restart it. Its `.env` must have `WEBSITE_ENABLED=1` and `TRIALS_TOKEN` (they are there if Create store works), and `SETTINGS_ENCRYPTION_KEY`.
2. **Copy in `/var/www/nclean-trials/backend`:** the same new code (no `.env`), `npm ci --include=dev`.
3. **`/var/www/nclean-trials/service`:** the new `laundry-trials` files (keep `.env` and `stores`), then:

   ```
   node prepare.js
   pm2 restart nclean-trials
   ```
   Every store restarts and uses your SMS from then on. SMS keys saved in a store earlier are no longer used.
4. **Company Codes:** the new `laundry-directory` files (keep `clients.json`), then `pm2 restart company-codes`.
5. **Panel** and **website:** build both and put them in.
6. **Super Admin of NClean → OTP & SMS:** at the top, "SMS for your stores" must name a provider for India (YourBulkSMS) and, if you have stores abroad, for other countries (Infobip). Set the one that is missing, test it, and press Go live.

**Check:** open a store's customer app or partner app, ask for a code, and see it counted under "SMS for your stores".

- The stores find your backend by the Company Code `NCLEAN`. If that code has another address, put `SMS_URL=https://<backend>/api/v1` into `/var/www/nclean-trials/service/.env`.
- **SMS limits** on the same page count for each store by itself, so one store can't use up your balance.
- **A store on a server of its own** (made with `new-client.js`): run `node scripts/store-sms-token.js <CODE>` in the NClean backend, put the three lines it prints into that store's `.env`, and restart it. Until then it uses the SMS settings saved in it.
- The demo stores send no SMS.
- **Log in** on ncleanpos.com opens `stores.ncleanpos.com/login`: Company Code, email and password, the same for every store. Trial accounts from earlier use the link "Log in there" on that page.

## Subscription payments of all stores: one Razorpay account, one webhook

Your Razorpay keys are entered **once**, in NClean's own Super Admin → **Store subscription**. Every store, old and new, uses them when its owner pays for the plan. What a store's **customers** pay still goes to the store's own gateway (its panel → Settings → Online payments).

1. Update the **NClean backend** first, then the copy in `/var/www/nclean-trials/backend`, then `node prepare.js` and `pm2 restart nclean-trials`, then the panel. No database update and no new `.env` value.
2. The webhook is the one address shown in NClean's Super Admin → Store subscription, with the events `payment.captured` and `order.paid`. `https://stores.ncleanpos.com/store/api/v1/payments/platform/webhook` reaches the same server through a rule in the nginx file of stores.ncleanpos.com; keep that rule.
3. **Check:** in NClean's Super Admin → Stores, open a store: it must say that the owner can pay you online already.

- Prices are still set for each store, in its own Super Admin.
- Keys saved in a store earlier are used only while NClean's own are missing or switched off. Webhooks made for single stores can stay or be deleted in Razorpay.
- When Razorpay reports a payment, NClean tells the store at once. A store that can't be reached then finds the payment by itself within 10 minutes.
- **Super Admin → Website → Payments** lists the plan payments of every store made here: Paid, Failed (with Razorpay's reason) and Not completed. A failed one shows within about 10 minutes and never adds time. Attempts older than 3 days when this update goes in stay Not completed. Update the backends and `laundry-trials` before the panel, or the page shows an error.
- **A store on a server of its own** needs the three `NCLEAN_SMS_…` lines (above) for this too.

## Own icons for items and categories

Nothing of its own to set up: no database update, no `.env` value. Update the backends (NClean's and the copy in `/var/www/nclean-trials/backend`) before the panel.

- **A store's owner:** Catalogue or Categories → edit → **Choose or upload icon**, or the same in the owner app from version 1.5.0. Best size: square, 512 × 512 pixels, PNG with a clear background. Every picture is made 512 × 512, and nothing is cut off.
- **Super Admin → Website → Icons:** icons added there can be chosen in every store. Each store keeps a copy in its own `uploads`, so an icon in use stays when it is deleted here.
- Back up the `uploads` folder of NClean's backend too: our icons are in `uploads/shared-icons`.

## New stores start empty; Arabic invoices in the UAE

- A store made in the Super Admin has no categories and no items. Its three services (Wash & Iron, Dry Cleaning, Steam Ironing) and pickup times are there. The demo store keeps its samples. Stores made earlier are not changed: their owner deletes the sample categories in More, Categories (also ones already used in orders; the orders stay).
- Sub-categories are optional. Deleting one keeps its items in the category.
- In a UAE store every invoice opens in Arabic, from the panel and the apps, with a button for English. The owner can choose English in Invoice & Printing. Names of items print as the owner typed them.
- No .env, nginx or database change. Update the main backend, the stores' backend copy, then restart nclean-trials, and the panel last.

## Time, stores allowed and usage of each customer

Nothing of its own to set up: it comes with the steps above. Database update **050** is part of `npm run migrate` (step 1) and `node prepare.js` (step 3); a store on a server of its own needs `npm run migrate` there. It only adds one empty field: **every store that already runs keeps no limit** until you set one. A new store starts with 1.

- **Super Admin → Website → Stores:** open a customer to add 1, 2, 3, 6 or 12 months, set how many stores it may have open, and see its SMS. Until its database is updated the page says so there, and the store itself works as before.
- **A store that is not in that list** (made by hand, like NClean): the same is in its own Super Admin → **Store subscription**.
- **SMS and email sent**, below the list, counts by calendar month. Enter what one SMS costs you to see the cost. The count on **OTP & SMS** is of the last 24 hours and 30 days, so the two differ a little.
- WhatsApp messages go from the store's own phone and cost nothing. Only how often staff opened a chat from an order is counted.

## Create store: a customer's real store

Super Admin → Website → **Stores** → **Create store**. Or open a demo request and press **Create store** there: the form is filled in, and the request becomes Won. The store is ready in about half a minute, and the page shows the login details to send. The password is shown only once; **New password for the owner** makes another.

Each store has its own database (`nclean_store_<code>`), secrets and pictures, starts with a 7-day trial and **always runs**: plan about 150 MB of memory for each. It needs no address, nginx or https of its own.

**Set up once** (first do "Moving a live website from free trial to demo" above, also for the backend copy in `/var/www/nclean-trials/backend`):

1. Put the new `laundry-trials` files into `/var/www/nclean-trials/service` (keep its `.env` and `stores`), then:

   ```
   node prepare.js
   pm2 restart nclean-trials
   ```
   If the Company Code service is not on port 5050, set `DIRECTORY_URL` in its `.env` first.
2. Put the new `laundry-directory` files in (keep `clients.json`) and run `pm2 restart company-codes`. It must have been started with `TRIALS_URL` (step 3 of the trial section).
3. Add the `location /store/ { … }` part of `deploy/stores.ncleanpos.com/nginx.conf` to the https `server` block of the stores site on the server. Then `sudo nginx -t` and `sudo systemctl reload nginx`.
4. Put in the new NClean backend and the new panel, and restart the backend.
5. Make sure the stores come back when the server restarts: `pm2 save` and `pm2 startup`.
6. Create a test store and sign in with its details. Then switch it off.

**After creating a store**, press **Open its Super Admin** in the list: it signs you in without a password, and **Back to NClean** brings you back. Check the prices of the two plans there. SMS and your Razorpay keys need nothing. The owner adds the store's own payment keys in the panel, under Settings → Online payments.

- **Back up every day:** all `nclean_store_…` databases and `/var/www/nclean-trials/service/stores`. The folder holds each store's keys: without it, saved payment settings can't be read.
- **After a backend update**, do the same in `/var/www/nclean-trials/backend`, back up, then `node prepare.js` and `pm2 restart nclean-trials`. All stores stop for some seconds.
- **Switch off** stops a store and deletes nothing. Nothing on the page deletes a store.
- A store on a server of its own is still made with `new-client.js` (`laundry-directory/README.md`).
- An earlier trial customer: also fill in the new Company Code under Trial sign-ups, so the website opens this store. The trial's data is not moved.
