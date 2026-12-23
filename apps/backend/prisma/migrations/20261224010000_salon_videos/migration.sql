-- Additive: shop videos uploaded from the owner dashboard ("Photos & Videos").
CREATE TABLE "salon_videos" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" VARCHAR(50) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salon_videos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "salon_videos_salonId_idx" ON "salon_videos"("salonId");

ALTER TABLE "salon_videos" ADD CONSTRAINT "salon_videos_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
