const { toPaise, fromPaise, isAmount } = require('./money');

/** Clothes billed by weight: worked out in whole grams and paise, the same way in the panel and the owner app. */
const MAX_KG = 1000;

const given = (v) => v !== undefined && v !== null && v !== '';

/**
 * { kg, kgRate, price } of a line sent with its weight and the price of 1 kg; null when it has no weight.
 * fail(message): makes the error to throw.
 */
const byWeight = ({ kg, kgRate }, name, fail, maxPrice = 100000) => {
  if (!given(kg)) return null;
  const grams = Math.round(Number(kg) * 1000);
  if (typeof kg === 'boolean' || !(grams >= 1 && grams <= MAX_KG * 1000)) throw fail(`${name}: the weight must be from 0.001 to ${MAX_KG} kg`);
  if (!isAmount(kgRate, maxPrice)) throw fail(`${name}: enter the price of 1 kg`);
  const paise = Math.round((grams * toPaise(kgRate)) / 1000);
  if (paise > maxPrice * 100) throw fail(`${name}: the price must be from 0 to ${maxPrice}`);
  return { kg: grams / 1000, kgRate: fromPaise(toPaise(kgRate)), price: fromPaise(paise) };
};

module.exports = { byWeight };
