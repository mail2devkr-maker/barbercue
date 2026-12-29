-- Price lists of salons that have not joined, and the span of time, name and number of a request.
-- Additive: one new table, five new columns, one wider text column. Rollback: docs/salon-requests/rollback-menu.sql
CREATE TABLE "sr_services" (
    "id" UUID NOT NULL,
    "prospectId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "groupName" VARCHAR(60),
    "price" INTEGER NOT NULL,
    "priceFrom" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "source" VARCHAR(300),
    "checkedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sr_services_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sr_services_prospectId_position_idx" ON "sr_services"("prospectId", "position");
ALTER TABLE "sr_services" ADD CONSTRAINT "sr_services_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "li_prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sr_requests" ALTER COLUMN "service" SET DATA TYPE VARCHAR(400);
ALTER TABLE "sr_requests" ADD COLUMN "wantedUntil" TIMESTAMPTZ(6), ADD COLUMN "listPrice" INTEGER, ADD COLUMN "listPriceFrom" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "customerName" VARCHAR(80), ADD COLUMN "customerPhone" VARCHAR(20);
