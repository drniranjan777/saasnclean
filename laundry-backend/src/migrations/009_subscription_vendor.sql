-- MV-6: per-merchant customer subscription (wash) plans.
-- Each merchant owns its own subscription plans; a customer's subscription is tagged with the merchant
-- whose plan they bought, so a merchant sees only its own plans and its own subscribers:
--   * subscription_plans.vendor_id   — the merchant that offers the wash plan
--   * user_subscriptions.vendor_id   — the merchant whose plan the customer subscribed to (from the plan)
-- These are DECIMAL(rupee) customer wash-plans, distinct from the SaaS vendor tiers (saas_plans).
-- Existing rows are pre-marketplace, so they backfill to the default vendor (NCLEAN). Idempotent.

ALTER TABLE subscription_plans  ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
ALTER TABLE user_subscriptions  ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);

-- Plans: backfill to NCLEAN (or the earliest vendor if NCLEAN is absent).
UPDATE subscription_plans SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;

-- Subscriptions: inherit the vendor of the plan they bought; fall back to NCLEAN if the plan is missing.
UPDATE user_subscriptions us SET vendor_id = sp.vendor_id
  FROM subscription_plans sp WHERE sp.id = us.plan_id AND us.vendor_id IS NULL;
UPDATE user_subscriptions SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;

CREATE INDEX IF NOT EXISTS subscription_plans_vendor_idx ON subscription_plans (vendor_id);
CREATE INDEX IF NOT EXISTS user_subscriptions_vendor_idx ON user_subscriptions (vendor_id);
