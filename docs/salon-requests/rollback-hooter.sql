-- Rollback of 20270109000000_booking_hooter. Redeploy the version before it first.
-- It removes the laptops' codes and the record of who took which booking.
BEGIN;
DROP TABLE IF EXISTS "sr_takes", "sr_hooters";
ALTER TABLE "sr_requests" DROP COLUMN IF EXISTS "takenById", DROP COLUMN IF EXISTS "takenByName", DROP COLUMN IF EXISTS "takenHooterId", DROP COLUMN IF EXISTS "takenAt";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270109000000_booking_hooter';
COMMIT;
