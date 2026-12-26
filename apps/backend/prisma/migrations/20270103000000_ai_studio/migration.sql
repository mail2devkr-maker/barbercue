-- Additive: FastQue AI Studio. New tables only; the feature stays OFF until an admin turns it on.
-- CreateTable
CREATE TABLE "ai_studio_settings" (
    "id" VARCHAR(8) NOT NULL DEFAULT 'main',
    "rollout" VARCHAR(8) NOT NULL DEFAULT 'OFF',
    "pilotSalonIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "freeMonthlyCredits" INTEGER NOT NULL DEFAULT 10,
    "maxDailyRendersPerSalon" INTEGER NOT NULL DEFAULT 20,
    "retentionDays" INTEGER NOT NULL DEFAULT 180,
    "disabledTemplateIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_studio_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_studio_brands" (
    "salonId" TEXT NOT NULL,
    "accentColor" VARCHAR(7),
    "tagline" VARCHAR(60) NOT NULL DEFAULT '',
    "instagram" VARCHAR(31) NOT NULL DEFAULT '',
    "logoKey" VARCHAR(200),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_studio_brands_pkey" PRIMARY KEY ("salonId")
);

-- CreateTable
CREATE TABLE "ai_studio_projects" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "title" VARCHAR(80) NOT NULL DEFAULT '',
    "settings" JSONB NOT NULL,
    "caption" TEXT,
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "plannedFor" VARCHAR(10),
    "sharedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_studio_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_studio_media" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "role" VARCHAR(8) NOT NULL DEFAULT 'NONE',
    "position" INTEGER NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "focusX" DOUBLE PRECISION,
    "focusY" DOUBLE PRECISION,
    "name" VARCHAR(200) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "receivedBytes" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(12) NOT NULL DEFAULT 'UPLOADING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "heartbeatAt" TIMESTAMPTZ(6),
    "fileKey" VARCHAR(200),
    "thumbKey" VARCHAR(200),
    "storedBytes" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER,
    "height" INTEGER,
    "durationMs" INTEGER,
    "hasAudio" BOOLEAN NOT NULL DEFAULT false,
    "analysis" JSONB,
    "errorMessage" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_studio_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_studio_renders" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "salonId" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "requestKey" VARCHAR(80) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'QUEUED',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "heartbeatAt" TIMESTAMPTZ(6),
    "creditSource" VARCHAR(8) NOT NULL,
    "consentAt" TIMESTAMPTZ(6) NOT NULL,
    "settings" JSONB NOT NULL,
    "timeline" JSONB,
    "templateId" VARCHAR(40),
    "fileKey" VARCHAR(200),
    "coverKey" VARCHAR(200),
    "storedBytes" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER,
    "height" INTEGER,
    "durationMs" INTEGER,
    "renderMs" INTEGER,
    "errorMessage" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "ai_studio_renders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_studio_credit_grants" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "grantKey" VARCHAR(80) NOT NULL,
    "grantedById" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_studio_credit_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_studio_projects_salonId_updatedAt_idx" ON "ai_studio_projects"("salonId", "updatedAt");

-- CreateIndex
CREATE INDEX "ai_studio_media_projectId_position_idx" ON "ai_studio_media"("projectId", "position");

-- CreateIndex
CREATE INDEX "ai_studio_media_status_createdAt_idx" ON "ai_studio_media"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ai_studio_renders_projectId_createdAt_idx" ON "ai_studio_renders"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_studio_renders_status_createdAt_idx" ON "ai_studio_renders"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ai_studio_renders_salonId_createdAt_idx" ON "ai_studio_renders"("salonId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ai_studio_renders_salonId_requestKey_key" ON "ai_studio_renders"("salonId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "ai_studio_credit_grants_grantKey_key" ON "ai_studio_credit_grants"("grantKey");

-- CreateIndex
CREATE INDEX "ai_studio_credit_grants_salonId_idx" ON "ai_studio_credit_grants"("salonId");

-- AddForeignKey
ALTER TABLE "ai_studio_brands" ADD CONSTRAINT "ai_studio_brands_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_studio_projects" ADD CONSTRAINT "ai_studio_projects_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_studio_media" ADD CONSTRAINT "ai_studio_media_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ai_studio_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_studio_renders" ADD CONSTRAINT "ai_studio_renders_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ai_studio_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_studio_credit_grants" ADD CONSTRAINT "ai_studio_credit_grants_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

