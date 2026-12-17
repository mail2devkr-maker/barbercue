ALTER TABLE "service_sessions" ADD COLUMN "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "service_sessions" ADD COLUMN "discountByUserId" TEXT;
