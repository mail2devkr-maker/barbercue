-- Undoes 20270112000000_app_phones. Deploy the server version without the counter first; the counts are lost.
BEGIN;
DROP TABLE "app_phones";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270112000000_app_phones';
COMMIT;
