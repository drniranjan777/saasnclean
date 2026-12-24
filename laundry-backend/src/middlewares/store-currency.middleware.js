const account = require('../services/store-account.service');

/**
 * Messages, notes, reports and bills are written with ₹. A business in another country gets its own currency sign in
 * their place, in everything this server answers (saved notes too, so older and newer ones read the same).
 * Our own plans keep the currency they are sold in.
 */
const OWN_CURRENCY = /\/(store-subscription|store-account)(\/|\?|$)/;
const swapSign = (text, symbol) => (text.includes('₹') ? text.split('₹').join(symbol) : text);

const storeCurrency = async (req, res, next) => {
  try {
    const { currency, symbol } = account.countryView(await account.readAccount());
    if (currency !== 'INR' && !OWN_CURRENCY.test(req.originalUrl)) {
      const send = res.send.bind(res);
      res.send = (body) => send(typeof body === 'string' ? swapSign(body, symbol) : body);
    }
  } catch { /* the answer itself will say what is wrong */ }
  next();
};

module.exports = { storeCurrency, swapSign };
