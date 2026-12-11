/**
 * Admin login for the setup and test scripts, read from laundry-backend/.env (never hardcoded):
 *   ADMIN_EMAIL     (optional, default admin@expresslaundry.com)
 *   ADMIN_PASSWORD  (required, at least 8 characters)
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@expresslaundry.com').trim();

/** The admin password from .env; stops the script with a clear message when it isn't set. */
function requireAdminPassword() {
  const password = process.env.ADMIN_PASSWORD || '';
  if (password.length < 8) {
    console.error('Set ADMIN_PASSWORD (at least 8 characters) in laundry-backend/.env first. See .env.example.');
    process.exit(1);
  }
  return password;
}

module.exports = { ADMIN_EMAIL, requireAdminPassword };
