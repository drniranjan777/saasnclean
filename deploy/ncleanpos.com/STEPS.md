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
2. अपने email से sign up करें, code डालें, dashboard में test order बनाएँ. वही sign-up Super Admin → Website → Trial sign-ups में दिखे.
3. Super Admin में किसी पन्ने का एक शब्द बदलकर Publish करें: 10-20 seconds में website पर दिखे.

## Trial के अपने-आप बनने वाले stores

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

जाँच: नया sign up करें. "Opening your store" के बाद `stores.ncleanpos.com/orders` खुले.

- **Backend update करने पर:** `/var/www/nclean-trials/backend` में भी नया code डालें, `npm ci --include=dev`, फिर service folder में `node prepare.js` और `pm2 restart nclean-trials`.
- **Logout:** trial का मालिक panel से logout करे तो `ncleanpos.com` का login page खुलता है. असली clients और staff को panel का अपना login page ही मिलता है.
- **Trial खत्म होने पर** store खुद lock हो जाता है. Data अपने-आप नहीं मिटता. Super Admin से दिए 7 और दिन या Block store पर भी लागू होते हैं.
- **कुल 300 trials** तक बनते हैं (`MAX_STORES`). Backup में `/var/www/nclean-trials/service/stores` और `nclean_trial_…` databases भी रखें.
- Bahrain, Kenya, Kuwait, Malaysia, Nigeria, Oman और South Africa का panel अभी नहीं बना है. इन देशों के लोगों को website वाला छोटा dashboard ही मिलता है.
- `TRIALS_URL` खाली करके backend restart करें तो सबको पहले जैसा छोटा dashboard मिलेगा.

## असली store देना

ग्राहक plan माँगे तो `new-client.js` से उसका store बनाएँ, फिर Trial sign-ups में उसका Company Code भरें.
इसके बाद website से login करने पर trial की जगह यही store खुलता है. Trial का data इसमें अपने-आप नहीं आता.
