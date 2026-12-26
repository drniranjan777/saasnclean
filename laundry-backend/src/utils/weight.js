const { toPaise, fromPaise, isAmount } = require('./money');

/** Clothes billed by weight: worked out in whole grams and paise, the same way in the panel and the owner app. */
const MAX_KG = 1000;
const MAX_PIECES = 1000;

const given = (v) => v !== undefined && v !== null && v !== '';

/**
 * { kg, kgRate, price, pieces } of a line sent with its weight and the price of 1 kg; null when it has no weight.
 * pieces: how many clothes are in it, null when they weren't counted.
 * fail(message): makes the error to throw.
 */
const byWeight = ({ kg, kgRate, pieces }, name, fail, maxPrice = 100000) => {
  if (!given(kg)) return null;
  const grams = Math.round(Number(kg) * 1000);
  if (typeof kg === 'boolean' || !(grams >= 1 && grams <= MAX_KG * 1000)) throw fail(`${name}: the weight must be from 0.001 to ${MAX_KG} kg`);
  if (!isAmount(kgRate, maxPrice)) throw fail(`${name}: enter the price of 1 kg`);
  const count = given(pieces) && Number(pieces) !== 0 ? Number(pieces) : null;
  if (count !== null && (typeof pieces === 'boolean' || !Number.isInteger(count) || count < 1 || count > MAX_PIECES)) throw fail(`${name}: the number of clothes must be from 1 to ${MAX_PIECES}`);
  const paise = Math.round((grams * toPaise(kgRate)) / 1000);
  if (paise > maxPrice * 100) throw fail(`${name}: the price must be from 0 to ${maxPrice}`);
  return { kg: grams / 1000, kgRate: fromPaise(toPaise(kgRate)), price: fromPaise(paise), pieces: count };
};

module.exports = { byWeight };
