-- 45-day trial start (the end uses the existing "trialEndsAt"). Schema only: the Rs 499 pack
-- row is created by the application (SalonSubscriptionService), so no data changes here.
-- Rollback: ALTER TABLE "salons" DROP COLUMN "trialStartedAt";
ALTER TABLE "salons" ADD COLUMN "trialStartedAt" TIMESTAMP(3);
