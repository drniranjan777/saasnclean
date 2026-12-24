/** Public base URL of this server (PUBLIC_BASE_URL in production, else this request's host) */
const baseUrl = (req) => (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

module.exports = { baseUrl };
