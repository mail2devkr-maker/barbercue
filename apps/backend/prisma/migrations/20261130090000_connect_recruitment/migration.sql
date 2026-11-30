-- FastQue Connect Recruitment (flag CONNECT_RECRUITMENT_ENABLED). Additive: new enums values,
-- new nullable/defaulted columns, new tables. The one change to an existing object is the widened
-- conversation link CHECK below; every existing row satisfies both the old and the new form.

-- CreateEnum
CREATE TYPE "ConnectInboxCategory" AS ENUM ('RECRUITMENT', 'JOB_APPLICATIONS', 'PART_TIME', 'INSTANT_HIRING', 'EMPLOYEES', 'FREELANCERS', 'PARTNERS', 'SUPPORT');

-- AlterEnum
ALTER TYPE "ConnectConversationKind" ADD VALUE 'RECRUITMENT';

-- AlterEnum
ALTER TYPE "ConnectMessageKind" ADD VALUE 'RECRUITMENT_CARD';

-- AlterTable
ALTER TABLE "connect_conversations" ADD COLUMN     "category" "ConnectInboxCategory",
ADD COLUMN     "jobPostId" UUID,
ADD COLUMN     "recruitmentKey" VARCHAR(120);

-- AlterTable
ALTER TABLE "connect_participants" ADD COLUMN     "favourite" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "markedUnread" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pinned" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "finance_funding" ALTER COLUMN "number" SET DEFAULT ('FND-' || lpad(nextval('finance_funding_number_seq'::regclass)::text, 6, '0'));

-- AlterTable
ALTER TABLE "finance_reimbursements" ALTER COLUMN "number" SET DEFAULT ('RMB-' || lpad(nextval('finance_reimbursement_number_seq'::regclass)::text, 6, '0'));

-- AlterTable
ALTER TABLE "salon_onboarding_applications" ALTER COLUMN "reference" SET DEFAULT (((('FQ-ONB-'::text || to_char(now(), 'YYYY'::text)) || '-'::text) || lpad((nextval('salon_onboarding_reference_seq'::regclass))::text, 6, '0'::text)));

-- AlterTable
ALTER TABLE "salons" ALTER COLUMN "publicId" SET DEFAULT ('BC-SHOP-' || lpad(nextval('salon_public_id_seq'::regclass)::text, 6, '0'));

