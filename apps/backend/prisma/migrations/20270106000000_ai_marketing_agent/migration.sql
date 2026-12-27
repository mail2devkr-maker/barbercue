-- FastQue AI Marketing Agent (docs/marketing-agent/). Additive only: new mk_* tables, no existing table changes.
-- CreateTable
CREATE TABLE "mk_config" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "settings" JSONB NOT NULL,
    "brand" JSONB,
    "mode" VARCHAR(12) NOT NULL DEFAULT 'SIMULATION',
    "stopped" BOOLEAN NOT NULL DEFAULT false,
    "stoppedReason" VARCHAR(200),
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_characters" (
    "key" VARCHAR(40) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "role" VARCHAR(120) NOT NULL,
    "description" VARCHAR(600) NOT NULL,
    "look" JSONB NOT NULL,
    "voice" VARCHAR(20) NOT NULL,
    "speed" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_characters_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "mk_series" (
    "key" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "premise" VARCHAR(500) NOT NULL,
    "pillar" VARCHAR(16) NOT NULL,
    "language" VARCHAR(10) NOT NULL,
    "characters" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_series_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "mk_insights" (
    "id" UUID NOT NULL,
    "dedupeKey" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "topic" VARCHAR(160) NOT NULL,
    "summary" VARCHAR(1000) NOT NULL,
    "source" VARCHAR(200) NOT NULL,
    "url" VARCHAR(500),
    "evidence" VARCHAR(12) NOT NULL,
    "observedOn" DATE NOT NULL,
    "city" VARCHAR(80),
    "personas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "need" VARCHAR(20),
    "strength" INTEGER NOT NULL,
    "relevance" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_ideas" (
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "concept" VARCHAR(1200) NOT NULL,
    "hook" VARCHAR(160) NOT NULL,
    "persona" VARCHAR(20) NOT NULL,
    "pillar" VARCHAR(16) NOT NULL,
    "format" VARCHAR(20) NOT NULL,
    "emotion" VARCHAR(12) NOT NULL,
    "need" VARCHAR(20),
    "language" VARCHAR(10) NOT NULL,
    "city" VARCHAR(80),
    "cta" VARCHAR(12) NOT NULL,
    "seriesKey" VARCHAR(40),
    "origin" VARCHAR(10) NOT NULL,
    "state" VARCHAR(12) NOT NULL DEFAULT 'NEW',
    "score" INTEGER NOT NULL DEFAULT 0,
    "scoreParts" JSONB NOT NULL DEFAULT '{}',
    "experimental" BOOLEAN NOT NULL DEFAULT false,
    "similarTo" UUID,
    "similarity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "embedding" DOUBLE PRECISION[],
    "embedder" VARCHAR(40) NOT NULL,
    "insightIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reason" VARCHAR(300),
    "parentId" UUID,
    "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_ideas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_contents" (
    "id" UUID NOT NULL,
    "ideaId" UUID,
    "parentId" UUID,
    "title" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(10) NOT NULL DEFAULT 'REEL',
    "language" VARCHAR(10) NOT NULL,
    "city" VARCHAR(80),
    "persona" VARCHAR(20) NOT NULL,
    "pillar" VARCHAR(16) NOT NULL,
    "format" VARCHAR(20) NOT NULL,
    "seriesKey" VARCHAR(40),
    "episode" INTEGER,
    "need" VARCHAR(20),
    "emotion" VARCHAR(12) NOT NULL,
    "cta" VARCHAR(12) NOT NULL,
    "hook" VARCHAR(160) NOT NULL,
    "tier" VARCHAR(10) NOT NULL DEFAULT 'ECONOMY',
    "state" VARCHAR(12) NOT NULL DEFAULT 'SCRIPT',
    "stateReason" VARCHAR(500),
    "version" INTEGER NOT NULL DEFAULT 1,
    "script" JSONB NOT NULL,
    "approvedVersion" INTEGER,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "code" VARCHAR(12) NOT NULL,
    "origin" VARCHAR(10) NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "fixes" INTEGER NOT NULL DEFAULT 0,
    "estMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_versions" (
    "id" UUID NOT NULL,
    "contentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "script" JSONB NOT NULL,
    "note" VARCHAR(300) NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_assets" (
    "id" UUID NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "storageKey" VARCHAR(300) NOT NULL,
    "mime" VARCHAR(40) NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "licence" VARCHAR(12) NOT NULL,
    "source" VARCHAR(300) NOT NULL,
    "attribution" VARCHAR(300),
    "people" VARCHAR(10) NOT NULL,
    "consentNote" VARCHAR(300),
    "expiresAt" TIMESTAMPTZ(6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_cache" (
    "key" VARCHAR(64) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "storageKey" VARCHAR(300) NOT NULL,
    "bytes" INTEGER NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "usedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_cache_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "mk_renders" (
    "id" UUID NOT NULL,
    "contentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "ratio" VARCHAR(5) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'DONE',
    "storageKey" VARCHAR(300) NOT NULL,
    "coverKey" VARCHAR(300) NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "bytes" INTEGER NOT NULL,
    "seconds" DOUBLE PRECISION NOT NULL,
    "timeline" JSONB NOT NULL,
    "assets" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tookMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_renders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_reviews" (
    "id" UUID NOT NULL,
    "contentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "method" VARCHAR(8) NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_campaigns" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "objective" VARCHAR(300) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    "personas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "language" VARCHAR(10) NOT NULL,
    "cta" VARCHAR(12) NOT NULL,
    "platforms" TEXT[],
    "budgetUsd" DOUBLE PRECISION NOT NULL,
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "endsAt" TIMESTAMPTZ(6) NOT NULL,
    "createdBy" TEXT NOT NULL,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_posts" (
    "id" UUID NOT NULL,
    "contentId" UUID NOT NULL,
    "campaignId" UUID,
    "platform" VARCHAR(10) NOT NULL,
    "version" INTEGER NOT NULL,
    "ratio" VARCHAR(5) NOT NULL DEFAULT '9:16',
    "caption" VARCHAR(5000) NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'PLANNED',
    "externalId" VARCHAR(200),
    "pendingId" VARCHAR(1000),
    "url" VARCHAR(500),
    "error" VARCHAR(300),
    "publishedAt" TIMESTAMPTZ(6),
    "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_metrics" (
    "id" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "views" INTEGER,
    "reach" INTEGER,
    "impressions" INTEGER,
    "avgWatchSeconds" DOUBLE PRECISION,
    "completionRate" DOUBLE PRECISION,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,
    "profileVisits" INTEGER,
    "follows" INTEGER,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_clicks" (
    "code" VARCHAR(12) NOT NULL,
    "day" DATE NOT NULL,
    "target" VARCHAR(12) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "mk_clicks_pkey" PRIMARY KEY ("code","day","target")
);

-- CreateTable
CREATE TABLE "mk_touches" (
    "id" UUID NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    "channel" VARCHAR(12) NOT NULL,
    "externalKey" VARCHAR(80) NOT NULL,
    "prospectId" UUID,
    "saLeadId" UUID,
    "firstTouch" BOOLEAN NOT NULL DEFAULT true,
    "handedOver" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_touches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_comments" (
    "id" UUID NOT NULL,
    "platform" VARCHAR(10) NOT NULL,
    "externalId" VARCHAR(200) NOT NULL,
    "postId" UUID,
    "author" VARCHAR(120),
    "text" VARCHAR(2000) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "escalate" BOOLEAN NOT NULL DEFAULT false,
    "reply" VARCHAR(1000),
    "status" VARCHAR(10) NOT NULL DEFAULT 'NEW',
    "repliedAt" TIMESTAMPTZ(6),
    "at" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_ads" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "contentId" UUID NOT NULL,
    "network" VARCHAR(8) NOT NULL,
    "dailyBudgetUsd" DOUBLE PRECISION NOT NULL,
    "totalBudgetUsd" DOUBLE PRECISION NOT NULL,
    "days" INTEGER NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'PROPOSED',
    "statusReason" VARCHAR(300),
    "code" VARCHAR(12) NOT NULL,
    "externalId" VARCHAR(200),
    "spentMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "results" JSONB NOT NULL DEFAULT '{}',
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMPTZ(6),
    "startedAt" TIMESTAMPTZ(6),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "mk_ads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_experiments" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "variable" VARCHAR(12) NOT NULL,
    "metric" VARCHAR(12) NOT NULL,
    "contentIds" TEXT[],
    "minViews" INTEGER NOT NULL,
    "startsAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMPTZ(6) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'RUNNING',
    "result" JSONB,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_experiments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_learnings" (
    "id" UUID NOT NULL,
    "week" VARCHAR(10) NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "text" VARCHAR(500) NOT NULL,
    "evidence" JSONB NOT NULL,
    "change" JSONB,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_learnings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_jobs" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "lane" VARCHAR(6) NOT NULL DEFAULT 'LIGHT',
    "dedupeKey" VARCHAR(200) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockUntil" TIMESTAMPTZ(6),
    "progress" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(400),
    "doneAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_usage" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "model" VARCHAR(80),
    "contentId" UUID,
    "units" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "actual" BOOLEAN NOT NULL DEFAULT false,
    "reserved" BOOLEAN NOT NULL DEFAULT false,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "error" VARCHAR(160),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mk_events" (
    "id" UUID NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "refId" VARCHAR(60),
    "data" JSONB,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mk_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mk_insights_dedupeKey_key" ON "mk_insights"("dedupeKey");

-- CreateIndex
CREATE INDEX "mk_insights_kind_observedOn_idx" ON "mk_insights"("kind", "observedOn");

-- CreateIndex
CREATE INDEX "mk_ideas_state_score_idx" ON "mk_ideas"("state", "score");

-- CreateIndex
CREATE INDEX "mk_ideas_createdAt_idx" ON "mk_ideas"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "mk_contents_code_key" ON "mk_contents"("code");

-- CreateIndex
CREATE INDEX "mk_contents_state_updatedAt_idx" ON "mk_contents"("state", "updatedAt");

-- CreateIndex
CREATE INDEX "mk_contents_seriesKey_episode_idx" ON "mk_contents"("seriesKey", "episode");

-- CreateIndex
CREATE UNIQUE INDEX "mk_versions_contentId_version_key" ON "mk_versions"("contentId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "mk_assets_key_key" ON "mk_assets"("key");

-- CreateIndex
CREATE INDEX "mk_assets_kind_active_idx" ON "mk_assets"("kind", "active");

-- CreateIndex
CREATE INDEX "mk_cache_usedAt_idx" ON "mk_cache"("usedAt");

-- CreateIndex
CREATE UNIQUE INDEX "mk_renders_contentId_version_ratio_key" ON "mk_renders"("contentId", "version", "ratio");

-- CreateIndex
CREATE INDEX "mk_reviews_contentId_createdAt_idx" ON "mk_reviews"("contentId", "createdAt");

-- CreateIndex
CREATE INDEX "mk_campaigns_status_startsAt_idx" ON "mk_campaigns"("status", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "mk_posts_code_key" ON "mk_posts"("code");

-- CreateIndex
CREATE INDEX "mk_posts_status_at_idx" ON "mk_posts"("status", "at");

-- CreateIndex
CREATE INDEX "mk_posts_contentId_idx" ON "mk_posts"("contentId");

-- CreateIndex
CREATE UNIQUE INDEX "mk_posts_platform_externalId_key" ON "mk_posts"("platform", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "mk_metrics_postId_day_key" ON "mk_metrics"("postId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "mk_touches_externalKey_key" ON "mk_touches"("externalKey");

-- CreateIndex
CREATE INDEX "mk_touches_code_idx" ON "mk_touches"("code");

-- CreateIndex
CREATE INDEX "mk_touches_prospectId_idx" ON "mk_touches"("prospectId");

-- CreateIndex
CREATE INDEX "mk_touches_saLeadId_idx" ON "mk_touches"("saLeadId");

-- CreateIndex
CREATE INDEX "mk_comments_status_at_idx" ON "mk_comments"("status", "at");

-- CreateIndex
CREATE UNIQUE INDEX "mk_comments_platform_externalId_key" ON "mk_comments"("platform", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "mk_ads_code_key" ON "mk_ads"("code");

-- CreateIndex
CREATE INDEX "mk_ads_status_idx" ON "mk_ads"("status");

-- CreateIndex
CREATE UNIQUE INDEX "mk_learnings_week_key_key" ON "mk_learnings"("week", "key");

-- CreateIndex
CREATE UNIQUE INDEX "mk_jobs_dedupeKey_key" ON "mk_jobs"("dedupeKey");

-- CreateIndex
CREATE INDEX "mk_jobs_status_lane_runAt_idx" ON "mk_jobs"("status", "lane", "runAt");

-- CreateIndex
CREATE INDEX "mk_usage_createdAt_idx" ON "mk_usage"("createdAt");

-- CreateIndex
CREATE INDEX "mk_usage_kind_createdAt_idx" ON "mk_usage"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "mk_usage_contentId_idx" ON "mk_usage"("contentId");

-- CreateIndex
CREATE INDEX "mk_events_createdAt_idx" ON "mk_events"("createdAt");

-- CreateIndex
CREATE INDEX "mk_events_refId_createdAt_idx" ON "mk_events"("refId", "createdAt");

-- AddForeignKey
ALTER TABLE "mk_contents" ADD CONSTRAINT "mk_contents_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "mk_ideas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mk_versions" ADD CONSTRAINT "mk_versions_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "mk_contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mk_renders" ADD CONSTRAINT "mk_renders_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "mk_contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mk_reviews" ADD CONSTRAINT "mk_reviews_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "mk_contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mk_posts" ADD CONSTRAINT "mk_posts_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "mk_contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mk_posts" ADD CONSTRAINT "mk_posts_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "mk_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mk_metrics" ADD CONSTRAINT "mk_metrics_postId_fkey" FOREIGN KEY ("postId") REFERENCES "mk_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mk_ads" ADD CONSTRAINT "mk_ads_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "mk_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What may stand in the columns that steer the agent. ANY(ARRAY[...]) survives a backup and restore unchanged.
ALTER TABLE "mk_config" ADD CONSTRAINT "mk_config_mode_check" CHECK ("mode"::text = ANY (ARRAY['SIMULATION'::text, 'LIVE'::text]));
ALTER TABLE "mk_config" ADD CONSTRAINT "mk_config_one_row_check" CHECK ("id" = 1);
ALTER TABLE "mk_ideas" ADD CONSTRAINT "mk_ideas_state_check" CHECK ("state"::text = ANY (ARRAY['NEW'::text, 'SHORTLISTED'::text, 'APPROVED'::text, 'REJECTED'::text, 'USED'::text]));
ALTER TABLE "mk_ideas" ADD CONSTRAINT "mk_ideas_language_check" CHECK ("language"::text = ANY (ARRAY['en'::text, 'hinglish'::text, 'hi'::text]));
ALTER TABLE "mk_ideas" ADD CONSTRAINT "mk_ideas_score_check" CHECK ("score" >= 0 AND "score" <= 100);
ALTER TABLE "mk_contents" ADD CONSTRAINT "mk_contents_state_check" CHECK ("state"::text = ANY (ARRAY['SCRIPT'::text, 'PRODUCING'::text, 'NEEDS_WORK'::text, 'READY'::text, 'APPROVED'::text, 'REJECTED'::text, 'ARCHIVED'::text]));
ALTER TABLE "mk_contents" ADD CONSTRAINT "mk_contents_language_check" CHECK ("language"::text = ANY (ARRAY['en'::text, 'hinglish'::text, 'hi'::text]));
-- Nothing counts as approved without the person, the time and the exact version.
ALTER TABLE "mk_contents" ADD CONSTRAINT "mk_contents_approval_check" CHECK ("state"::text <> 'APPROVED'::text OR ("approvedBy" IS NOT NULL AND "approvedAt" IS NOT NULL AND "approvedVersion" = "version"));
ALTER TABLE "mk_posts" ADD CONSTRAINT "mk_posts_status_check" CHECK ("status"::text = ANY (ARRAY['PLANNED'::text, 'PUBLISHING'::text, 'PUBLISHED'::text, 'SIMULATED'::text, 'MANUAL'::text, 'FAILED'::text, 'CANCELLED'::text]));
ALTER TABLE "mk_campaigns" ADD CONSTRAINT "mk_campaigns_status_check" CHECK ("status"::text = ANY (ARRAY['DRAFT'::text, 'RUNNING'::text, 'PAUSED'::text, 'FINISHED'::text]));
ALTER TABLE "mk_ads" ADD CONSTRAINT "mk_ads_status_check" CHECK ("status"::text = ANY (ARRAY['PROPOSED'::text, 'APPROVED'::text, 'RUNNING'::text, 'PAUSED'::text, 'STOPPED'::text, 'FAILED'::text]));
ALTER TABLE "mk_ads" ADD CONSTRAINT "mk_ads_budget_check" CHECK ("dailyBudgetUsd" > 0 AND "totalBudgetUsd" >= "dailyBudgetUsd" AND "days" >= 1);
ALTER TABLE "mk_assets" ADD CONSTRAINT "mk_assets_licence_check" CHECK ("licence"::text = ANY (ARRAY['OWNED'::text, 'AI_OWN'::text, 'STOCK'::text, 'CC0'::text, 'CC_BY'::text, 'PERMISSION'::text]));
ALTER TABLE "mk_assets" ADD CONSTRAINT "mk_assets_people_check" CHECK ("people"::text = ANY (ARRAY['NONE'::text, 'AI'::text, 'CONSENT'::text]));
ALTER TABLE "mk_assets" ADD CONSTRAINT "mk_assets_consent_check" CHECK ("people"::text <> 'CONSENT'::text OR "consentNote" IS NOT NULL);
ALTER TABLE "mk_insights" ADD CONSTRAINT "mk_insights_evidence_check" CHECK ("evidence"::text = ANY (ARRAY['VERIFIED'::text, 'REPORTED'::text, 'OWN_DATA'::text, 'EVERGREEN'::text]));
ALTER TABLE "mk_jobs" ADD CONSTRAINT "mk_jobs_status_check" CHECK ("status"::text = ANY (ARRAY['PENDING'::text, 'RUNNING'::text, 'DONE'::text, 'DEAD'::text, 'CANCELLED'::text]));
ALTER TABLE "mk_learnings" ADD CONSTRAINT "mk_learnings_status_check" CHECK ("status"::text = ANY (ARRAY['OPEN'::text, 'ACCEPTED'::text, 'REFUSED'::text]));
ALTER TABLE "mk_comments" ADD CONSTRAINT "mk_comments_status_check" CHECK ("status"::text = ANY (ARRAY['NEW'::text, 'DRAFTED'::text, 'REPLIED'::text, 'IGNORED'::text, 'ESCALATED'::text]));
