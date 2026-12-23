-- CreateEnum
CREATE TYPE "TalentInterviewStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'DISPUTED');

-- CreateEnum
CREATE TYPE "TalentInterviewReply" AS ENUM ('PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "TalentOfferStatus" AS ENUM ('SENT', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TalentPlacementStatus" AS ENUM ('AWAITING_JOINING', 'JOINED', 'CONFIRMED', 'CANCELLED', 'REPLACEMENT_REQUESTED', 'REPLACED');

-- CreateEnum
CREATE TYPE "TalentInvitationStatus" AS ENUM ('SENT', 'ACCEPTED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TalentRequestStatus" AS ENUM ('SUBMITTED', 'ACCEPTED', 'SOURCING', 'SCREENING', 'INTERVIEWING', 'OFFER', 'JOINING', 'FULFILLED', 'REPLACEMENT', 'ON_HOLD', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TalentStaffRole" AS ENUM ('RECRUITMENT_ADMIN', 'RECRUITER');

-- CreateTable
CREATE TABLE "talent_application_notes" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_application_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_interviews" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "mode" VARCHAR(12) NOT NULL,
    "location" VARCHAR(300) NOT NULL,
    "message" VARCHAR(600),
    "status" "TalentInterviewStatus" NOT NULL DEFAULT 'SCHEDULED',
    "reply" "TalentInterviewReply" NOT NULL DEFAULT 'PENDING',
    "replyNote" VARCHAR(400),
    "attendedConfirmedAt" TIMESTAMP(3),
    "result" VARCHAR(8),
    "note" VARCHAR(1000),
    "reason" VARCHAR(600),
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_assessments" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "scheduledAt" TIMESTAMP(3),
    "instructions" VARCHAR(1000),
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "scores" JSONB NOT NULL DEFAULT '[]',
    "result" VARCHAR(8),
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_offers" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "salaryPaise" INTEGER NOT NULL,
    "payPeriod" VARCHAR(8) NOT NULL,
    "commissionText" VARCHAR(200),
    "terms" VARCHAR(3000) NOT NULL,
    "workingHours" VARCHAR(120) NOT NULL,
    "weeklyLeave" VARCHAR(120),
    "joiningDate" DATE NOT NULL,
    "replyBy" DATE NOT NULL,
    "status" "TalentOfferStatus" NOT NULL DEFAULT 'SENT',
    "reason" VARCHAR(600),
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_placements" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "requestId" TEXT,
    "status" "TalentPlacementStatus" NOT NULL DEFAULT 'AWAITING_JOINING',
    "plannedDate" DATE NOT NULL,
    "employerStartDate" DATE,
    "professionalStartDate" DATE,
    "confirmedAt" TIMESTAMP(3),
    "replacementUntil" DATE,
    "reason" VARCHAR(600),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_invitations" (
    "id" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "requestId" TEXT,
    "invitedById" TEXT NOT NULL,
    "message" VARCHAR(600),
    "status" "TalentInvitationStatus" NOT NULL DEFAULT 'SENT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_managed_requests" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "vacancyId" TEXT,
    "profession" VARCHAR(60) NOT NULL,
    "requirement" VARCHAR(3000) NOT NULL,
    "count" INTEGER NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "salaryMinPaise" INTEGER NOT NULL,
    "salaryMaxPaise" INTEGER,
    "joiningDate" DATE,
    "status" "TalentRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "recruiterUserId" TEXT,
    "feePaise" INTEGER,
    "replacementDays" INTEGER NOT NULL DEFAULT 0,
    "replacementCost" VARCHAR(12) NOT NULL DEFAULT 'CHARGEABLE',
    "followUpAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_managed_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_staff" (
    "userId" TEXT NOT NULL,
    "role" "TalentStaffRole" NOT NULL,
    "grantedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_staff_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "talent_application_notes_applicationId_createdAt_idx" ON "talent_application_notes"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "talent_interviews_applicationId_startsAt_idx" ON "talent_interviews"("applicationId", "startsAt");

-- CreateIndex
CREATE INDEX "talent_interviews_status_reminderSentAt_startsAt_idx" ON "talent_interviews"("status", "reminderSentAt", "startsAt");

-- CreateIndex
CREATE INDEX "talent_assessments_applicationId_idx" ON "talent_assessments"("applicationId");

-- CreateIndex
CREATE INDEX "talent_offers_applicationId_idx" ON "talent_offers"("applicationId");

-- CreateIndex
CREATE INDEX "talent_offers_status_replyBy_idx" ON "talent_offers"("status", "replyBy");

-- CreateIndex
CREATE UNIQUE INDEX "talent_placements_applicationId_key" ON "talent_placements"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "talent_placements_offerId_key" ON "talent_placements"("offerId");

-- CreateIndex
CREATE INDEX "talent_placements_requestId_idx" ON "talent_placements"("requestId");

-- CreateIndex
CREATE INDEX "talent_placements_status_idx" ON "talent_placements"("status");

-- CreateIndex
CREATE INDEX "talent_invitations_professionalId_status_idx" ON "talent_invitations"("professionalId", "status");

-- CreateIndex
CREATE INDEX "talent_invitations_requestId_idx" ON "talent_invitations"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "talent_invitations_vacancyId_professionalId_key" ON "talent_invitations"("vacancyId", "professionalId");

-- CreateIndex
CREATE INDEX "talent_managed_requests_status_createdAt_idx" ON "talent_managed_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "talent_managed_requests_recruiterUserId_status_idx" ON "talent_managed_requests"("recruiterUserId", "status");

-- CreateIndex
CREATE INDEX "talent_managed_requests_employerId_idx" ON "talent_managed_requests"("employerId");

-- AddForeignKey
ALTER TABLE "talent_application_notes" ADD CONSTRAINT "talent_application_notes_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "talent_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_interviews" ADD CONSTRAINT "talent_interviews_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "talent_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_assessments" ADD CONSTRAINT "talent_assessments_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "talent_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_offers" ADD CONSTRAINT "talent_offers_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "talent_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_placements" ADD CONSTRAINT "talent_placements_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "talent_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_placements" ADD CONSTRAINT "talent_placements_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "talent_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_placements" ADD CONSTRAINT "talent_placements_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "talent_managed_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_invitations" ADD CONSTRAINT "talent_invitations_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "talent_vacancies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_invitations" ADD CONSTRAINT "talent_invitations_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_invitations" ADD CONSTRAINT "talent_invitations_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "talent_managed_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_managed_requests" ADD CONSTRAINT "talent_managed_requests_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "talent_employers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_managed_requests" ADD CONSTRAINT "talent_managed_requests_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "talent_vacancies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_staff" ADD CONSTRAINT "talent_staff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Rules Prisma cannot express.
-- One live or accepted offer per application, and one scheduled interview at a time.
CREATE UNIQUE INDEX "talent_offers_one_live" ON "talent_offers" ("applicationId") WHERE "status" IN ('SENT', 'ACCEPTED');
CREATE UNIQUE INDEX "talent_interviews_one_scheduled" ON "talent_interviews" ("applicationId") WHERE "status" = 'SCHEDULED';
ALTER TABLE "talent_offers" ADD CONSTRAINT "talent_offers_sane" CHECK ("salaryPaise" > 0 AND "replyBy" <= "joiningDate");
-- A hire is never confirmed by one side alone, nor with two different start dates.
ALTER TABLE "talent_placements" ADD CONSTRAINT "talent_placements_both_sides" CHECK (
  "status" NOT IN ('CONFIRMED', 'REPLACEMENT_REQUESTED', 'REPLACED')
  OR ("employerStartDate" IS NOT NULL AND "professionalStartDate" IS NOT NULL AND "employerStartDate" = "professionalStartDate" AND "confirmedAt" IS NOT NULL));
ALTER TABLE "talent_placements" ADD CONSTRAINT "talent_placements_joined_by_candidate" CHECK ("status" <> 'JOINED' OR "professionalStartDate" IS NOT NULL);
ALTER TABLE "talent_managed_requests" ADD CONSTRAINT "talent_managed_requests_sane" CHECK ("count" >= 1 AND "count" <= 50 AND "replacementDays" IN (0, 7, 15, 30, 45) AND ("feePaise" IS NULL OR "feePaise" >= 0));
