-- Real photos of salons that have not joined: sent by the salon, or taken by our team. Only salons with one are shown.
CREATE TABLE "sr_photos" (
    "id" UUID NOT NULL,
    "prospectId" UUID NOT NULL,
    "url" VARCHAR(500) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "addedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sr_photos_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sr_photos_prospectId_createdAt_idx" ON "sr_photos"("prospectId", "createdAt");
ALTER TABLE "sr_photos" ADD CONSTRAINT "sr_photos_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "li_prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
