-- CreateEnum
CREATE TYPE "ProblemReportPriority" AS ENUM ('CO_FOUNDER', 'GENERAL');

-- CreateEnum
CREATE TYPE "ProblemReportStatus" AS ENUM ('NEW', 'IN_REVIEW', 'FIXED', 'NOT_VALID', 'WAITING_FOR_OWNER', 'PLANNED', 'CLOSED');

-- CreateTable
CREATE TABLE "problem_reports" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "priority" "ProblemReportPriority" NOT NULL,
    "status" "ProblemReportStatus" NOT NULL DEFAULT 'NEW',
    "category" VARCHAR(40),
    "description" VARCHAR(3000) NOT NULL,
    "pageUrl" VARCHAR(500),
    "platform" VARCHAR(40),
    "appVersion" VARCHAR(40),
    "userAgent" VARCHAR(300),
    "internalNote" VARCHAR(4000),
    "fixReference" VARCHAR(300),
    "resolvedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "problem_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "problem_report_images" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "storageKey" VARCHAR(300) NOT NULL,
    "mimeType" VARCHAR(60) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "problem_report_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "problem_report_messages" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "authorUserId" TEXT,
    "fromFastQue" BOOLEAN NOT NULL DEFAULT false,
    "body" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "problem_report_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "problem_reports_number_key" ON "problem_reports"("number");

-- CreateIndex
CREATE INDEX "problem_reports_reporterUserId_createdAt_idx" ON "problem_reports"("reporterUserId", "createdAt");

-- CreateIndex
CREATE INDEX "problem_reports_priority_status_createdAt_idx" ON "problem_reports"("priority", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "problem_report_images_storageKey_key" ON "problem_report_images"("storageKey");

-- CreateIndex
CREATE INDEX "problem_report_images_reportId_idx" ON "problem_report_images"("reportId");

-- CreateIndex
CREATE INDEX "problem_report_messages_reportId_createdAt_idx" ON "problem_report_messages"("reportId", "createdAt");

-- AddForeignKey
ALTER TABLE "problem_reports" ADD CONSTRAINT "problem_reports_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "problem_report_images" ADD CONSTRAINT "problem_report_images_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "problem_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "problem_report_messages" ADD CONSTRAINT "problem_report_messages_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "problem_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

