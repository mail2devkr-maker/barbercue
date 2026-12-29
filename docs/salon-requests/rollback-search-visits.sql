-- Rollback of 20270111000000_search_visits. Redeploy the version before it first. Only the counts of visits from
-- search engines are lost.
BEGIN;
DROP TABLE IF EXISTS "search_visits";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270111000000_search_visits';
COMMIT;
