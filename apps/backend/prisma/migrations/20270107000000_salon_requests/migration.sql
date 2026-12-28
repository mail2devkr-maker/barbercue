-- Salons that have not joined FastQue: listing, calls and customers' requests (docs/salon-requests/).
-- Additive only: three new sr_* tables, no existing table changes. Rollback: docs/salon-requests/rollback.sql
CREATE TABLE "sr_listings" (
    "id" UUID NOT NULL,
    "prospectId" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'TO_CHECK',
    "openMinute" INTEGER,
    "closeMinute" INTEGER,
    "closedDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "priceNote" VARCHAR(300),
    "agreedAt" TIMESTAMPTZ(6),
    "noCalls" BOOLEAN NOT NULL DEFAULT false,
    "removalAskedAt" TIMESTAMPTZ(6),
    "removalReason" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sr_listings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sr_requests" (
    "id" UUID NOT NULL,
    "listingId" UUID,
    "salonName" VARCHAR(200) NOT NULL,
    "salonArea" VARCHAR(200),
    "customerId" TEXT NOT NULL,
    "service" VARCHAR(120) NOT NULL,
    "note" VARCHAR(300),
    "wantedAt" TIMESTAMPTZ(6) NOT NULL,
    "otherTime" TIMESTAMPTZ(6),
    "status" VARCHAR(12) NOT NULL DEFAULT 'ASKING',
    "calls" INTEGER NOT NULL DEFAULT 0,
    "priceNote" VARCHAR(120),
    "tellSalon" BOOLEAN NOT NULL DEFAULT false,
    "answeredAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sr_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sr_calls" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "requestId" UUID,
    "outcome" VARCHAR(12) NOT NULL,
    "note" VARCHAR(500),
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sr_calls_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sr_listings_prospectId_key" ON "sr_listings"("prospectId");
CREATE INDEX "sr_listings_status_idx" ON "sr_listings"("status");
CREATE INDEX "sr_requests_customerId_createdAt_idx" ON "sr_requests"("customerId", "createdAt");
CREATE INDEX "sr_requests_status_wantedAt_idx" ON "sr_requests"("status", "wantedAt");
CREATE INDEX "sr_requests_listingId_idx" ON "sr_requests"("listingId");
CREATE INDEX "sr_calls_listingId_createdAt_idx" ON "sr_calls"("listingId", "createdAt");
CREATE INDEX "sr_calls_requestId_idx" ON "sr_calls"("requestId");
-- One open request per customer and salon, also when two arrive together.
CREATE UNIQUE INDEX "sr_requests_one_open" ON "sr_requests"("customerId", "listingId") WHERE "status" = 'ASKING' OR "status" = 'OTHER_TIME';

ALTER TABLE "sr_listings" ADD CONSTRAINT "sr_listings_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "li_prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sr_requests" ADD CONSTRAINT "sr_requests_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "sr_listings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sr_requests" ADD CONSTRAINT "sr_requests_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sr_calls" ADD CONSTRAINT "sr_calls_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "sr_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sr_calls" ADD CONSTRAINT "sr_calls_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "sr_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
