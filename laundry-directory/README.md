# Company directory

One admin panel and one owner app serve every client. Each client has a server and database of its own; this small
service turns the **Company Code** typed at sign-in into that client's server address. It stores no customer data and no
passwords. It needs Node 18 or newer and nothing else.

```
node client.js add NCLEAN "NClean" https://nclean.example.com/api/v1
node client.js list
node client.js set-url NCLEAN https://new-address.example.com/api/v1
node client.js disable NCLEAN      # no new sign-ins to the panel and the owner app
node client.js enable NCLEAN
node server.js                     # http://127.0.0.1:5050
npm test
```

The list is kept in `clients.json` beside the service (`CLIENTS_FILE` changes the place). Back it up. Changes work at
once, without a restart.

`disable` stops **new** sign-ins only. People already signed in stay in, and the client's customer app keeps working; to
stop everything, stop that client's server. After `set-url`, people sign in again to move to the new address, so keep the
old address working until they have.

With `TRIALS_URL` set (e.g. `http://127.0.0.1:5070`), a code that is not in the list is looked up in `laundry-trials`: the stores
made in the Super Admin, demos and earlier trials. A client in the list always comes first.

## Put it live

The panel and this service share one address, `https://stores.ncleanpos.com`: nginx sends `/clients/` here and everything
else to the panel's files. `deploy/stores.ncleanpos.com` holds a ready package with the steps.

1. Run `node server.js` with a process manager (e.g. pm2) behind nginx, on an https address such as
   `https://stores.ncleanpos.com`. Set `TRUST_PROXY=1` and have nginx send
   `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, or all visitors share one limit of 30 tries a minute.
2. Build the admin panel: `npm run build` (the address is in `laundry-admin/.env.production`), and publish `dist/` there.
3. Build the owner app with `env/prod.json` (see its README).

Without that address the panel and the owner app work for a single client, as before.

## Add a client

The short way is Super Admin → Website → Stores → Create store (`deploy/ncleanpos.com/STEPS.md`). The steps below are for a client on
a server or address of its own.

1. **Server:** copy `laundry-backend` to a new folder on the server, without `.env`, `node_modules` and `uploads`. In it:

   ```
   npm ci --include=dev
   node scripts/new-client.js --code FRESHWASH --name "Fresh Wash" --api https://freshwash.example.com --panel https://stores.ncleanpos.com --port 5003 --owner owner@freshwash.com --super you@yourcompany.com --phone 9812345678 --email help@freshwash.com
   ```

   For a business outside India add `--country AE` (or SA, QA, US, GB, CA, AU, SG) and write `--phone` in full, e.g.
   `+971501234567`. The country decides the currency, the clock, the payment gateways the owner can connect and, in the
   Gulf, the choice of Arabic in the panel. Give it now: the clock cannot be changed later from the Super Admin.

   `--panel` is the address of the shared admin panel, `--phone` and `--email` are the client's support contacts. It asks
   for the PostgreSQL password, then makes the `.env` (with new secrets and passwords), the database, the tables, both
   sign-ins, pickup times and a small sample catalogue. It refuses a folder or a database that is already in use. If it
   stops half way: `node scripts/new-client.js --resume`.
2. Start `node server.js` with the process manager, and point the client's https address at its port in nginx (with
   `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`).
3. **Code:** `node client.js add FRESHWASH "Fresh Wash" https://freshwash.example.com/api/v1`
4. **SMS:** NClean sends the login codes of every store. In the NClean backend's folder run
   `node scripts/store-sms-token.js FRESHWASH`, put the three lines it prints into this client's `.env` and restart it. Until
   then customers get no OTP.
5. **Subscription:** the new client starts on a 7-day trial. In the Super Admin, under *Store subscription*, set the
   Monthly and Yearly prices. What the owner pays goes into NClean's own Razorpay account, whose keys and webhook are
   only in NClean's own Super Admin; the three lines of step 4 are for this too. The panel warns the owner before the last day; after it, the
   panel and the owner app lock and the customer app takes no new orders until they renew.
6. **The owner**, in the panel or the owner app: check the sample **prices**, add the pincodes served, the store's address,
   the app pages (terms, privacy, about) and their own payment gateway keys. GST is off until the owner enters the GSTIN and
   switches it on.
7. **Customer app:** see "Clients" in `laundry-user-app/README.md`.

Back up every client's `.env`, database and `uploads` folder. Do not run `npm run seed`: it adds test customers and orders.
