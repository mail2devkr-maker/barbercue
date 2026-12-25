-- Shop packages: offered by a shop, sold at its counter, used one service at a time. New tables only; nothing existing is read or changed.
CREATE TABLE "shop_packages" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "items" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_packages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sold_packages" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "packageId" TEXT,
    "packageName" VARCHAR(80) NOT NULL,
    "items" JSONB NOT NULL,
    "paid" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "paidBy" VARCHAR(8) NOT NULL,
    "customerPhone" VARCHAR(16),
    "customerName" VARCHAR(60),
    "requestKey" TEXT NOT NULL,
    "soldAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "leftAt" TIMESTAMP(3),
    "refunded" DECIMAL(10,2),

    CONSTRAINT "sold_packages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sold_package_uses" (
    "id" TEXT NOT NULL,
    "soldPackageId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sold_package_uses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "shop_packages_salonId_idx" ON "shop_packages"("salonId");
CREATE UNIQUE INDEX "sold_packages_salonId_requestKey_key" ON "sold_packages"("salonId", "requestKey");
CREATE INDEX "sold_packages_salonId_soldAt_idx" ON "sold_packages"("salonId", "soldAt");
CREATE INDEX "sold_packages_customerPhone_idx" ON "sold_packages"("customerPhone");
CREATE UNIQUE INDEX "sold_package_uses_soldPackageId_requestKey_key" ON "sold_package_uses"("soldPackageId", "requestKey");

ALTER TABLE "shop_packages" ADD CONSTRAINT "shop_packages_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sold_packages" ADD CONSTRAINT "sold_packages_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sold_packages" ADD CONSTRAINT "sold_packages_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "shop_packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sold_package_uses" ADD CONSTRAINT "sold_package_uses_soldPackageId_fkey" FOREIGN KEY ("soldPackageId") REFERENCES "sold_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
