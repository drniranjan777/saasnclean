-- SA-0: add the super_admin value to the users.role enum.
-- Separate from the promotion (002) because Postgres will not let a newly added enum
-- value be used in the same transaction that added it. IF NOT EXISTS makes this a no-op
-- on re-run.
ALTER TYPE enum_users_role ADD VALUE IF NOT EXISTS 'super_admin';
