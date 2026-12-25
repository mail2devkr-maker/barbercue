-- Customers who asked to be told when a time opens on a day at a shop. New table only.
CREATE TABLE "slot_waits" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "serviceIds" TEXT[],
    "staffId" TEXT,
    "knownStarts" TIMESTAMP(3)[],
    "toldCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slot_waits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "slot_waits_salonId_day_customerId_key" ON "slot_waits"("salonId", "day", "customerId");
CREATE INDEX "slot_waits_customerId_idx" ON "slot_waits"("customerId");
CREATE INDEX "slot_waits_day_idx" ON "slot_waits"("day");

ALTER TABLE "slot_waits" ADD CONSTRAINT "slot_waits_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "slot_waits" ADD CONSTRAINT "slot_waits_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
