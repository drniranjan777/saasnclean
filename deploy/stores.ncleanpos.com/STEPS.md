# stores.ncleanpos.com को live करना

इस folder में सब तैयार है: `panel` (admin panel), `directory` (Company Code service), `backend` (नया backend) और `nginx.conf`.
`stores.ncleanpos.com` पहले से NClean वाले server पर जाता है, बस https लगाना बाकी है.

नीचे के commands Ubuntu/Debian, nginx और pm2 मानकर लिखे हैं. अगर server पर hosting panel (cPanel, CloudPanel आदि) है, तो nginx
और SSL वाला काम उसी panel से करें.

## 1. Panel और Company Code service

`panel` और `directory` को server पर `/var/www/stores.ncleanpos.com/` में डालें, फिर:

```
cd /var/www/stores.ncleanpos.com/directory
sudo ss -ltnp | grep 5050        # कुछ न दिखे, यानी port खाली है
TRUST_PROXY=1 PORT=5050 pm2 start server.js --name company-codes
pm2 save
curl http://127.0.0.1:5050/clients/NCLEAN
```

आखिरी command में `nclean.tallygen.com` दिखना चाहिए. Port 5050 खाली न हो तो दूसरा port लें और `nginx.conf` में भी वही लिखें.

`directory/clients.json` में सब clients की list रहेगी. **अगली बार update करते समय server वाली `clients.json` के ऊपर यहाँ वाली न डालें.**

## 2. nginx और https

`nginx.conf` को `/etc/nginx/sites-available/stores.ncleanpos.com` के नाम से रखें, फिर:

```
sudo ln -s /etc/nginx/sites-available/stores.ncleanpos.com /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d stores.ncleanpos.com
```

`nginx -t` में error आए तो आगे न बढ़ें.

**अगर site पहले से live है:** पूरी file न बदलें, वरना certbot की https वाली lines हट जाएँगी. सिर्फ़
`location = /manifest.webmanifest { … }` वाला हिस्सा server वाली file में जोड़ें, फिर `nginx -t` और `reload`.
`panel` folder की पुरानी files हटाकर नई डालें.

## 3. NClean का backend

पहले backup लें: database (`pg_dump`), `.env` और `uploads`.

1. `backend` folder की files NClean के मौजूदा backend folder में डालें. वहाँ की `.env` और `uploads` को न छेड़ें.
2. उसकी `.env` में ये lines बदलें या जोड़ें:

   ```
   CORS_ORIGIN=https://stores.ncleanpos.com
   APP_NAME=NClean
   SUPPORT_PHONE=+91__________
   SUPPORT_EMAIL=__________
   ```

   `SUPPORT_PHONE` ज़रूर भरें: अभी ग्राहकों के app में नकली number +919999999999 दिख रहा है.
3. ```
   npm ci --include=dev
   npm run migrate
   pm2 restart <NClean backend का नाम>
   ```

`https://nclean.tallygen.com` वाला पुराना panel भी चलता रहेगा.

`npm run migrate` से मौजूदा stores पर subscription **बंद** रहता है: कोई store अपने-आप lock नहीं होगा.

## 4. Subscription चालू करना

`https://stores.ncleanpos.com/superadmin/login` से login करके **Store subscription** खोलें:

1. **Plans by country** में store के देश का Monthly और Yearly दाम देख लें (India और UAE के पहले से भरे हैं; बदलें तो save करें).
2. **Your Razorpay account** में अपनी (हमारी कंपनी की) Razorpay keys डालें. वहीं लिखा Webhook URL अपने Razorpay
   dashboard में जोड़ें, events: `payment.captured`, `order.paid`.
3. दोनों हो जाएँ, तभी **7 दिन का trial** शुरू करें या आखिरी तारीख भरें. बिना keys के मालिक renew नहीं कर पाएगा.
4. INR के अलावा किसी currency (जैसे AED) में पैसे लेने हों तो Razorpay से International Payments चालू करवाएँ.

नए clients (`new-client.js`) का trial अपने-आप शुरू होता है. UAE का client बनाते समय `--country AE` ज़रूर लिखें.

## 5. जाँच

1. `https://stores.ncleanpos.com/clients/NCLEAN` खोलें: NClean का नाम और address दिखे.
2. `https://stores.ncleanpos.com` पर Company Code `NCLEAN` और अपने पुराने email/password से login करें.
3. `https://stores.ncleanpos.com/superadmin/login` पर भी code `NCLEAN` से login करें.
4. नया owner app (`NCleanPOS-Owner-1.1.0-all-clients.apk`) install करके उसी code से login करें.
5. Panel को Chrome या Edge में खोलें: ऊपर account menu में **Install the app on this computer** दिखे. उससे desktop पर app बन जाता है.

नया client जोड़ने का तरीका `directory/README.md` में है.
