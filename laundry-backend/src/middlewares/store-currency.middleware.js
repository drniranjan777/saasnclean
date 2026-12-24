const account = require('../services/store-account.service');
const { TAX } = require('../config/store-country');
const { swapTax } = require('../utils/tax');

/**
 * Messages, notes, reports and bills are written with ₹. A business in another country gets its own currency sign in
 * their place, in everything this server answers (saved notes too, so older and newer ones read the same).
 * The same goes for the name of its tax: GST and GSTIN are VAT and TRN in the UAE.
 * Our own plans keep the currency they are sold in, and our website's texts are left as they are written.
 */
const OWN_CURRENCY = /\/(store-subscription|store-account|website)(\/|\?|$)/;
const swapSign = (text, symbol) => (text.includes('₹') ? text.split('₹').join(symbol) : text);

const storeCurrency = async (req, res, next) => {
  try {
    const { currency, symbol } = account.countryView(await account.readAccount());
    if ((currency !== 'INR' || TAX.name !== 'GST') && !OWN_CURRENCY.test(req.originalUrl)) {
      const send = res.send.bind(res);
      res.send = (body) => send(typeof body === 'string' ? swapTax(swapSign(body, symbol)) : body);
    }
  } catch { /* the answer itself will say what is wrong */ }
  next();
};

module.exports = { storeCurrency, swapSign };
