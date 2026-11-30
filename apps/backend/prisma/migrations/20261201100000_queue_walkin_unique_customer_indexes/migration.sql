-- Security review H4: one active walk-in token per customer, enforced by the database so a double
-- tap or two tabs can never create two tokens (the service-level check alone races). Booking
-- check-ins (bookingId set) and guest entries (no customerId) are unaffected.
CREATE UNIQUE INDEX "queue_entries_one_active_walkin_per_customer" ON "queue_entries"("customerId")
  WHERE "customerId" IS NOT NULL AND "bookingId" IS NULL AND "status" IN ('WAITING', 'CALLED', 'IN_SERVICE');

-- Security review M6: customer-scoped lookups (my bookings, overlap check, active token check).
CREATE INDEX "bookings_customerId_slotStart_idx" ON "bookings"("customerId", "slotStart");
CREATE INDEX "queue_entries_customerId_status_idx" ON "queue_entries"("customerId", "status");
