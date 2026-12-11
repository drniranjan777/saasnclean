-- SA-4: payout cadence on plans + per-vendor snapshot. Stored as VARCHAR (validated in app)
-- to avoid Postgres enum-type DDL; idempotent via ADD COLUMN IF NOT EXISTS.
ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS payout_cadence VARCHAR(10) NOT NULL DEFAULT 'weekly';
ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS min_payout_paise BIGINT NOT NULL DEFAULT 0;
ALTER TABLE vendor_subscriptions ADD COLUMN IF NOT EXISTS payout_cadence_snapshot VARCHAR(10);
