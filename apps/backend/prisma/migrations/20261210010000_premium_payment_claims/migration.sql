-- Additive only: Premium bought by UPI. Customers record the UTR of their payment here; FastQue
-- checks it before Premium starts. No existing table or row changes.

-- CreateEnum
CREATE TYPE "PremiumPaymentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "premium_payment_claims" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "amountInr" DECIMAL(10,2) NOT NULL,
    "utr" VARCHAR(30) NOT NULL,
    "status" "PremiumPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewedById" TEXT,
    "subscriptionId" TEXT,

    CONSTRAINT "premium_payment_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "premium_payment_claims_utr_key" ON "premium_payment_claims"("utr");

-- CreateIndex
CREATE INDEX "premium_payment_claims_userId_createdAt_idx" ON "premium_payment_claims"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "premium_payment_claims_status_createdAt_idx" ON "premium_payment_claims"("status", "createdAt");
