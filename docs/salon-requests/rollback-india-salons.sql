-- Rollback of 20270113000000_india_salons. Redeploy the version before it first.
-- Salons taken from the list would become visible with "teamOnly" gone: they are deleted with their calls and photos.
BEGIN;
DELETE FROM "li_prospects" p USING "sr_listings" r WHERE r."prospectId" = p."id" AND r."teamOnly";
DROP TABLE "sr_india_salons";
ALTER TABLE "sr_listings" DROP COLUMN "teamOnly";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270113000000_india_salons';
COMMIT;
