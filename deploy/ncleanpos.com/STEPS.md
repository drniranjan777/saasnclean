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

## असली store देना

Trial का dashboard अलग और छोटा है. ग्राहक plan माँगे तो `new-client.js` से उसका store बनाएँ, फिर Trial sign-ups में उसका Company Code भरें.
उसके dashboard में "store खोलें" वाला link आ जाता है.
