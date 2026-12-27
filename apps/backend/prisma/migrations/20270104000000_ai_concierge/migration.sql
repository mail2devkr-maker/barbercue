-- FastQue AI Concierge: additive only (new cg_* tables, no change to an existing table).
-- See docs/concierge/README.md. Rollback: rollback.sql next to docs/concierge/README.md.
-- CreateTable
CREATE TABLE "cg_config" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "config" JSONB NOT NULL,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cg_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_salon_settings" (
    "salonId" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "extraReplies" INTEGER NOT NULL DEFAULT 0,
    "alertedMonth" VARCHAR(7),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cg_salon_settings_pkey" PRIMARY KEY ("salonId")
);

-- CreateTable
CREATE TABLE "cg_faqs" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "question" VARCHAR(200) NOT NULL,
    "answer" VARCHAR(700) NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cg_faqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_styles" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "description" VARCHAR(300),
    "photoId" TEXT,
    "serviceIds" TEXT[],
    "tags" TEXT[],
    "occasions" TEXT[],
    "maintenance" VARCHAR(8),
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cg_styles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_wa_accounts" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "branchSalonIds" TEXT[],
    "phoneNumberId" VARCHAR(40) NOT NULL,
    "wabaId" VARCHAR(40) NOT NULL,
    "displayPhone" VARCHAR(32) NOT NULL,
    "verifiedName" VARCHAR(120),
    "tokenCipher" TEXT,
    "pinCipher" TEXT,
    "coexistence" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(16) NOT NULL DEFAULT 'CONNECTED',
    "quality" VARCHAR(16),
    "lastWebhookAt" TIMESTAMPTZ(6),
    "lastCheckedAt" TIMESTAMPTZ(6),
    "lastError" VARCHAR(300),
    "connectedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cg_wa_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_templates" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "language" VARCHAR(12) NOT NULL,
    "category" VARCHAR(16) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "syncedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_conversations" (
    "id" UUID NOT NULL,
    "channel" VARCHAR(12) NOT NULL,
    "scope" VARCHAR(8) NOT NULL,
    "salonId" TEXT,
    "waAccountId" UUID,
    "contactKey" VARCHAR(160),
    "contactPhone" VARCHAR(20),
    "contactName" VARCHAR(80),
    "customerId" TEXT,
    "tokenHash" VARCHAR(64),
    "state" VARCHAR(8) NOT NULL DEFAULT 'AI',
    "stateById" TEXT,
    "stateAt" TIMESTAMPTZ(6),
    "needsHuman" BOOLEAN NOT NULL DEFAULT false,
    "humanReason" VARCHAR(40),
    "language" VARCHAR(10),
    "context" JSONB NOT NULL DEFAULT '{}',
    "pendingId" UUID,
    "pending" JSONB,
    "lockToken" VARCHAR(40),
    "lockUntil" TIMESTAMPTZ(6),
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "lastInboundAt" TIMESTAMPTZ(6),
    "lastMessageAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_messages" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "author" VARCHAR(10) NOT NULL,
    "text" VARCHAR(4000) NOT NULL,
    "cards" JSONB,
    "actions" JSONB,
    "actionId" VARCHAR(200),
    "imageKey" VARCHAR(200),
    "externalId" VARCHAR(200),
    "replyToSeq" INTEGER,
    "sentByUserId" TEXT,
    "status" VARCHAR(12) NOT NULL DEFAULT 'DONE',
    "error" VARCHAR(200),
    "evidence" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_jobs" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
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

    CONSTRAINT "cg_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_tool_calls" (
    "id" UUID NOT NULL,
    "conversationId" UUID,
    "salonId" TEXT,
    "tool" VARCHAR(40) NOT NULL,
    "by" VARCHAR(8) NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "outcome" VARCHAR(60) NOT NULL,
    "sourceIds" TEXT[],
    "ms" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_tool_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_usage" (
    "id" UUID NOT NULL,
    "salonId" TEXT,
    "conversationId" UUID,
    "channel" VARCHAR(12) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "provider" VARCHAR(40),
    "model" VARCHAR(80),
    "category" VARCHAR(20),
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "costPaise" DECIMAL(12,3),
    "externalId" VARCHAR(200),
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "error" VARCHAR(120),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_bookings" (
    "id" UUID NOT NULL,
    "bookingId" TEXT,
    "queueEntryId" TEXT,
    "queueToken" TEXT,
    "proposalId" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "conversationId" UUID NOT NULL,
    "channel" VARCHAR(12) NOT NULL,
    "contactKey" VARCHAR(160),
    "customerId" TEXT,
    "valuePaise" INTEGER NOT NULL DEFAULT 0,
    "upsellPaise" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_waits" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "conversationId" UUID NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "serviceIds" TEXT[],
    "staffId" TEXT,
    "toldAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_waits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_link_codes" (
    "codeHash" VARCHAR(64) NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_link_codes_pkey" PRIMARY KEY ("codeHash")
);

-- CreateTable
CREATE TABLE "cg_wa_links" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "waAccountId" UUID NOT NULL,
    "contactKey" VARCHAR(160) NOT NULL,
    "contactPhone" VARCHAR(20),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_wa_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_preferences" (
    "userId" TEXT NOT NULL,
    "personalization" BOOLEAN NOT NULL DEFAULT false,
    "likes" TEXT[],
    "birthday" VARCHAR(5),
    "anniversary" VARCHAR(5),
    "consentAt" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cg_preferences_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "cg_consents" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "contactKey" VARCHAR(160) NOT NULL,
    "marketing" BOOLEAN NOT NULL DEFAULT false,
    "stopped" BOOLEAN NOT NULL DEFAULT false,
    "source" VARCHAR(24) NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_follow_ups" (
    "id" UUID NOT NULL,
    "salonId" TEXT NOT NULL,
    "conversationId" UUID NOT NULL,
    "contactKey" VARCHAR(160) NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "category" VARCHAR(12) NOT NULL,
    "dedupeKey" VARCHAR(200) NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "reason" VARCHAR(60),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_feedback" (
    "id" UUID NOT NULL,
    "salonId" TEXT,
    "conversationId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cg_audit" (
    "id" UUID NOT NULL,
    "salonId" TEXT,
    "actorUserId" TEXT,
    "type" VARCHAR(40) NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cg_audit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cg_faqs_salonId_approved_idx" ON "cg_faqs"("salonId", "approved");

-- CreateIndex
CREATE INDEX "cg_styles_salonId_approved_idx" ON "cg_styles"("salonId", "approved");

-- CreateIndex
CREATE UNIQUE INDEX "cg_wa_accounts_phoneNumberId_key" ON "cg_wa_accounts"("phoneNumberId");

-- CreateIndex
CREATE INDEX "cg_wa_accounts_salonId_idx" ON "cg_wa_accounts"("salonId");

-- CreateIndex
CREATE INDEX "cg_wa_accounts_wabaId_idx" ON "cg_wa_accounts"("wabaId");

-- CreateIndex
CREATE UNIQUE INDEX "cg_templates_accountId_kind_language_key" ON "cg_templates"("accountId", "kind", "language");

-- CreateIndex
CREATE UNIQUE INDEX "cg_conversations_tokenHash_key" ON "cg_conversations"("tokenHash");

-- CreateIndex
CREATE INDEX "cg_conversations_salonId_lastMessageAt_idx" ON "cg_conversations"("salonId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "cg_conversations_salonId_needsHuman_idx" ON "cg_conversations"("salonId", "needsHuman");

-- CreateIndex
CREATE INDEX "cg_conversations_customerId_idx" ON "cg_conversations"("customerId");

-- CreateIndex
CREATE INDEX "cg_conversations_lastMessageAt_idx" ON "cg_conversations"("lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "cg_conversations_waAccountId_contactKey_key" ON "cg_conversations"("waAccountId", "contactKey");

-- CreateIndex
CREATE INDEX "cg_messages_externalId_idx" ON "cg_messages"("externalId");

-- CreateIndex
CREATE UNIQUE INDEX "cg_messages_conversationId_seq_key" ON "cg_messages"("conversationId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "cg_messages_conversationId_externalId_key" ON "cg_messages"("conversationId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "cg_jobs_dedupeKey_key" ON "cg_jobs"("dedupeKey");

-- CreateIndex
CREATE INDEX "cg_jobs_status_runAt_idx" ON "cg_jobs"("status", "runAt");

-- CreateIndex
CREATE INDEX "cg_jobs_orderKey_status_createdAt_idx" ON "cg_jobs"("orderKey", "status", "createdAt");

-- CreateIndex
CREATE INDEX "cg_tool_calls_salonId_createdAt_idx" ON "cg_tool_calls"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "cg_tool_calls_conversationId_idx" ON "cg_tool_calls"("conversationId");

-- CreateIndex
CREATE INDEX "cg_tool_calls_ok_createdAt_idx" ON "cg_tool_calls"("ok", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "cg_usage_externalId_key" ON "cg_usage"("externalId");

-- CreateIndex
CREATE INDEX "cg_usage_salonId_createdAt_idx" ON "cg_usage"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "cg_usage_kind_createdAt_idx" ON "cg_usage"("kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "cg_bookings_bookingId_key" ON "cg_bookings"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "cg_bookings_queueEntryId_key" ON "cg_bookings"("queueEntryId");

-- CreateIndex
CREATE INDEX "cg_bookings_salonId_createdAt_idx" ON "cg_bookings"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "cg_bookings_contactKey_salonId_idx" ON "cg_bookings"("contactKey", "salonId");

-- CreateIndex
CREATE INDEX "cg_bookings_proposalId_idx" ON "cg_bookings"("proposalId");

-- CreateIndex
CREATE INDEX "cg_waits_salonId_day_idx" ON "cg_waits"("salonId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "cg_waits_conversationId_day_key" ON "cg_waits"("conversationId", "day");

-- CreateIndex
CREATE INDEX "cg_link_codes_userId_idx" ON "cg_link_codes"("userId");

-- CreateIndex
CREATE INDEX "cg_wa_links_userId_idx" ON "cg_wa_links"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "cg_wa_links_waAccountId_contactKey_key" ON "cg_wa_links"("waAccountId", "contactKey");

-- CreateIndex
CREATE UNIQUE INDEX "cg_consents_salonId_contactKey_key" ON "cg_consents"("salonId", "contactKey");

-- CreateIndex
CREATE UNIQUE INDEX "cg_follow_ups_dedupeKey_key" ON "cg_follow_ups"("dedupeKey");

-- CreateIndex
CREATE INDEX "cg_follow_ups_salonId_createdAt_idx" ON "cg_follow_ups"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "cg_follow_ups_contactKey_salonId_category_createdAt_idx" ON "cg_follow_ups"("contactKey", "salonId", "category", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "cg_feedback_conversationId_key" ON "cg_feedback"("conversationId");

-- CreateIndex
CREATE INDEX "cg_feedback_salonId_createdAt_idx" ON "cg_feedback"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "cg_audit_salonId_createdAt_idx" ON "cg_audit"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "cg_audit_type_createdAt_idx" ON "cg_audit"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "cg_templates" ADD CONSTRAINT "cg_templates_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "cg_wa_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cg_messages" ADD CONSTRAINT "cg_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "cg_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Only the values the application writes. ANY (ARRAY[...]) form so a backup and restore gives the same definition.
ALTER TABLE "cg_config" ADD CONSTRAINT "cg_config_single_row" CHECK ("id" = 1);
ALTER TABLE "cg_conversations" ADD CONSTRAINT "cg_conversations_channel" CHECK ("channel"::text = ANY (ARRAY['WEB'::text, 'WHATSAPP'::text]));
ALTER TABLE "cg_conversations" ADD CONSTRAINT "cg_conversations_scope" CHECK ("scope"::text = ANY (ARRAY['GLOBAL'::text, 'SALON'::text]));
ALTER TABLE "cg_conversations" ADD CONSTRAINT "cg_conversations_state" CHECK ("state"::text = ANY (ARRAY['AI'::text, 'HUMAN'::text, 'PAUSED'::text, 'CLOSED'::text]));
ALTER TABLE "cg_messages" ADD CONSTRAINT "cg_messages_author" CHECK ("author"::text = ANY (ARRAY['CUSTOMER'::text, 'AI'::text, 'HUMAN'::text, 'SYSTEM'::text]));
ALTER TABLE "cg_jobs" ADD CONSTRAINT "cg_jobs_status" CHECK ("status"::text = ANY (ARRAY['PENDING'::text, 'RUNNING'::text, 'DONE'::text, 'DEAD'::text]));
ALTER TABLE "cg_feedback" ADD CONSTRAINT "cg_feedback_rating" CHECK ("rating" >= 1 AND "rating" <= 5);
ALTER TABLE "cg_salon_settings" ADD CONSTRAINT "cg_salon_settings_extra" CHECK ("extraReplies" >= 0);
