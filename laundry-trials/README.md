# Trial stores

Everyone who signs up on ncleanpos.com gets a store of their own on stores.ncleanpos.com. This service makes and runs
them. The steps for the server are in `deploy/ncleanpos.com/STEPS.md`.

- **A trial is a real store:** its own database (`nclean_trial_<code>`), secrets, pictures and Company Code (`T` and 8
  more). No trial sees another one, or a real client.
- **It runs only while used:** the first visit starts its backend, 15 quiet minutes stop it.
- **The backend is a copy** of `laundry-backend` without a `.env`. A folder with a `.env` is a real store's and is refused.
- **Signing in:** the website hands the owner a pass that works once, for 3 minutes. The email and password of the sign-up
  work too, in the panel and the owner app with the Company Code. A password changed later on the website is not changed
  in the store.
- **At the end** the store locks itself; 7 days later it no longer opens. Nothing is deleted by itself.

| Address | For |
| --- | --- |
| `/trials/<CODE>/…` | The panel and the apps, through nginx. The only one open to the internet |
| `/clients/<CODE>` | The Company Code service |
| `/open`, `/state` | Our website's backend, with `TRIALS_TOKEN` |
| `/health` | How many stores are awake |

```
node prepare.js   # before the first start and after every backend update: updates all trial databases
node server.js
npm test
```
