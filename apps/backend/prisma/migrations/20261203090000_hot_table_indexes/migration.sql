-- Hot-table indexes (index & idempotency report, 3 Dec 2026).
-- In 22 minutes of production traffic these foreign-key lookups were full table scans
-- (queue_entries 68,615; notifications 29,941; photos 27,341; salon_staff 26,768;
-- bookings 21,014; chairs 18,666; service_sessions 17,311). Tables are small (<5k rows),
-- so a plain CREATE INDEX inside the migration transaction takes milliseconds.

-- CreateIndex
CREATE INDEX "queue_entries_salonId_status_idx" ON "queue_entries"("salonId", "status");

-- CreateIndex
CREATE INDEX "chairs_salonId_idx" ON "chairs"("salonId");

-- CreateIndex
CREATE INDEX "photos_salonId_idx" ON "photos"("salonId");

-- CreateIndex
CREATE INDEX "salon_staff_salonId_status_idx" ON "salon_staff"("salonId", "status");

-- CreateIndex
CREATE INDEX "salon_staff_userId_idx" ON "salon_staff"("userId");

-- CreateIndex
CREATE INDEX "notifications_userId_readAt_idx" ON "notifications"("userId", "readAt");

-- CreateIndex
CREATE INDEX "service_sessions_queueEntryId_idx" ON "service_sessions"("queueEntryId");

-- CreateIndex
CREATE INDEX "bookings_serviceId_idx" ON "bookings"("serviceId");
