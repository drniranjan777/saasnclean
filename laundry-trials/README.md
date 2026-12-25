# Trial, demo and clients' stores

This service keeps the **clients' stores** made in the Super Admin, the **demo stores**, and the stores of the free trials from before sign-up was closed.
It makes and runs them. The steps for the server are in `deploy/ncleanpos.com/STEPS.md`.

- **A trial is a real store:** its own database (`nclean_trial_<code>`), secrets, pictures and Company Code (`T` and 8
  more). No trial sees another one, or a real client.
- **A client's store** (Super Admin → Website → Stores) has the Company Code we choose, the database `nclean_store_<code>` and
  the address `/store/<CODE>`. It always runs, starts again by itself, and never ends or loses data by itself.
- **A trial runs only while used:** the first visit starts its backend, 15 quiet minutes stop it.
- **The backend is a copy** of `laundry-backend` without a `.env`. A folder with a `.env` is a real store's and is refused.
- **Signing in:** the website hands the owner a pass that works once, for 3 minutes. The email and password of the sign-up
  work too, in the panel and the owner app with the Company Code. A password changed later on the website is not changed
  in the store.
- **The visitors' demo stores**, `DEMOIN` and `DEMOAE`, open from ncleanpos.com after an email code. `server.js` lets nothing be
  saved in them. They are made on their own and again every 6 hours in the daytime, never while someone is in one.
- **Our own demo store** has the Company Code `DEMO`, no end and no plan to pay. Super Admin → Website → Demo requests opens and
  resets it: a reset makes its database anew and fills it (`laundry-backend/scripts/demo-data.js`). Its password stays.
- **At the end** a trial's store locks itself; 7 days later it no longer opens. Nothing is deleted by itself.

- **Login codes by SMS** go through our own server, which has the provider's keys: each store gets a token for itself alone
  (`laundry-backend/src/services/store-sms.service.js`). Demo stores send none.
- **Our Super Admin** opens a client's store from the list with a pass that works once, for 3 minutes.

| Address | For |
| --- | --- |
| `/trials/<CODE>/…`, `/store/<CODE>/…` | The panel and the apps, through nginx. The only ones open to the internet |
| `/clients/<CODE>` | The Company Code service |
| `/open`, `/state`, `/demo`, `/stores` | Our website's backend, with `TRIALS_TOKEN` |
| `/health` | How many stores are awake |

```
node prepare.js   # before the first start and after every backend update: updates the databases of all stores
node server.js
npm test
```
