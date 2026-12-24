const { TAX } = require('../config/store-country');

/**
 * The words for the store's tax. Everything is written with India's (GST, GSTIN); a store with another tax gets its own
 * in what this server answers (see store-currency.middleware.js), as it gets its own currency sign.
 */
const swapTax = (text) => (TAX.name === 'GST' ? text : text.replace(/\bGSTIN\b/g, TAX.id).replace(/\bGST\b/g, TAX.name));

/** The store's tax number as it is kept: a TRN is only digits, however it was typed */
const cleanTaxId = (value) => (TAX.idDigits ? value.replace(/[\s-]/g, '') : value);

/** What is wrong with a tax number (null when nothing is, or when it is left empty). A GSTIN is taken as typed. */
const taxIdProblem = (value) => (TAX.idDigits && value && !new RegExp(`^\\d{${TAX.idDigits}}$`).test(value) ? `The ${TAX.id} must be ${TAX.idDigits} digits` : null);

module.exports = { swapTax, cleanTaxId, taxIdProblem };
