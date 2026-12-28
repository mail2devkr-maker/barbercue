-- Rollback of 20270107000000_salon_requests. First set SALON_REQUESTS_ENABLED=false and redeploy, take a
-- backup, then run this. It removes salons' answers, calls and customers' requests for good.
BEGIN;
DROP TABLE IF EXISTS "sr_calls", "sr_requests", "sr_listings" CASCADE;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270107000000_salon_requests';
COMMIT;
