/**
 * Money helpers. Amounts are worked out in whole paise (integers) so totals never pick up floating-point
 * error, then turned back into rupees with 2 decimals for the DECIMAL(10,2) columns and the API.
 */
const toPaise = (rupees) => {
  const n = Number(rupees);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
};

const fromPaise = (paise) => Math.round(paise) / 100;

/** Rupee amount rounded to 2 decimals (via paise) */
const rupees = (value) => fromPaise(toPaise(value));

const sumPaise = (values) => values.reduce((total, v) => total + toPaise(v), 0);

/** A valid money input: a finite number from 0 to max (rupees) */
const isAmount = (value, max = 1000000) => {
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') return false;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= max;
};

/**
 * GST on an amount in paise. mode 'exclusive' adds tax on top; 'inclusive' takes it out of the amount.
 * CGST and SGST split the tax; any odd paisa goes to CGST so the parts always add up to the tax.
 */
const gstOn = (amountPaise, ratePercent, mode = 'exclusive') => {
  const rate = Number(ratePercent) || 0;
  if (rate <= 0 || amountPaise <= 0) return { taxable: amountPaise, tax: 0, cgst: 0, sgst: 0, gross: amountPaise };
  let taxable;
  let tax;
  if (mode === 'inclusive') {
    taxable = Math.round((amountPaise * 100) / (100 + rate));
    tax = amountPaise - taxable;
  } else {
    taxable = amountPaise;
    tax = Math.round((amountPaise * rate) / 100);
  }
  const sgst = Math.floor(tax / 2);
  return { taxable, tax, cgst: tax - sgst, sgst, gross: taxable + tax };
};

/** Round to the nearest rupee: returns { total, roundOff } in paise */
const roundToRupee = (paise) => {
  const total = Math.round(paise / 100) * 100;
  return { total, roundOff: total - paise };
};

module.exports = { toPaise, fromPaise, rupees, sumPaise, isAmount, gstOn, roundToRupee };
