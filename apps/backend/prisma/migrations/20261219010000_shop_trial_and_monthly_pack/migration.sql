-- 45-day trial start (end uses the existing "trialEndsAt") and the Rs 499 / 30 day pack.
-- Rollback: ALTER TABLE "salons" DROP COLUMN "trialStartedAt"; DELETE FROM "plans" WHERE "name" = 'FastQue Monthly';
ALTER TABLE "salons" ADD COLUMN "trialStartedAt" TIMESTAMP(3);
INSERT INTO "plans" ("id", "name", "priceMonthly", "isActive")
VALUES (gen_random_uuid()::text, 'FastQue Monthly', 499, true)
ON CONFLICT ("name") DO NOTHING;
