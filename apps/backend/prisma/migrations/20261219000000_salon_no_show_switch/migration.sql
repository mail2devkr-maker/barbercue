-- No-show is off for every shop (owner decision, 19 Dec 2026); each owner can switch it on.
-- Rollback: ALTER TABLE "salons" DROP COLUMN "noShowEnabled";
ALTER TABLE "salons" ADD COLUMN "noShowEnabled" BOOLEAN NOT NULL DEFAULT false;