-- CreateTable
CREATE TABLE "connect_pro_profiles" (
    "userId" TEXT NOT NULL,
    "displayName" VARCHAR(80) NOT NULL,
    "profession" VARCHAR(30) NOT NULL,
    "headline" VARCHAR(140),
    "skills" TEXT[],
    "experienceYears" INTEGER NOT NULL DEFAULT 0,
    "city" VARCHAR(80) NOT NULL,
    "locality" VARCHAR(80),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "expectedPayPaise" INTEGER,
    "expectedPayUnit" VARCHAR(10),
    "openToFullTime" BOOLEAN NOT NULL DEFAULT false,
    "openToPartTime" BOOLEAN NOT NULL DEFAULT true,
    "discoverable" BOOLEAN NOT NULL DEFAULT false,
    "sharePhoneWithConnections" BOOLEAN NOT NULL DEFAULT false,
    "portfolioUrl" VARCHAR(300),
    "availability" VARCHAR(20) NOT NULL DEFAULT 'UNAVAILABLE',
    "availabilitySetAt" TIMESTAMPTZ(6),
    "availableUntil" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "connect_pro_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "connect_job_posts" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "profession" VARCHAR(30) NOT NULL,
    "employmentType" VARCHAR(20) NOT NULL,
    "description" VARCHAR(3000) NOT NULL,
    "payMinPaise" INTEGER NOT NULL,
    "payMaxPaise" INTEGER NOT NULL,
    "payUnit" VARCHAR(10) NOT NULL,
    "hours" VARCHAR(120),
    "vacancies" INTEGER NOT NULL,
    "skills" TEXT[],
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "createdById" TEXT NOT NULL,
    "closedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "connect_job_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_saved_jobs" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "jobPostId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_saved_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_salon_follows" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_salon_follows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_job_applications" (
    "id" UUID NOT NULL,
    "jobPostId" UUID NOT NULL,
    "professionalId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "conversationId" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'APPLIED',
    "note" VARCHAR(600),
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "connect_job_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_connection_requests" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "purpose" VARCHAR(20) NOT NULL DEFAULT 'CONNECT',
    "message" VARCHAR(500),
    "jobPostId" UUID,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "conversationId" UUID,
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_connection_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_recruit_blocks" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "blockedBySide" VARCHAR(12) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_recruit_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_shifts" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "jobPostId" UUID,
    "title" VARCHAR(120) NOT NULL,
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "endsAt" TIMESTAMPTZ(6) NOT NULL,
    "terms" JSONB NOT NULL,
    "vacancies" INTEGER NOT NULL,
    "filledCount" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "emergencyReplacement" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "connect_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_offers" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "shiftId" UUID,
    "jobPostId" UUID,
    "kind" VARCHAR(12) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "salonAcceptedVersion" INTEGER,
    "proAcceptedVersion" INTEGER,
    "expiresAt" TIMESTAMPTZ(6),
    "createdById" TEXT NOT NULL,
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "connect_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_offer_revisions" (
    "id" UUID NOT NULL,
    "offerId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "proposedBySide" VARCHAR(12) NOT NULL,
    "proposedById" TEXT NOT NULL,
    "terms" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_offer_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_agreements" (
    "id" UUID NOT NULL,
    "offerId" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "shiftId" UUID,
    "conversationId" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "version" INTEGER NOT NULL,
    "terms" JSONB NOT NULL,
    "startsAt" TIMESTAMPTZ(6),
    "endsAt" TIMESTAMPTZ(6),
    "totalPaise" INTEGER,
    "status" VARCHAR(16) NOT NULL DEFAULT 'CONFIRMED',
    "completedAt" TIMESTAMPTZ(6),
    "paymentMarkedAt" TIMESTAMPTZ(6),
    "paymentConfirmedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "cancelledBySide" VARCHAR(12),
    "cancelReason" VARCHAR(300),
    "reminderSentAt" TIMESTAMPTZ(6),
    "paymentReminderSentAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "connect_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_feedback" (
    "id" UUID NOT NULL,
    "agreementId" UUID NOT NULL,
    "fromSide" VARCHAR(12) NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_interviews" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "applicationId" UUID,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PROPOSED',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "proposedBySide" VARCHAR(12) NOT NULL,
    "mode" VARCHAR(12) NOT NULL,
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "location" VARCHAR(300),
    "reminderSentAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "cancelReason" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "connect_interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_interview_proposals" (
    "id" UUID NOT NULL,
    "interviewId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "proposedBySide" VARCHAR(12) NOT NULL,
    "proposedById" TEXT NOT NULL,
    "mode" VARCHAR(12) NOT NULL,
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "location" VARCHAR(300),
    "note" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_interview_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connect_ai_suggestions" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "messageId" UUID,
    "forUserSide" VARCHAR(12) NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "source" VARCHAR(12) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'SUGGESTED',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connect_ai_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "connect_pro_profiles_discoverable_city_idx" ON "connect_pro_profiles"("discoverable", "city");

-- CreateIndex
CREATE INDEX "connect_pro_profiles_profession_idx" ON "connect_pro_profiles"("profession");

-- CreateIndex
CREATE INDEX "connect_job_posts_status_createdAt_idx" ON "connect_job_posts"("status", "createdAt");

-- CreateIndex
CREATE INDEX "connect_job_posts_salonId_status_idx" ON "connect_job_posts"("salonId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "connect_saved_jobs_userId_jobPostId_key" ON "connect_saved_jobs"("userId", "jobPostId");

-- CreateIndex
CREATE INDEX "connect_salon_follows_salonId_idx" ON "connect_salon_follows"("salonId");

-- CreateIndex
CREATE UNIQUE INDEX "connect_salon_follows_userId_salonId_key" ON "connect_salon_follows"("userId", "salonId");

-- CreateIndex
CREATE INDEX "connect_job_applications_salonId_status_idx" ON "connect_job_applications"("salonId", "status");

-- CreateIndex
CREATE INDEX "connect_job_applications_professionalId_createdAt_idx" ON "connect_job_applications"("professionalId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "connect_job_applications_jobPostId_professionalId_key" ON "connect_job_applications"("jobPostId", "professionalId");

-- CreateIndex
CREATE INDEX "connect_connection_requests_professionalId_status_idx" ON "connect_connection_requests"("professionalId", "status");

-- CreateIndex
CREATE INDEX "connect_connection_requests_salonId_createdAt_idx" ON "connect_connection_requests"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "connect_recruit_blocks_professionalId_idx" ON "connect_recruit_blocks"("professionalId");

-- CreateIndex
CREATE UNIQUE INDEX "connect_recruit_blocks_salonId_professionalId_blockedBySide_key" ON "connect_recruit_blocks"("salonId", "professionalId", "blockedBySide");

-- CreateIndex
CREATE INDEX "connect_shifts_salonId_startsAt_idx" ON "connect_shifts"("salonId", "startsAt");

-- CreateIndex
CREATE INDEX "connect_offers_conversationId_createdAt_idx" ON "connect_offers"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "connect_offers_professionalId_status_idx" ON "connect_offers"("professionalId", "status");

-- CreateIndex
CREATE INDEX "connect_offers_status_expiresAt_idx" ON "connect_offers"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "connect_offer_revisions_offerId_version_key" ON "connect_offer_revisions"("offerId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "connect_agreements_offerId_key" ON "connect_agreements"("offerId");

-- CreateIndex
CREATE INDEX "connect_agreements_professionalId_status_startsAt_idx" ON "connect_agreements"("professionalId", "status", "startsAt");

-- CreateIndex
CREATE INDEX "connect_agreements_salonId_status_startsAt_idx" ON "connect_agreements"("salonId", "status", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "connect_feedback_agreementId_fromSide_key" ON "connect_feedback"("agreementId", "fromSide");

-- CreateIndex
CREATE INDEX "connect_interviews_conversationId_idx" ON "connect_interviews"("conversationId");

-- CreateIndex
CREATE INDEX "connect_interviews_salonId_startsAt_idx" ON "connect_interviews"("salonId", "startsAt");

-- CreateIndex
CREATE INDEX "connect_interviews_professionalId_startsAt_idx" ON "connect_interviews"("professionalId", "startsAt");

-- CreateIndex
CREATE INDEX "connect_interviews_status_startsAt_idx" ON "connect_interviews"("status", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "connect_interview_proposals_interviewId_version_key" ON "connect_interview_proposals"("interviewId", "version");

-- CreateIndex
CREATE INDEX "connect_ai_suggestions_conversationId_createdAt_idx" ON "connect_ai_suggestions"("conversationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "connect_conversations_recruitmentKey_key" ON "connect_conversations"("recruitmentKey");

-- AddForeignKey
ALTER TABLE "connect_conversations" ADD CONSTRAINT "connect_conversations_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "connect_job_posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_pro_profiles" ADD CONSTRAINT "connect_pro_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_job_posts" ADD CONSTRAINT "connect_job_posts_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_saved_jobs" ADD CONSTRAINT "connect_saved_jobs_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "connect_job_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_job_applications" ADD CONSTRAINT "connect_job_applications_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "connect_job_posts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_job_applications" ADD CONSTRAINT "connect_job_applications_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_connection_requests" ADD CONSTRAINT "connect_connection_requests_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_connection_requests" ADD CONSTRAINT "connect_connection_requests_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_shifts" ADD CONSTRAINT "connect_shifts_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_offers" ADD CONSTRAINT "connect_offers_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "connect_conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_offers" ADD CONSTRAINT "connect_offers_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_offers" ADD CONSTRAINT "connect_offers_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_offers" ADD CONSTRAINT "connect_offers_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "connect_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_offer_revisions" ADD CONSTRAINT "connect_offer_revisions_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "connect_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_agreements" ADD CONSTRAINT "connect_agreements_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "connect_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_agreements" ADD CONSTRAINT "connect_agreements_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_agreements" ADD CONSTRAINT "connect_agreements_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_feedback" ADD CONSTRAINT "connect_feedback_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "connect_agreements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_interviews" ADD CONSTRAINT "connect_interviews_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "connect_conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_interviews" ADD CONSTRAINT "connect_interviews_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_interviews" ADD CONSTRAINT "connect_interviews_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_interview_proposals" ADD CONSTRAINT "connect_interview_proposals_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "connect_interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connect_ai_suggestions" ADD CONSTRAINT "connect_ai_suggestions_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "connect_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A recruitment conversation has no booking link; it has a recruitment key instead. Booking
-- conversations keep exactly one booking link, as before.
ALTER TABLE "connect_conversations" DROP CONSTRAINT "connect_conversations_one_link_chk";
ALTER TABLE "connect_conversations" ADD CONSTRAINT "connect_conversations_one_link_chk"
  CHECK (
    ((("bookingId" IS NOT NULL)::int + ("queueEntryId" IS NOT NULL)::int + ("homeBookingId" IS NOT NULL)::int) = 1 AND "recruitmentKey" IS NULL)
    OR ((("bookingId" IS NOT NULL)::int + ("queueEntryId" IS NOT NULL)::int + ("homeBookingId" IS NOT NULL)::int) = 0 AND "recruitmentKey" IS NOT NULL AND "salonId" IS NOT NULL)
  );

-- One pending connection request per salon and professional.
CREATE UNIQUE INDEX "connect_connection_requests_one_pending" ON "connect_connection_requests"("salonId", "professionalId") WHERE "status" = 'PENDING';

-- Vacancies can never be oversold.
ALTER TABLE "connect_shifts" ADD CONSTRAINT "connect_shifts_filled_range" CHECK ("filledCount" >= 0 AND "filledCount" <= "vacancies" AND "vacancies" >= 1);
ALTER TABLE "connect_shifts" ADD CONSTRAINT "connect_shifts_time_order" CHECK ("endsAt" > "startsAt");
ALTER TABLE "connect_job_posts" ADD CONSTRAINT "connect_job_posts_pay_range" CHECK ("payMinPaise" >= 0 AND "payMaxPaise" >= "payMinPaise" AND "vacancies" >= 1);
ALTER TABLE "connect_feedback" ADD CONSTRAINT "connect_feedback_rating_range" CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "connect_offers" ADD CONSTRAINT "connect_offers_kind" CHECK ("kind"::text IN ('SHIFT'::text, 'EMPLOYMENT'::text) AND ("kind" <> 'SHIFT' OR "shiftId" IS NOT NULL));
-- One live (confirmed) agreement per shift and professional.
CREATE UNIQUE INDEX "connect_agreements_one_per_shift" ON "connect_agreements"("shiftId", "professionalId") WHERE "shiftId" IS NOT NULL AND "status"::text IN ('CONFIRMED'::text, 'COMPLETED'::text);
