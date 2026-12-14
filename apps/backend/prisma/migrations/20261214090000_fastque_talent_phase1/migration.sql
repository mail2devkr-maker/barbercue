-- CreateEnum
CREATE TYPE "TalentVisibility" AS ENUM ('PRIVATE', 'EMPLOYERS', 'PUBLIC');

-- CreateEnum
CREATE TYPE "TalentProfileStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "TalentEmployerStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "TalentEmployerRole" AS ENUM ('OWNER', 'RECRUITER');

-- CreateEnum
CREATE TYPE "TalentVacancyStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'CLOSED', 'EXPIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TalentStage" AS ENUM ('APPLIED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'SKILL_ASSESSMENT', 'OFFER_MADE', 'OFFER_ACCEPTED', 'JOINED', 'PLACEMENT_CONFIRMED', 'REJECTED', 'WITHDRAWN', 'NO_SHOW', 'OFFER_DECLINED', 'JOINING_CANCELLED', 'POSITION_CLOSED');

-- CreateEnum
CREATE TYPE "TalentFileKind" AS ENUM ('PHOTO', 'WORK', 'BEFORE_AFTER', 'VIDEO', 'CERTIFICATE');

-- CreateEnum
CREATE TYPE "TalentReportStatus" AS ENUM ('OPEN', 'ACTIONED', 'DISMISSED');

-- CreateTable
CREATE TABLE "talent_professionals" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "fullName" VARCHAR(100) NOT NULL,
    "dateOfBirth" DATE NOT NULL,
    "email" VARCHAR(160),
    "city" VARCHAR(80) NOT NULL,
    "locality" VARCHAR(120),
    "preferredLocations" TEXT[],
    "languages" TEXT[],
    "category" VARCHAR(60) NOT NULL,
    "specializations" TEXT[],
    "experienceMonths" INTEGER NOT NULL,
    "employmentStatus" VARCHAR(20) NOT NULL,
    "expectedSalaryPaise" INTEGER,
    "hourlyRatePaise" INTEGER,
    "dailyRatePaise" INTEGER,
    "jobTypes" TEXT[],
    "availability" TEXT[],
    "availabilityUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "noticeDays" INTEGER NOT NULL DEFAULT 0,
    "relocate" BOOLEAN NOT NULL DEFAULT false,
    "needsAccommodation" BOOLEAN NOT NULL DEFAULT false,
    "workingHours" VARCHAR(120),
    "bio" VARCHAR(1200),
    "visibility" "TalentVisibility" NOT NULL DEFAULT 'PRIVATE',
    "showRates" BOOLEAN NOT NULL DEFAULT false,
    "showHistory" BOOLEAN NOT NULL DEFAULT false,
    "featuredOptIn" BOOLEAN NOT NULL DEFAULT false,
    "visibleToCurrentEmployer" BOOLEAN NOT NULL DEFAULT false,
    "status" "TalentProfileStatus" NOT NULL DEFAULT 'ACTIVE',
    "statusReason" VARCHAR(500),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_professionals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_skills" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "nameKey" VARCHAR(60) NOT NULL,
    "verifiedAt" TIMESTAMP(3),

    CONSTRAINT "talent_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_files" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "kind" "TalentFileKind" NOT NULL,
    "storageKey" VARCHAR(200) NOT NULL,
    "mimeType" VARCHAR(40) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "caption" VARCHAR(200),
    "skill" VARCHAR(60),
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "customerConsent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_work_history" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "employerName" VARCHAR(120) NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "fromMonth" VARCHAR(7) NOT NULL,
    "toMonth" VARCHAR(7),
    "description" VARCHAR(600),
    "isPublic" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "talent_work_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_references" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "relationship" VARCHAR(80) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_consents" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_employers" (
    "id" TEXT NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "displayName" VARCHAR(120) NOT NULL,
    "legalName" VARCHAR(160),
    "salonId" TEXT,
    "contactName" VARCHAR(100) NOT NULL,
    "contactPhone" VARCHAR(20) NOT NULL,
    "contactEmail" VARCHAR(160),
    "city" VARCHAR(80) NOT NULL,
    "locality" VARCHAR(120),
    "addressLine" VARCHAR(240) NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "about" VARCHAR(1200),
    "registrationNumber" VARCHAR(60),
    "status" "TalentEmployerStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" VARCHAR(1000),
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_employers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_employer_members" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "TalentEmployerRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_employer_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_employer_blocks" (
    "professionalId" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_employer_blocks_pkey" PRIMARY KEY ("professionalId","employerId")
);

-- CreateTable
CREATE TABLE "talent_vacancies" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "profession" VARCHAR(60) NOT NULL,
    "jobType" VARCHAR(20) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "locality" VARCHAR(120),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "salaryMinPaise" INTEGER NOT NULL,
    "salaryMaxPaise" INTEGER,
    "payPeriod" VARCHAR(8) NOT NULL DEFAULT 'MONTH',
    "commissionText" VARCHAR(200),
    "incentiveText" VARCHAR(200),
    "experienceMinMonths" INTEGER NOT NULL DEFAULT 0,
    "skills" TEXT[],
    "description" VARCHAR(4000) NOT NULL,
    "responsibilities" VARCHAR(3000),
    "workingHours" VARCHAR(120) NOT NULL,
    "workingDays" VARCHAR(120) NOT NULL,
    "weeklyLeave" VARCHAR(120),
    "accommodation" BOOLEAN NOT NULL DEFAULT false,
    "food" BOOLEAN NOT NULL DEFAULT false,
    "transport" BOOLEAN NOT NULL DEFAULT false,
    "openings" INTEGER NOT NULL DEFAULT 1,
    "joiningDate" DATE,
    "immediateJoining" BOOLEAN NOT NULL DEFAULT false,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "relocationOk" BOOLEAN NOT NULL DEFAULT false,
    "applyBy" DATE NOT NULL,
    "status" "TalentVacancyStatus" NOT NULL DEFAULT 'DRAFT',
    "flags" JSONB NOT NULL DEFAULT '[]',
    "reviewNote" VARCHAR(1000),
    "postedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_vacancies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_saved_jobs" (
    "professionalId" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_saved_jobs_pkey" PRIMARY KEY ("professionalId","vacancyId")
);

-- CreateTable
CREATE TABLE "talent_applications" (
    "id" TEXT NOT NULL,
    "vacancyId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "stage" "TalentStage" NOT NULL DEFAULT 'APPLIED',
    "note" VARCHAR(800),
    "sharePhone" BOOLEAN NOT NULL DEFAULT false,
    "interviewRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_reports" (
    "id" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "targetType" VARCHAR(20) NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" VARCHAR(30) NOT NULL,
    "details" VARCHAR(1000),
    "status" "TalentReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolutionNote" VARCHAR(1000),
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_audit_events" (
    "id" TEXT NOT NULL,
    "entityType" VARCHAR(20) NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" VARCHAR(60) NOT NULL,
    "fromStatus" VARCHAR(30),
    "toStatus" VARCHAR(30),
    "actorUserId" TEXT,
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "talent_professionals_userId_key" ON "talent_professionals"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "talent_professionals_slug_key" ON "talent_professionals"("slug");

-- CreateIndex
CREATE INDEX "talent_professionals_status_visibility_category_idx" ON "talent_professionals"("status", "visibility", "category");

-- CreateIndex
CREATE INDEX "talent_professionals_status_visibility_city_idx" ON "talent_professionals"("status", "visibility", "city");

-- CreateIndex
CREATE INDEX "talent_skills_nameKey_idx" ON "talent_skills"("nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "talent_skills_professionalId_nameKey_key" ON "talent_skills"("professionalId", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "talent_files_storageKey_key" ON "talent_files"("storageKey");

-- CreateIndex
CREATE INDEX "talent_files_professionalId_kind_idx" ON "talent_files"("professionalId", "kind");

-- CreateIndex
CREATE INDEX "talent_work_history_professionalId_idx" ON "talent_work_history"("professionalId");

-- CreateIndex
CREATE INDEX "talent_references_professionalId_idx" ON "talent_references"("professionalId");

-- CreateIndex
CREATE INDEX "talent_consents_professionalId_kind_createdAt_idx" ON "talent_consents"("professionalId", "kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "talent_employers_salonId_key" ON "talent_employers"("salonId");

-- CreateIndex
CREATE INDEX "talent_employers_status_createdAt_idx" ON "talent_employers"("status", "createdAt");

-- CreateIndex
CREATE INDEX "talent_employer_members_userId_idx" ON "talent_employer_members"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "talent_employer_members_employerId_userId_key" ON "talent_employer_members"("employerId", "userId");

-- CreateIndex
CREATE INDEX "talent_employer_blocks_employerId_idx" ON "talent_employer_blocks"("employerId");

-- CreateIndex
CREATE INDEX "talent_vacancies_status_applyBy_postedAt_idx" ON "talent_vacancies"("status", "applyBy", "postedAt");

-- CreateIndex
CREATE INDEX "talent_vacancies_status_profession_idx" ON "talent_vacancies"("status", "profession");

-- CreateIndex
CREATE INDEX "talent_vacancies_status_city_idx" ON "talent_vacancies"("status", "city");

-- CreateIndex
CREATE INDEX "talent_vacancies_employerId_status_idx" ON "talent_vacancies"("employerId", "status");

-- CreateIndex
CREATE INDEX "talent_vacancies_lat_lng_idx" ON "talent_vacancies"("lat", "lng");

-- CreateIndex
CREATE INDEX "talent_applications_professionalId_createdAt_idx" ON "talent_applications"("professionalId", "createdAt");

-- CreateIndex
CREATE INDEX "talent_applications_vacancyId_stage_idx" ON "talent_applications"("vacancyId", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "talent_applications_vacancyId_professionalId_key" ON "talent_applications"("vacancyId", "professionalId");

-- CreateIndex
CREATE INDEX "talent_reports_status_createdAt_idx" ON "talent_reports"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "talent_reports_reporterUserId_targetType_targetId_key" ON "talent_reports"("reporterUserId", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "talent_audit_events_entityType_entityId_createdAt_idx" ON "talent_audit_events"("entityType", "entityId", "createdAt");

-- AddForeignKey
ALTER TABLE "talent_professionals" ADD CONSTRAINT "talent_professionals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_skills" ADD CONSTRAINT "talent_skills_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_files" ADD CONSTRAINT "talent_files_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_work_history" ADD CONSTRAINT "talent_work_history_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_references" ADD CONSTRAINT "talent_references_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_consents" ADD CONSTRAINT "talent_consents_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_employers" ADD CONSTRAINT "talent_employers_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_employer_members" ADD CONSTRAINT "talent_employer_members_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "talent_employers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_employer_members" ADD CONSTRAINT "talent_employer_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_employer_blocks" ADD CONSTRAINT "talent_employer_blocks_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_employer_blocks" ADD CONSTRAINT "talent_employer_blocks_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "talent_employers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_vacancies" ADD CONSTRAINT "talent_vacancies_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "talent_employers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_saved_jobs" ADD CONSTRAINT "talent_saved_jobs_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_saved_jobs" ADD CONSTRAINT "talent_saved_jobs_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "talent_vacancies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_applications" ADD CONSTRAINT "talent_applications_vacancyId_fkey" FOREIGN KEY ("vacancyId") REFERENCES "talent_vacancies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_applications" ADD CONSTRAINT "talent_applications_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Rules Prisma cannot express.
ALTER TABLE "talent_professionals" ADD CONSTRAINT "talent_professionals_adult" CHECK ("dateOfBirth" <= ("createdAt"::date - INTERVAL '18 years'));
ALTER TABLE "talent_vacancies" ADD CONSTRAINT "talent_vacancies_pay" CHECK ("salaryMinPaise" > 0 AND ("salaryMaxPaise" IS NULL OR "salaryMaxPaise" >= "salaryMinPaise"));
ALTER TABLE "talent_vacancies" ADD CONSTRAINT "talent_vacancies_openings" CHECK ("openings" BETWEEN 1 AND 100);
-- A certificate can never be published, and before/after photos need the customer's consent.
ALTER TABLE "talent_files" ADD CONSTRAINT "talent_files_publication" CHECK (NOT "isPublic" OR ("kind" <> 'CERTIFICATE' AND ("kind" = 'PHOTO' OR "customerConsent")));

CREATE FUNCTION talent_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'talent_audit_events is append-only'; END $$;
CREATE TRIGGER talent_audit_events_append_only BEFORE UPDATE OR DELETE ON "talent_audit_events"
  FOR EACH ROW EXECUTE FUNCTION talent_audit_append_only();
