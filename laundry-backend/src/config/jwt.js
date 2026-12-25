const jwt = require('jsonwebtoken');
const env = require('./env');

const generateToken = (payload) => {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
};

const generateRefreshToken = (payload) => {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, { expiresIn: env.JWT_REFRESH_EXPIRES_IN });
};

const verifyToken = (token) => {
  return jwt.verify(token, env.JWT_SECRET);
};

const verifyRefreshToken = (token) => {
  return jwt.verify(token, env.JWT_REFRESH_SECRET);
};

/** The one-time pass into a trial store. Signed with a key of its own, so it is never taken for a session, nor one for it. */
const verifyTrialTicket = (ticket) => {
  const pass = jwt.verify(String(ticket || ''), `${env.JWT_SECRET}.trial-login`, { algorithms: ['HS256'], maxAge: '5m' });
  if (pass.use !== 'trial-login' || !pass.jti) throw new Error('Not a trial pass');
  return pass;
};

/** The one-time pass of our Super Admin into a client's store (Website → Stores → Open its Super Admin). A key of its own too. */
const verifySuperTicket = (ticket) => {
  const pass = jwt.verify(String(ticket || ''), `${env.JWT_SECRET}.superadmin-login`, { algorithms: ['HS256'], maxAge: '5m' });
  if (pass.use !== 'superadmin-login' || !pass.jti) throw new Error('Not a Super Admin pass');
  return pass;
};

module.exports = { verifySuperTicket, verifyTrialTicket, generateToken, generateRefreshToken, verifyToken, verifyRefreshToken };
