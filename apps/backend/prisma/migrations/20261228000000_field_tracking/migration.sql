-- CreateTable
CREATE TABLE "field_tracking_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "settings" JSONB NOT NULL,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "field_tracking_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_tracking_enrollments" (
    "employeeProfileId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "hours" JSONB,
    "noticeVersion" VARCHAR(20),
    "noticeAcceptedAt" TIMESTAMP(3),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "field_tracking_enrollments_pkey" PRIMARY KEY ("employeeProfileId")
);

-- CreateTable
CREATE TABLE "field_tracking_sessions" (
    "id" TEXT NOT NULL,
    "employeeProfileId" TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "deviceId" VARCHAR(80) NOT NULL,
    "platform" VARCHAR(10) NOT NULL,
    "appVersion" VARCHAR(40),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scheduledEndAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endReason" VARCHAR(20),
    "permission" VARCHAR(20) NOT NULL,
    "gpsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "interruptedAt" TIMESTAMP(3),
    "lastPointAt" TIMESTAMP(3),
    "lastLat" DOUBLE PRECISION,
    "lastLng" DOUBLE PRECISION,
    "lastAccuracy" DOUBLE PRECISION,
    "lastSpeedKmh" DOUBLE PRECISION,
    "lastMotion" VARCHAR(12),
    "lastMocked" BOOLEAN NOT NULL DEFAULT false,
    "city" VARCHAR(120),
    "distanceMeters" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "anchorLat" DOUBLE PRECISION,
    "anchorLng" DOUBLE PRECISION,
    "anchorAt" TIMESTAMP(3),
    "anchorAccuracy" DOUBLE PRECISION,
    "pointCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "field_tracking_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_location_points" (
    "sessionId" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "speedKmh" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "motion" VARCHAR(12) NOT NULL,
    "status" VARCHAR(12) NOT NULL,

    CONSTRAINT "field_location_points_pkey" PRIMARY KEY ("sessionId","recordedAt")
);

-- CreateTable
CREATE TABLE "field_tracking_events" (
    "id" TEXT NOT NULL,
    "employeeProfileId" TEXT NOT NULL,
    "sessionId" TEXT,
    "type" VARCHAR(30) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "detail" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_tracking_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_visit_captures" (
    "visitId" TEXT NOT NULL,
    "employeeProfileId" TEXT NOT NULL,
    "captureId" TEXT NOT NULL,
    "salonId" TEXT,
    "city" VARCHAR(120),
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION NOT NULL,
    "mocked" BOOLEAN NOT NULL DEFAULT false,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "distanceMeters" DOUBLE PRECISION,
    "geofenceMeters" INTEGER NOT NULL,
    "withinGeofence" BOOLEAN NOT NULL DEFAULT false,
    "photoKey" TEXT,
    "photoSha256" VARCHAR(64) NOT NULL,
    "photoHash" VARCHAR(16) NOT NULL,
    "arrivedAt" TIMESTAMP(3),
    "departedAt" TIMESTAMP(3),
    "ocrStatus" VARCHAR(12) NOT NULL DEFAULT 'OFF',
    "ocrText" VARCHAR(1000),
    "ocrMatch" DOUBLE PRECISION,

    CONSTRAINT "field_visit_captures_pkey" PRIMARY KEY ("visitId")
);

-- CreateTable
CREATE TABLE "field_tracking_flags" (
    "id" TEXT NOT NULL,
    "employeeProfileId" TEXT NOT NULL,
    "sessionId" TEXT,
    "visitId" TEXT,
    "type" VARCHAR(30) NOT NULL,
    "severity" VARCHAR(8) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "detail" VARCHAR(500) NOT NULL,
    "dedupeKey" VARCHAR(160) NOT NULL,
    "reviewNote" VARCHAR(1000),
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_tracking_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "field_tracking_sessions_tokenHash_key" ON "field_tracking_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "field_tracking_sessions_employeeProfileId_startedAt_idx" ON "field_tracking_sessions"("employeeProfileId", "startedAt");

-- CreateIndex
CREATE INDEX "field_tracking_sessions_startedAt_idx" ON "field_tracking_sessions"("startedAt");

-- CreateIndex
CREATE INDEX "field_tracking_sessions_endedAt_lastSeenAt_idx" ON "field_tracking_sessions"("endedAt", "lastSeenAt");

-- CreateIndex
CREATE INDEX "field_location_points_recordedAt_idx" ON "field_location_points"("recordedAt");

-- CreateIndex
CREATE INDEX "field_tracking_events_occurredAt_idx" ON "field_tracking_events"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "field_tracking_events_employeeProfileId_type_occurredAt_key" ON "field_tracking_events"("employeeProfileId", "type", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "field_visit_captures_captureId_key" ON "field_visit_captures"("captureId");

-- CreateIndex
CREATE INDEX "field_visit_captures_employeeProfileId_capturedAt_idx" ON "field_visit_captures"("employeeProfileId", "capturedAt");

-- CreateIndex
CREATE INDEX "field_visit_captures_capturedAt_idx" ON "field_visit_captures"("capturedAt");

-- CreateIndex
CREATE INDEX "field_visit_captures_salonId_capturedAt_idx" ON "field_visit_captures"("salonId", "capturedAt");

-- CreateIndex
CREATE INDEX "field_visit_captures_photoSha256_idx" ON "field_visit_captures"("photoSha256");

-- CreateIndex
CREATE UNIQUE INDEX "field_tracking_flags_dedupeKey_key" ON "field_tracking_flags"("dedupeKey");

-- CreateIndex
CREATE INDEX "field_tracking_flags_status_occurredAt_idx" ON "field_tracking_flags"("status", "occurredAt");

-- CreateIndex
CREATE INDEX "field_tracking_flags_employeeProfileId_occurredAt_idx" ON "field_tracking_flags"("employeeProfileId", "occurredAt");

-- CreateIndex
CREATE INDEX "field_tracking_flags_visitId_idx" ON "field_tracking_flags"("visitId");

-- AddForeignKey
ALTER TABLE "field_tracking_enrollments" ADD CONSTRAINT "field_tracking_enrollments_employeeProfileId_fkey" FOREIGN KEY ("employeeProfileId") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_tracking_sessions" ADD CONSTRAINT "field_tracking_sessions_employeeProfileId_fkey" FOREIGN KEY ("employeeProfileId") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_location_points" ADD CONSTRAINT "field_location_points_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "field_tracking_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_tracking_events" ADD CONSTRAINT "field_tracking_events_employeeProfileId_fkey" FOREIGN KEY ("employeeProfileId") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_captures" ADD CONSTRAINT "field_visit_captures_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "employee_crm_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_captures" ADD CONSTRAINT "field_visit_captures_employeeProfileId_fkey" FOREIGN KEY ("employeeProfileId") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_captures" ADD CONSTRAINT "field_visit_captures_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_tracking_flags" ADD CONSTRAINT "field_tracking_flags_employeeProfileId_fkey" FOREIGN KEY ("employeeProfileId") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

