-- FastQue AI Sales Agent (docs/sales-agent/). Additive only: twelve new sa_* tables, no existing table changes.
-- CreateTable
CREATE TABLE "sa_config" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "settings" JSONB NOT NULL,
    "mode" VARCHAR(12) NOT NULL DEFAULT 'SIMULATION',
    "stopped" BOOLEAN NOT NULL DEFAULT false,
    "stoppedReason" VARCHAR(200),
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sa_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_leads" (
    "id" UUID NOT NULL,
    "prospectId" UUID,
    "crmLeadId" TEXT,
    "crmMeetingId" UUID,
    "salonId" TEXT,
    "registeredUserId" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "name" VARCHAR(200) NOT NULL,
    "ownerName" VARCHAR(120),
    "phone" VARCHAR(20),
    "email" VARCHAR(254),
    "category" VARCHAR(20) NOT NULL,
    "segment" VARCHAR(16) NOT NULL,
    "city" VARCHAR(80),
    "locality" VARCHAR(120),
    "addressLine" VARCHAR(400),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "source" VARCHAR(24) NOT NULL,
    "sourceScore" INTEGER NOT NULL DEFAULT 0,
    "language" VARCHAR(10) NOT NULL DEFAULT 'hinglish',
    "status" VARCHAR(20) NOT NULL DEFAULT 'CONSENT_REQUIRED',
    "statusReason" VARCHAR(300),
    "stage" VARCHAR(12) NOT NULL DEFAULT 'INTRO',
    "score" INTEGER NOT NULL DEFAULT 0,
    "band" VARCHAR(12) NOT NULL DEFAULT 'LOW',
    "memory" JSONB NOT NULL DEFAULT '{}',
    "research" JSONB NOT NULL DEFAULT '{}',
    "summary" VARCHAR(1500),
    "sentiment" VARCHAR(10),
    "humanControl" BOOLEAN NOT NULL DEFAULT false,
    "waitingForPerson" BOOLEAN NOT NULL DEFAULT false,
    "assignedEmployeeId" TEXT,
    "assignedAt" TIMESTAMPTZ(6),
    "acceptedAt" TIMESTAMPTZ(6),
    "brief" JSONB,
    "outcome" VARCHAR(24),
    "outcomeData" JSONB,
    "campaignId" UUID,
    "variant" VARCHAR(120),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextFollowUpAt" TIMESTAMPTZ(6),
    "meetingAt" TIMESTAMPTZ(6),
    "joinTokenHash" VARCHAR(64),
    "joinExpiresAt" TIMESTAMPTZ(6),
    "joinOpenedAt" TIMESTAMPTZ(6),
    "lastInboundAt" TIMESTAMPTZ(6),
    "lastOutboundAt" TIMESTAMPTZ(6),
    "qualifiedAt" TIMESTAMPTZ(6),
    "readyAt" TIMESTAMPTZ(6),
    "onboardedAt" TIMESTAMPTZ(6),
    "activatedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sa_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_consents" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "wording" VARCHAR(1000) NOT NULL,
    "version" VARCHAR(40),
    "capturedAt" TIMESTAMPTZ(6) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "withdrawnAt" TIMESTAMPTZ(6),
    "recordedByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sa_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_campaigns" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "channel" VARCHAR(10) NOT NULL DEFAULT 'WHATSAPP',
    "status" VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    "statusReason" VARCHAR(200),
    "cities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "localities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "language" VARCHAR(10) NOT NULL,
    "templates" TEXT[],
    "followUpTemplates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dailyLimit" INTEGER NOT NULL,
    "budgetUsd" DOUBLE PRECISION NOT NULL,
    "monthlyBudgetUsd" DOUBLE PRECISION NOT NULL,
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "endsAt" TIMESTAMPTZ(6) NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sa_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_templates" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "language" VARCHAR(10) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "category" VARCHAR(20) NOT NULL DEFAULT 'MARKETING',
    "status" VARCHAR(20) NOT NULL DEFAULT 'NOT_SUBMITTED',
    "checkedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sa_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_messages" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "campaignId" UUID,
    "channel" VARCHAR(10) NOT NULL,
    "direction" VARCHAR(3) NOT NULL,
    "author" VARCHAR(8) NOT NULL,
    "authorUserId" TEXT,
    "purpose" VARCHAR(10) NOT NULL,
    "kind" VARCHAR(10) NOT NULL DEFAULT 'text',
    "text" VARCHAR(4000) NOT NULL,
    "payload" JSONB,
    "template" VARCHAR(120),
    "act" VARCHAR(24),
    "status" VARCHAR(16) NOT NULL,
    "externalId" VARCHAR(200),
    "error" VARCHAR(300),
    "usedModel" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(6),
    "deliveredAt" TIMESTAMPTZ(6),
    "readAt" TIMESTAMPTZ(6),

    CONSTRAINT "sa_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_evidence" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "factor" VARCHAR(16) NOT NULL,
    "quote" VARCHAR(500) NOT NULL,
    "by" VARCHAR(8) NOT NULL,
    "messageId" UUID,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sa_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_objections" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "quote" VARCHAR(500) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sa_objections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_playbooks" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    "note" VARCHAR(300) NOT NULL,
    "content" JSONB NOT NULL,
    "evaluation" JSONB,
    "createdByUserId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "publishedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sa_playbooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_jobs" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "dedupeKey" VARCHAR(260) NOT NULL,
    "orderKey" VARCHAR(200),
    "payload" JSONB NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockUntil" TIMESTAMPTZ(6),
    "lastError" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMPTZ(6),

    CONSTRAINT "sa_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_usage" (
    "id" UUID NOT NULL,
    "leadId" UUID,
    "campaignId" UUID,
    "channel" VARCHAR(10) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "provider" VARCHAR(40),
    "model" VARCHAR(80),
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "actual" BOOLEAN NOT NULL DEFAULT false,
    "externalId" VARCHAR(200),
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "error" VARCHAR(120),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sa_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sa_events" (
    "id" UUID NOT NULL,
    "leadId" UUID,
    "type" VARCHAR(30) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "data" JSONB,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sa_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sa_leads_prospectId_key" ON "sa_leads"("prospectId");

-- CreateIndex
CREATE UNIQUE INDEX "sa_leads_crmLeadId_key" ON "sa_leads"("crmLeadId");

-- CreateIndex
CREATE UNIQUE INDEX "sa_leads_crmMeetingId_key" ON "sa_leads"("crmMeetingId");

-- CreateIndex
CREATE UNIQUE INDEX "sa_leads_joinTokenHash_key" ON "sa_leads"("joinTokenHash");

-- CreateIndex
CREATE INDEX "sa_leads_simulated_status_updatedAt_idx" ON "sa_leads"("simulated", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "sa_leads_phone_idx" ON "sa_leads"("phone");

-- CreateIndex
CREATE INDEX "sa_leads_city_status_idx" ON "sa_leads"("city", "status");

-- CreateIndex
CREATE INDEX "sa_leads_campaignId_status_idx" ON "sa_leads"("campaignId", "status");

-- CreateIndex
CREATE INDEX "sa_leads_assignedEmployeeId_status_idx" ON "sa_leads"("assignedEmployeeId", "status");

-- CreateIndex
CREATE INDEX "sa_leads_nextFollowUpAt_idx" ON "sa_leads"("nextFollowUpAt");

-- CreateIndex
CREATE UNIQUE INDEX "sa_consents_leadId_channel_capturedAt_key" ON "sa_consents"("leadId", "channel", "capturedAt");

-- CreateIndex
CREATE INDEX "sa_campaigns_status_startsAt_idx" ON "sa_campaigns"("status", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "sa_templates_name_language_key" ON "sa_templates"("name", "language");

-- CreateIndex
CREATE UNIQUE INDEX "sa_messages_externalId_key" ON "sa_messages"("externalId");

-- CreateIndex
CREATE INDEX "sa_messages_leadId_createdAt_idx" ON "sa_messages"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "sa_messages_status_createdAt_idx" ON "sa_messages"("status", "createdAt");

-- CreateIndex
CREATE INDEX "sa_messages_channel_direction_sentAt_idx" ON "sa_messages"("channel", "direction", "sentAt");

-- CreateIndex
CREATE INDEX "sa_messages_campaignId_purpose_createdAt_idx" ON "sa_messages"("campaignId", "purpose", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "sa_evidence_leadId_factor_key" ON "sa_evidence"("leadId", "factor");

-- CreateIndex
CREATE INDEX "sa_objections_key_status_idx" ON "sa_objections"("key", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sa_objections_leadId_key_key" ON "sa_objections"("leadId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "sa_playbooks_version_key" ON "sa_playbooks"("version");

-- CreateIndex
CREATE INDEX "sa_playbooks_status_idx" ON "sa_playbooks"("status");

-- CreateIndex
CREATE UNIQUE INDEX "sa_jobs_dedupeKey_key" ON "sa_jobs"("dedupeKey");

-- CreateIndex
CREATE INDEX "sa_jobs_status_runAt_idx" ON "sa_jobs"("status", "runAt");

-- CreateIndex
CREATE INDEX "sa_jobs_orderKey_status_createdAt_idx" ON "sa_jobs"("orderKey", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "sa_usage_externalId_key" ON "sa_usage"("externalId");

-- CreateIndex
CREATE INDEX "sa_usage_createdAt_idx" ON "sa_usage"("createdAt");

-- CreateIndex
CREATE INDEX "sa_usage_kind_createdAt_idx" ON "sa_usage"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "sa_usage_campaignId_createdAt_idx" ON "sa_usage"("campaignId", "createdAt");

-- CreateIndex
CREATE INDEX "sa_events_leadId_createdAt_idx" ON "sa_events"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "sa_events_type_createdAt_idx" ON "sa_events"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "sa_leads" ADD CONSTRAINT "sa_leads_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "sa_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sa_consents" ADD CONSTRAINT "sa_consents_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sa_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sa_messages" ADD CONSTRAINT "sa_messages_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sa_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sa_messages" ADD CONSTRAINT "sa_messages_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "sa_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sa_evidence" ADD CONSTRAINT "sa_evidence_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sa_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sa_objections" ADD CONSTRAINT "sa_objections_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "sa_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One settings row, and one published playbook at a time.
ALTER TABLE "sa_config" ADD CONSTRAINT "sa_config_one_row" CHECK ("id" = 1);
CREATE UNIQUE INDEX "sa_playbooks_one_published" ON "sa_playbooks" ("status") WHERE "status" = 'PUBLISHED';
-- One live lead per phone number: two agents can never write to the same salon side by side.
CREATE UNIQUE INDEX "sa_leads_phone_live" ON "sa_leads" ("phone") WHERE NOT "simulated" AND "phone" IS NOT NULL AND "status" <> 'DUPLICATE';
ALTER TABLE "sa_config" ADD CONSTRAINT "sa_config_mode" CHECK ("mode" = ANY (ARRAY['SIMULATION'::text, 'APPROVAL'::text, 'AUTONOMOUS'::text]));
