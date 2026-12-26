-- FastQue Lead Intelligence: additive only (new li_* tables, no change to an existing table).
-- See docs/lead-intelligence/README.md. Plain lat/lng columns: no PostgreSQL extension is needed.

-- CreateTable
CREATE TABLE "li_config" (
    "id" INTEGER NOT NULL,
    "settings" JSONB NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "pausedReason" VARCHAR(200),
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "li_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_areas" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "state" VARCHAR(80) NOT NULL,
    "country" VARCHAR(2) NOT NULL DEFAULT 'IN',
    "district" VARCHAR(80),
    "pinCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "radiusKm" DOUBLE PRECISION NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 50,
    "frequency" VARCHAR(10) NOT NULL DEFAULT 'DAILY',
    "hourIst" INTEGER NOT NULL DEFAULT 6,
    "nextRunAt" TIMESTAMPTZ(6),
    "sourceState" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "li_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_prospects" (
    "id" UUID NOT NULL,
    "areaId" UUID,
    "name" VARCHAR(200) NOT NULL,
    "nameKey" VARCHAR(200) NOT NULL,
    "brandKey" VARCHAR(200) NOT NULL,
    "category" VARCHAR(20) NOT NULL,
    "ownerName" VARCHAR(120),
    "ownerDesignation" VARCHAR(80),
    "ownerStatus" VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN',
    "ownerProof" VARCHAR(300),
    "phone" VARCHAR(20),
    "otherPhones" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "email" VARCHAR(254),
    "website" VARCHAR(500),
    "domain" VARCHAR(200),
    "socials" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "addressLine" VARCHAR(400),
    "locality" VARCHAR(120),
    "city" VARCHAR(80),
    "state" VARCHAR(80),
    "postalCode" VARCHAR(12),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "distanceKm" DOUBLE PRECISION,
    "branches" INTEGER,
    "operatingStatus" VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN',
    "openedOn" DATE,
    "rating" DOUBLE PRECISION,
    "reviewCount" INTEGER,
    "onlineBooking" BOOLEAN,
    "existingSoftware" VARCHAR(120),
    "notes" VARCHAR(2000),
    "lockedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "confidence" JSONB NOT NULL DEFAULT '{}',
    "dataConfidence" INTEGER NOT NULL DEFAULT 0,
    "score" INTEGER NOT NULL DEFAULT 0,
    "possibleMax" INTEGER NOT NULL DEFAULT 0,
    "band" VARCHAR(10) NOT NULL DEFAULT 'LOW',
    "fit" INTEGER NOT NULL DEFAULT 0,
    "scoreParts" JSONB NOT NULL DEFAULT '[]',
    "scoreVersion" INTEGER NOT NULL DEFAULT 1,
    "needs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "intentLevel" VARCHAR(12) NOT NULL DEFAULT 'GENERAL',
    "intentCategory" VARCHAR(20),
    "lastSignalAt" TIMESTAMPTZ(6),
    "sources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" VARCHAR(16) NOT NULL DEFAULT 'NEW',
    "rejectReason" VARCHAR(300),
    "mergedIntoId" UUID,
    "matchedSalonId" TEXT,
    "crmLeadId" TEXT,
    "websiteCheckedAt" TIMESTAMPTZ(6),
    "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "li_prospects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_evidence" (
    "id" UUID NOT NULL,
    "prospectId" UUID NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "externalId" VARCHAR(300) NOT NULL,
    "url" VARCHAR(500),
    "license" VARCHAR(120),
    "data" JSONB NOT NULL,
    "confidence" DOUBLE PRECISION,
    "collectedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6),

    CONSTRAINT "li_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_signals" (
    "id" UUID NOT NULL,
    "prospectId" UUID,
    "source" VARCHAR(20) NOT NULL,
    "externalId" VARCHAR(300) NOT NULL,
    "url" VARCHAR(500),
    "text" VARCHAR(4000) NOT NULL,
    "businessName" VARCHAR(160),
    "city" VARCHAR(80),
    "role" VARCHAR(20) NOT NULL,
    "roleConfidence" DOUBLE PRECISION NOT NULL,
    "level" VARCHAR(12) NOT NULL,
    "category" VARCHAR(20),
    "needs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "competitor" VARCHAR(40),
    "strength" DOUBLE PRECISION NOT NULL,
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keywordIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "classifier" VARCHAR(80) NOT NULL,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "postedAt" TIMESTAMPTZ(6),
    "collectedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "li_signals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_keywords" (
    "id" UUID NOT NULL,
    "phrase" VARCHAR(120) NOT NULL,
    "phraseKey" VARCHAR(160) NOT NULL,
    "category" VARCHAR(20) NOT NULL,
    "language" VARCHAR(10) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'ACTIVE',
    "origin" VARCHAR(12) NOT NULL DEFAULT 'SEED',
    "reason" VARCHAR(200),
    "lastSearchedAt" TIMESTAMPTZ(6),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "li_keywords_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_duplicates" (
    "id" UUID NOT NULL,
    "aId" UUID NOT NULL,
    "bId" UUID NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "li_duplicates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_runs" (
    "id" UUID NOT NULL,
    "trigger" VARCHAR(12) NOT NULL,
    "slotKey" VARCHAR(200),
    "status" VARCHAR(16) NOT NULL DEFAULT 'RUNNING',
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "startedByUserId" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "li_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_run_tasks" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "areaId" UUID,
    "source" VARCHAR(20) NOT NULL,
    "position" INTEGER NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMPTZ(6),
    "checkpoint" JSONB,
    "counts" JSONB NOT NULL DEFAULT '{}',
    "note" VARCHAR(500),
    "startedAt" TIMESTAMPTZ(6),
    "finishedAt" TIMESTAMPTZ(6),

    CONSTRAINT "li_run_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_usage" (
    "id" UUID NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "runId" UUID,
    "requests" INTEGER NOT NULL DEFAULT 1,
    "bytes" BIGINT NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "rateLimited" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "li_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_feedback" (
    "id" UUID NOT NULL,
    "prospectId" UUID NOT NULL,
    "outcome" VARCHAR(20) NOT NULL,
    "note" VARCHAR(500),
    "origin" VARCHAR(8) NOT NULL DEFAULT 'ADMIN',
    "score" INTEGER NOT NULL,
    "scoreVersion" INTEGER NOT NULL,
    "ownerStatus" VARCHAR(24) NOT NULL,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "li_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_score_models" (
    "version" INTEGER NOT NULL,
    "weights" JSONB NOT NULL,
    "note" VARCHAR(200) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'CANDIDATE',
    "evaluation" JSONB,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMPTZ(6),

    CONSTRAINT "li_score_models_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "li_inbound" (
    "id" UUID NOT NULL,
    "prospectId" UUID,
    "source" VARCHAR(20) NOT NULL,
    "externalId" VARCHAR(200) NOT NULL,
    "campaign" VARCHAR(160),
    "fields" JSONB NOT NULL,
    "consentText" VARCHAR(1000) NOT NULL,
    "consentVersion" VARCHAR(40) NOT NULL,
    "consentAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "li_inbound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "li_suppressions" (
    "keyHash" VARCHAR(64) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "li_suppressions_pkey" PRIMARY KEY ("keyHash")
);

-- CreateTable
CREATE TABLE "li_events" (
    "id" UUID NOT NULL,
    "prospectId" UUID,
    "type" VARCHAR(30) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "data" JSONB,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "li_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "li_areas_name_key" ON "li_areas"("name");

-- CreateIndex
CREATE INDEX "li_areas_enabled_nextRunAt_idx" ON "li_areas"("enabled", "nextRunAt");

-- CreateIndex
CREATE UNIQUE INDEX "li_prospects_crmLeadId_key" ON "li_prospects"("crmLeadId");

-- CreateIndex
CREATE INDEX "li_prospects_status_score_fit_idx" ON "li_prospects"("status", "score", "fit");

-- CreateIndex
CREATE INDEX "li_prospects_status_fit_idx" ON "li_prospects"("status", "fit");

-- CreateIndex
CREATE INDEX "li_prospects_areaId_status_idx" ON "li_prospects"("areaId", "status");

-- CreateIndex
CREATE INDEX "li_prospects_phone_idx" ON "li_prospects"("phone");

-- CreateIndex
CREATE INDEX "li_prospects_domain_idx" ON "li_prospects"("domain");

-- CreateIndex
CREATE INDEX "li_prospects_lat_lng_idx" ON "li_prospects"("lat", "lng");

-- CreateIndex
CREATE INDEX "li_prospects_city_status_idx" ON "li_prospects"("city", "status");

-- CreateIndex
CREATE INDEX "li_prospects_firstSeenAt_idx" ON "li_prospects"("firstSeenAt");

-- CreateIndex
CREATE INDEX "li_prospects_matchedSalonId_idx" ON "li_prospects"("matchedSalonId");

-- CreateIndex
CREATE INDEX "li_prospects_mergedIntoId_idx" ON "li_prospects"("mergedIntoId");

-- CreateIndex
CREATE INDEX "li_evidence_prospectId_idx" ON "li_evidence"("prospectId");

-- CreateIndex
CREATE INDEX "li_evidence_expiresAt_idx" ON "li_evidence"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "li_evidence_source_externalId_key" ON "li_evidence"("source", "externalId");

-- CreateIndex
CREATE INDEX "li_signals_prospectId_idx" ON "li_signals"("prospectId");

-- CreateIndex
CREATE INDEX "li_signals_status_collectedAt_idx" ON "li_signals"("status", "collectedAt");

-- CreateIndex
CREATE INDEX "li_signals_expiresAt_idx" ON "li_signals"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "li_signals_source_externalId_key" ON "li_signals"("source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "li_keywords_phraseKey_key" ON "li_keywords"("phraseKey");

-- CreateIndex
CREATE INDEX "li_keywords_status_category_idx" ON "li_keywords"("status", "category");

-- CreateIndex
CREATE INDEX "li_duplicates_status_createdAt_idx" ON "li_duplicates"("status", "createdAt");

-- CreateIndex
CREATE INDEX "li_duplicates_bId_idx" ON "li_duplicates"("bId");

-- CreateIndex
CREATE UNIQUE INDEX "li_duplicates_aId_bId_key" ON "li_duplicates"("aId", "bId");

-- CreateIndex
CREATE UNIQUE INDEX "li_runs_slotKey_key" ON "li_runs"("slotKey");

-- CreateIndex
CREATE INDEX "li_runs_status_startedAt_idx" ON "li_runs"("status", "startedAt");

-- CreateIndex
CREATE INDEX "li_runs_startedAt_idx" ON "li_runs"("startedAt");

-- CreateIndex
CREATE INDEX "li_run_tasks_status_nextAttemptAt_idx" ON "li_run_tasks"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "li_run_tasks_runId_position_idx" ON "li_run_tasks"("runId", "position");

-- CreateIndex
CREATE INDEX "li_run_tasks_areaId_idx" ON "li_run_tasks"("areaId");

-- CreateIndex
CREATE INDEX "li_usage_source_createdAt_idx" ON "li_usage"("source", "createdAt");

-- CreateIndex
CREATE INDEX "li_usage_createdAt_idx" ON "li_usage"("createdAt");

-- CreateIndex
CREATE INDEX "li_feedback_prospectId_createdAt_idx" ON "li_feedback"("prospectId", "createdAt");

-- CreateIndex
CREATE INDEX "li_feedback_createdAt_idx" ON "li_feedback"("createdAt");

-- CreateIndex
CREATE INDEX "li_inbound_createdAt_idx" ON "li_inbound"("createdAt");

-- CreateIndex
CREATE INDEX "li_inbound_prospectId_idx" ON "li_inbound"("prospectId");

-- CreateIndex
CREATE UNIQUE INDEX "li_inbound_source_externalId_key" ON "li_inbound"("source", "externalId");

-- CreateIndex
CREATE INDEX "li_events_prospectId_createdAt_idx" ON "li_events"("prospectId", "createdAt");

-- CreateIndex
CREATE INDEX "li_events_type_createdAt_idx" ON "li_events"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "li_prospects" ADD CONSTRAINT "li_prospects_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "li_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_prospects" ADD CONSTRAINT "li_prospects_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "li_prospects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_evidence" ADD CONSTRAINT "li_evidence_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "li_prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_signals" ADD CONSTRAINT "li_signals_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "li_prospects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_duplicates" ADD CONSTRAINT "li_duplicates_aId_fkey" FOREIGN KEY ("aId") REFERENCES "li_prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_duplicates" ADD CONSTRAINT "li_duplicates_bId_fkey" FOREIGN KEY ("bId") REFERENCES "li_prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_run_tasks" ADD CONSTRAINT "li_run_tasks_runId_fkey" FOREIGN KEY ("runId") REFERENCES "li_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_run_tasks" ADD CONSTRAINT "li_run_tasks_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "li_areas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_feedback" ADD CONSTRAINT "li_feedback_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "li_prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "li_inbound" ADD CONSTRAINT "li_inbound_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "li_prospects"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Flat CHECK constraints (no functions), so a dump/restore keeps the same definition.
ALTER TABLE "li_config" ADD CONSTRAINT "li_config_singleton_check" CHECK ("id" = 1);
ALTER TABLE "li_areas" ADD CONSTRAINT "li_areas_values_check" CHECK ("frequency"::text = ANY (ARRAY['HOURLY'::text, 'DAILY'::text, 'WEEKLY'::text, 'MANUAL'::text]) AND "hourIst" >= 0 AND "hourIst" <= 23 AND "radiusKm" > 0 AND "radiusKm" <= 50 AND "lat" >= -90 AND "lat" <= 90 AND "lng" >= -180 AND "lng" <= 180);
ALTER TABLE "li_prospects" ADD CONSTRAINT "li_prospects_status_check" CHECK ("status"::text = ANY (ARRAY['NEW'::text, 'REVIEWED'::text, 'IN_CRM'::text, 'ONBOARDED'::text, 'REJECTED'::text, 'EXISTING_SALON'::text, 'MERGED'::text]));
ALTER TABLE "li_prospects" ADD CONSTRAINT "li_prospects_merged_check" CHECK ("mergedIntoId" IS NULL OR "status" = 'MERGED');
ALTER TABLE "li_prospects" ADD CONSTRAINT "li_prospects_owner_check" CHECK ("ownerStatus"::text = ANY (ARRAY['VERIFIED_OWNER'::text, 'SELF_DECLARED_OWNER'::text, 'PROBABLE_OWNER'::text, 'MANAGER'::text, 'GENERAL_CONTACT'::text, 'UNKNOWN'::text]) AND ("ownerStatus" <> 'VERIFIED_OWNER' OR "ownerProof" IS NOT NULL));
ALTER TABLE "li_prospects" ADD CONSTRAINT "li_prospects_numbers_check" CHECK ("score" >= 0 AND "score" <= 100 AND "possibleMax" >= 0 AND "possibleMax" <= 100 AND "fit" >= 0 AND "fit" <= 100 AND "dataConfidence" >= 0 AND "dataConfidence" <= 100);
ALTER TABLE "li_prospects" ADD CONSTRAINT "li_prospects_intent_check" CHECK ("intentLevel"::text = ANY (ARRAY['CONFIRMED'::text, 'EXPLICIT'::text, 'INFERRED'::text, 'GENERAL'::text]) AND "operatingStatus"::text = ANY (ARRAY['OPEN'::text, 'CLOSED'::text, 'TEMP_CLOSED'::text, 'UNKNOWN'::text]));
ALTER TABLE "li_signals" ADD CONSTRAINT "li_signals_values_check" CHECK ("level"::text = ANY (ARRAY['CONFIRMED'::text, 'EXPLICIT'::text, 'INFERRED'::text, 'GENERAL'::text]) AND "status"::text = ANY (ARRAY['OPEN'::text, 'DISMISSED'::text]) AND "strength" >= 0 AND "strength" <= 1);
-- Interest in FastQue is confirmed only by someone who contacted FastQue.
ALTER TABLE "li_signals" ADD CONSTRAINT "li_signals_confirmed_check" CHECK ("level" <> 'CONFIRMED' OR "source"::text = ANY (ARRAY['ENQUIRY'::text, 'META_LEAD_ADS'::text, 'GOOGLE_LEAD_FORM'::text]));
ALTER TABLE "li_keywords" ADD CONSTRAINT "li_keywords_values_check" CHECK ("status"::text = ANY (ARRAY['ACTIVE'::text, 'DISABLED'::text, 'SUGGESTED'::text, 'REJECTED'::text]) AND "origin"::text = ANY (ARRAY['SEED'::text, 'ADMIN'::text, 'LEARNED'::text]));
ALTER TABLE "li_duplicates" ADD CONSTRAINT "li_duplicates_values_check" CHECK ("aId" < "bId" AND "status"::text = ANY (ARRAY['OPEN'::text, 'MERGED'::text, 'KEPT'::text]));
ALTER TABLE "li_runs" ADD CONSTRAINT "li_runs_values_check" CHECK ("trigger"::text = ANY (ARRAY['SCHEDULE'::text, 'MANUAL'::text]) AND "status"::text = ANY (ARRAY['RUNNING'::text, 'COMPLETED'::text, 'PARTIAL'::text, 'FAILED'::text, 'CANCELLED'::text]));
ALTER TABLE "li_run_tasks" ADD CONSTRAINT "li_run_tasks_values_check" CHECK ("status"::text = ANY (ARRAY['PENDING'::text, 'RUNNING'::text, 'RETRY'::text, 'DONE'::text, 'SKIPPED'::text, 'FAILED'::text, 'CANCELLED'::text]) AND "attempts" >= 0);
ALTER TABLE "li_usage" ADD CONSTRAINT "li_usage_numbers_check" CHECK ("requests" >= 0 AND "bytes" >= 0 AND "costMicroUsd" >= 0);
ALTER TABLE "li_score_models" ADD CONSTRAINT "li_score_models_status_check" CHECK ("status"::text = ANY (ARRAY['CANDIDATE'::text, 'ACTIVE'::text, 'RETIRED'::text]));
-- Exactly one scoring model is in use.
CREATE UNIQUE INDEX "li_score_models_one_active" ON "li_score_models"("status") WHERE "status" = 'ACTIVE';

-- History is append-only. It holds no names, numbers or addresses, so erasing a person needs no change here.
CREATE FUNCTION "li_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER "li_events_append_only" BEFORE UPDATE OR DELETE ON "li_events" FOR EACH ROW EXECUTE FUNCTION "li_append_only"();

INSERT INTO "li_score_models" ("version", "weights", "note", "status", "activatedAt") VALUES
  (1, '{"buying":30,"feature":20,"need":15,"owner":15,"contact":10,"geo":5,"recency":5}', 'Starting weights', 'ACTIVE', now());

-- Starting areas. Only the three pilot cities are on; nothing runs until the server flags are on too.
INSERT INTO "li_areas" ("id", "name", "city", "state", "district", "lat", "lng", "radiusKm", "enabled", "priority", "frequency", "hourIst", "updatedAt") VALUES
  (gen_random_uuid(), 'Greater Noida', 'Greater Noida', 'Uttar Pradesh', 'Gautam Buddha Nagar', 28.4744, 77.5040, 9, true, 1, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Noida', 'Noida', 'Uttar Pradesh', 'Gautam Buddha Nagar', 28.5505, 77.3710, 10, true, 2, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Ghaziabad', 'Ghaziabad', 'Uttar Pradesh', 'Ghaziabad', 28.6692, 77.4538, 10, true, 3, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Noida Extension', 'Greater Noida', 'Uttar Pradesh', 'Gautam Buddha Nagar', 28.6050, 77.4370, 5, false, 4, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Indirapuram', 'Ghaziabad', 'Uttar Pradesh', 'Ghaziabad', 28.6410, 77.3710, 4, false, 5, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Crossings Republik', 'Ghaziabad', 'Uttar Pradesh', 'Ghaziabad', 28.6310, 77.4340, 3, false, 6, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Delhi', 'Delhi', 'Delhi', NULL, 28.6139, 77.2090, 20, false, 7, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Gurugram', 'Gurugram', 'Haryana', 'Gurugram', 28.4595, 77.0266, 13, false, 8, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Faridabad', 'Faridabad', 'Haryana', 'Faridabad', 28.4089, 77.3178, 11, false, 9, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Indore', 'Indore', 'Madhya Pradesh', 'Indore', 22.7196, 75.8577, 13, false, 10, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Bhopal', 'Bhopal', 'Madhya Pradesh', 'Bhopal', 23.2599, 77.4126, 13, false, 11, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Patna', 'Patna', 'Bihar', 'Patna', 25.5941, 85.1376, 12, false, 12, 'DAILY', 6, now()),
  (gen_random_uuid(), 'Bhubaneswar', 'Bhubaneswar', 'Odisha', 'Khordha', 20.2961, 85.8245, 12, false, 13, 'DAILY', 6, now());
