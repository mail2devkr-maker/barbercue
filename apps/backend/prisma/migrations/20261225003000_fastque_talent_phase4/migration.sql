CREATE SEQUENCE IF NOT EXISTS "talent_invoice_number_seq";
-- CreateEnum
CREATE TYPE "TalentCheckStatus" AS ENUM ('REQUESTED', 'VERIFIED', 'REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "TalentReviewStatus" AS ENUM ('SUBMITTED', 'PUBLISHED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "TalentFieldStatus" AS ENUM ('PENDING_CONSENT', 'CONFIRMED', 'DECLINED', 'DUPLICATE', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TalentInvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'WAIVED', 'VOID');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TalentStaffRole" ADD VALUE 'VERIFICATION_OFFICER';
ALTER TYPE "TalentStaffRole" ADD VALUE 'SUPPORT';
ALTER TYPE "TalentStaffRole" ADD VALUE 'FINANCE';

-- AlterTable
ALTER TABLE "talent_vacancies" ADD COLUMN     "featuredUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "talent_verifications" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT,
    "employerId" TEXT,
    "type" VARCHAR(24) NOT NULL,
    "skill" VARCHAR(60),
    "fileId" TEXT,
    "note" VARCHAR(800),
    "status" "TalentCheckStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT NOT NULL,
    "verifierId" TEXT,
    "reason" VARCHAR(800),
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_reviews" (
    "id" TEXT NOT NULL,
    "engagement" VARCHAR(6) NOT NULL,
    "engagementId" TEXT NOT NULL,
    "authorParty" "TalentParty" NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "ratings" JSONB NOT NULL,
    "overall" INTEGER NOT NULL,
    "comment" VARCHAR(1000),
    "status" "TalentReviewStatus" NOT NULL DEFAULT 'SUBMITTED',
    "publishAt" TIMESTAMP(3) NOT NULL,
    "response" VARCHAR(600),
    "respondedAt" TIMESTAMP(3),
    "moderationNote" VARCHAR(600),
    "flaggedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_appeals" (
    "id" TEXT NOT NULL,
    "subjectType" VARCHAR(14) NOT NULL,
    "subjectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" VARCHAR(1200) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "decisionNote" VARCHAR(1000),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_field_submissions" (
    "id" TEXT NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "employeeProfileId" TEXT NOT NULL,
    "leadId" TEXT,
    "phone" VARCHAR(16) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "TalentFieldStatus" NOT NULL DEFAULT 'PENDING_CONSENT',
    "duplicateReason" VARCHAR(200),
    "resultId" TEXT,
    "confirmedUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_field_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_config" (
    "key" VARCHAR(40) NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_config_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "talent_invoices" (
    "id" TEXT NOT NULL,
    "number" VARCHAR(20) NOT NULL DEFAULT ('FQT-' || lpad(nextval('talent_invoice_number_seq'::regclass)::text, 6, '0')),
    "employerId" TEXT NOT NULL,
    "source" VARCHAR(14) NOT NULL,
    "sourceId" TEXT,
    "lines" JSONB NOT NULL,
    "subtotalPaise" INTEGER NOT NULL,
    "discountPaise" INTEGER NOT NULL DEFAULT 0,
    "totalPaise" INTEGER NOT NULL,
    "status" "TalentInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "reason" VARCHAR(500),
    "issuedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_invoice_payments" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "reference" VARCHAR(80),
    "receivedOn" DATE NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_invoice_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "talent_verifications_status_createdAt_idx" ON "talent_verifications"("status", "createdAt");

-- CreateIndex
CREATE INDEX "talent_verifications_professionalId_status_idx" ON "talent_verifications"("professionalId", "status");

-- CreateIndex
CREATE INDEX "talent_verifications_employerId_status_idx" ON "talent_verifications"("employerId", "status");

-- CreateIndex
CREATE INDEX "talent_reviews_professionalId_authorParty_status_idx" ON "talent_reviews"("professionalId", "authorParty", "status");

-- CreateIndex
CREATE INDEX "talent_reviews_employerId_authorParty_status_idx" ON "talent_reviews"("employerId", "authorParty", "status");

-- CreateIndex
CREATE INDEX "talent_reviews_status_publishAt_idx" ON "talent_reviews"("status", "publishAt");

-- CreateIndex
CREATE UNIQUE INDEX "talent_reviews_engagement_engagementId_authorParty_key" ON "talent_reviews"("engagement", "engagementId", "authorParty");

-- CreateIndex
CREATE INDEX "talent_appeals_status_createdAt_idx" ON "talent_appeals"("status", "createdAt");

-- CreateIndex
CREATE INDEX "talent_appeals_userId_idx" ON "talent_appeals"("userId");

-- CreateIndex
CREATE INDEX "talent_field_submissions_phone_status_idx" ON "talent_field_submissions"("phone", "status");

-- CreateIndex
CREATE INDEX "talent_field_submissions_employeeProfileId_createdAt_idx" ON "talent_field_submissions"("employeeProfileId", "createdAt");

-- CreateIndex
CREATE INDEX "talent_field_submissions_status_expiresAt_idx" ON "talent_field_submissions"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "talent_invoices_number_key" ON "talent_invoices"("number");

-- CreateIndex
CREATE INDEX "talent_invoices_employerId_status_idx" ON "talent_invoices"("employerId", "status");

-- CreateIndex
CREATE INDEX "talent_invoices_status_createdAt_idx" ON "talent_invoices"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "talent_invoices_source_sourceId_key" ON "talent_invoices"("source", "sourceId");

-- CreateIndex
CREATE INDEX "talent_invoice_payments_invoiceId_idx" ON "talent_invoice_payments"("invoiceId");

-- AddForeignKey
ALTER TABLE "talent_verifications" ADD CONSTRAINT "talent_verifications_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_verifications" ADD CONSTRAINT "talent_verifications_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "talent_employers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_invoices" ADD CONSTRAINT "talent_invoices_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "talent_employers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_invoice_payments" ADD CONSTRAINT "talent_invoice_payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "talent_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot express.
ALTER TABLE "talent_verifications" ADD CONSTRAINT "talent_verifications_one_subject" CHECK (("professionalId" IS NULL) <> ("employerId" IS NULL));
ALTER TABLE "talent_verifications" ADD CONSTRAINT "talent_verifications_verified_has_verifier" CHECK ("status" <> 'VERIFIED' OR ("verifierId" IS NOT NULL AND "verifiedAt" IS NOT NULL));
CREATE UNIQUE INDEX "talent_verifications_one_open" ON "talent_verifications" (COALESCE("professionalId", "employerId"), "type", COALESCE("skill", '')) WHERE "status" IN ('REQUESTED', 'VERIFIED');
ALTER TABLE "talent_reviews" ADD CONSTRAINT "talent_reviews_overall" CHECK ("overall" BETWEEN 1 AND 5);
CREATE UNIQUE INDEX "talent_appeals_one_open" ON "talent_appeals" ("subjectType", "subjectId", "userId") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "talent_field_one_pending" ON "talent_field_submissions" ("phone", "kind") WHERE "status" = 'PENDING_CONSENT';
ALTER TABLE "talent_invoices" ADD CONSTRAINT "talent_invoices_sane" CHECK ("subtotalPaise" >= 0 AND "discountPaise" >= 0 AND "discountPaise" <= "subtotalPaise" AND "totalPaise" = "subtotalPaise" - "discountPaise");
ALTER TABLE "talent_invoice_payments" ADD CONSTRAINT "talent_invoice_payments_positive" CHECK ("amountPaise" > 0);
