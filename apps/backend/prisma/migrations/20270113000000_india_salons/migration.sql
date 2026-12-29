-- Salons all over India from open business lists, for admins and co-founders only. Additive.
-- AlterTable
ALTER TABLE "sr_listings" ADD COLUMN "teamOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "sr_india_salons" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "category" VARCHAR(20) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "addressLine" VARCHAR(300),
    "city" VARCHAR(80),
    "state" VARCHAR(40),
    "postalCode" VARCHAR(6),
    "lat" REAL NOT NULL,
    "lng" REAL NOT NULL,
    "batch" VARCHAR(20) NOT NULL,

    CONSTRAINT "sr_india_salons_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sr_india_salons_state_city_idx" ON "sr_india_salons"("state", "city");
