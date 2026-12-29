-- Rollback of 20270110000000_salon_own_photos. Switch the customers' side off and redeploy the version before it first:
-- that version shows every salon, also without a photo. The picture files stay in the storage.
BEGIN;
DROP TABLE IF EXISTS "sr_photos";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270110000000_salon_own_photos';
COMMIT;
