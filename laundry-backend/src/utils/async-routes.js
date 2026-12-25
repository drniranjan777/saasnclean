/**
 * Express 4 does not wait for async route handlers: an error in one that has no try/catch is an unhandled rejection,
 * which stops the whole server. This sends it to the error handler instead, for every route. Load before any router.
 */
const Layer = require('express/lib/router/layer');

Layer.prototype.handle_request = function handleRequest(req, res, next) {
  const fn = this.handle;
  if (fn.length > 3) return next(); // an error handler
  try {
    const result = fn(req, res, next);
    if (result && typeof result.catch === 'function') result.catch((err) => next(err || new Error('Request failed')));
  } catch (err) {
    next(err);
  }
  return undefined;
};
