-- Additive: feedback for Live Queue visits (no booking / possibly no account).
CREATE TABLE "queue_feedback" (
    "id" TEXT NOT NULL,
    "queueEntryId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "customerId" TEXT,
    "rating" INTEGER NOT NULL,
    "comment" VARCHAR(1000),
    "ownerResponse" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "queue_feedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "queue_feedback_queueEntryId_key" ON "queue_feedback"("queueEntryId");
CREATE INDEX "queue_feedback_salonId_createdAt_idx" ON "queue_feedback"("salonId", "createdAt");

ALTER TABLE "queue_feedback" ADD CONSTRAINT "queue_feedback_queueEntryId_fkey" FOREIGN KEY ("queueEntryId") REFERENCES "queue_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "queue_feedback" ADD CONSTRAINT "queue_feedback_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
