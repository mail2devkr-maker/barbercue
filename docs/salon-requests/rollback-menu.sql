-- Rollback of 20270108000000_salon_request_menu. Redeploy the version before it first and take a backup:
-- it removes the price lists and the names, numbers and spans of time customers gave.
BEGIN;
DROP TABLE IF EXISTS "sr_services", "sr_google_places", "sr_google_use";
ALTER TABLE "sr_requests" DROP COLUMN IF EXISTS "wantedUntil", DROP COLUMN IF EXISTS "listPrice", DROP COLUMN IF EXISTS "listPriceFrom", DROP COLUMN IF EXISTS "customerName", DROP COLUMN IF EXISTS "customerPhone";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270108000000_salon_request_menu';
COMMIT;
