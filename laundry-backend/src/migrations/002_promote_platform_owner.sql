-- SA-0: promote the platform owner to super_admin so they can reach the Platform
-- console. Guarded by role = 'admin' so it only ever touches the existing owner and is
-- a no-op once promoted. The password is not touched. Runs after 001 has committed, so
-- the new enum value is usable here.
UPDATE users
   SET role = 'super_admin', updated_at = now()
 WHERE email = 'admin@expresslaundry.com'
   AND role = 'admin';
