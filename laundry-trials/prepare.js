/** Once before the first start, and after every update of BACKEND_DIR:  node prepare.js */
const { createStores } = require('./stores');

(async () => {
  const stores = createStores(require('./config').fromFile());
  await stores.prepare(console.log);
  stores.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
