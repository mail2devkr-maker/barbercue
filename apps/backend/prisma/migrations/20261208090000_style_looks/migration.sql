-- AI Style Gallery: customer look pictures + the look chosen for a booking / queue visit. Additive only.
CREATE TABLE "style_looks" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "imageKey" VARCHAR(200) NOT NULL,
    "imageType" VARCHAR(40) NOT NULL,
    "label" VARCHAR(80),
    "useNext" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "style_looks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "style_looks_customerId_createdAt_idx" ON "style_looks"("customerId", "createdAt");
-- At most one "use for my next visit" look per customer.
CREATE UNIQUE INDEX "style_looks_one_next_per_customer" ON "style_looks"("customerId") WHERE "useNext";
ALTER TABLE "style_looks" ADD CONSTRAINT "style_looks_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bookings" ADD COLUMN "styleLookId" TEXT;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_styleLookId_fkey" FOREIGN KEY ("styleLookId") REFERENCES "style_looks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "bookings_styleLookId_idx" ON "bookings"("styleLookId");

ALTER TABLE "queue_entries" ADD COLUMN "styleLookId" TEXT;
ALTER TABLE "queue_entries" ADD CONSTRAINT "queue_entries_styleLookId_fkey" FOREIGN KEY ("styleLookId") REFERENCES "style_looks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "queue_entries_styleLookId_idx" ON "queue_entries"("styleLookId");
