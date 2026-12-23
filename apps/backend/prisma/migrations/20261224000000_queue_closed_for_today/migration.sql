-- Owner closes the live queue for the day; joins reopen by themselves once this moment has passed.
-- Rollback: ALTER TABLE "salons" DROP COLUMN "queueClosedUntil";
ALTER TABLE "salons" ADD COLUMN "queueClosedUntil" TIMESTAMP(3);
