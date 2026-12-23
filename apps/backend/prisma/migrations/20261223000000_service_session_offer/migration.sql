-- Which shop offer discounted a Live Queue visit, so walk-ins count towards the offer's limits.
-- Additive and nullable: older server versions ignore it.
ALTER TABLE "service_sessions" ADD COLUMN "offerId" TEXT;
CREATE INDEX "service_sessions_offerId_idx" ON "service_sessions"("offerId");
ALTER TABLE "service_sessions" ADD CONSTRAINT "service_sessions_offerId_fkey"
  FOREIGN KEY ("offerId") REFERENCES "offers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
