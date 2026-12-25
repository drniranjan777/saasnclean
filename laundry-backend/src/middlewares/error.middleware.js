const logger = require('../utils/logger');

// Database refusals caused by what was sent (PostgreSQL error codes)
const BAD_VALUE = /^22/; // not a valid id, number, date or text
const KNOWN = {
  23505: [409, 'This already exists.'],
  23503: [409, 'This is linked to something that does not exist, or is still in use.'],
  23502: [422, 'Some required details are missing.'],
  23514: [422, 'Some of the details are not valid. Please check and try again.'],
};

/** The status and the message people may see. Unexpected errors are only in the log: they can name tables and files. */
const answerFor = (err) => {
  const status = err.statusCode || err.status;
  if (status >= 400 && status < 600) return [status, err.message || 'Request failed'];
  const code = String(err.original?.code || err.parent?.code || '');
  if (KNOWN[code]) return KNOWN[code];
  if (BAD_VALUE.test(code) || err.name === 'SequelizeValidationError') return [422, 'Some of the details are not valid. Please check and try again.'];
  return [500, 'Something went wrong. Please try again.'];
};

const errorHandler = (err, req, res, next) => {
  const [status, message] = answerFor(err);
  if (status >= 500 || !(err.statusCode || err.status)) logger.error(`${req.method} ${req.path}: ${err.message}`, { stack: err.stack });
  if (res.headersSent) return next(err);
  return res.status(status).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === 'development' && status >= 500 && { stack: err.stack }),
  });
};

const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.originalUrl}`,
  });
};

module.exports = { errorHandler, notFoundHandler };
