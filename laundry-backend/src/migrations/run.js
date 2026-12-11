/**
 * Lightweight, dependency-free SQL migration runner.
 *
 * The schema was originally created by sequelize.sync() (dev only), which creates
 * missing tables but will NOT add enum values or columns to existing tables. This
 * runner applies ordered, idempotent *.sql files in this directory and records each
 * in a schema_migrations table so re-runs are no-ops. Use it for production schema
 * changes (and to keep dev in step):
 *
 *   npm run migrate
 *
 * Each .sql file must be safe to run more than once (IF NOT EXISTS, guarded UPDATEs).
 * Files are applied in filename order, each in its own autocommit batch (no wrapping
 * transaction), so Postgres enum changes such as ALTER TYPE ... ADD VALUE work.
 */
const fs = require('fs');
const path = require('path');
const { sequelize } = require('../config/db');

async function migrate({ logger = console } = {}) {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ  NOT NULL DEFAULT now()
    );
  `);

  // .sql files run as raw SQL; .js files export an async fn(sequelize) and may use models
  // (e.g. Model.sync()) so a table's DDL always matches the model exactly. run.js is skipped.
  const files = fs
    .readdirSync(__dirname)
    .filter((f) => (f.endsWith('.sql') || f.endsWith('.js')) && f !== 'run.js')
    .sort();

  const [rows] = await sequelize.query('SELECT filename FROM schema_migrations');
  const done = new Set(rows.map((r) => r.filename));

  const applied = [];
  for (const file of files) {
    if (done.has(file)) {
      logger.log(`skip   ${file}`);
      continue;
    }
    logger.log(`apply  ${file}`);
    if (file.endsWith('.sql')) {
      await sequelize.query(fs.readFileSync(path.join(__dirname, file), 'utf8'));
    } else {
      const mod = require(path.join(__dirname, file));
      const fn = typeof mod === 'function' ? mod : mod.up;
      if (typeof fn !== 'function') throw new Error(`${file} must export an async function (or { up })`);
      await fn(sequelize);
    }
    await sequelize.query('INSERT INTO schema_migrations (filename) VALUES (:f)', {
      replacements: { f: file },
    });
    applied.push(file);
  }

  logger.log(`Migrations complete: ${applied.length} applied, ${files.length - applied.length} already present.`);
  return { applied, total: files.length };
}

// CLI entrypoint: connect, migrate, close. (When required from tests, none of this runs.)
if (require.main === module) {
  const { connectDB } = require('../config/db');
  connectDB()
    .then(() => migrate())
    .then(() => sequelize.close())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = { migrate };
