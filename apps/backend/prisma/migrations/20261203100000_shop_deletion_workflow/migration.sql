-- Shop deletion workflow (owner decision 3 Dec 2026): request -> platform-admin confirm/cancel ->
-- restorable for 30 days. Nullable columns only; no data is changed or removed.

-- AlterTable
ALTER TABLE "salons" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedById" TEXT,
ADD COLUMN     "deletionReason" TEXT,
ADD COLUMN     "deletionRequestedAt" TIMESTAMP(3),
ADD COLUMN     "deletionRequestedById" TEXT,
ADD COLUMN     "statusBeforeDeletion" "SalonStatus";
