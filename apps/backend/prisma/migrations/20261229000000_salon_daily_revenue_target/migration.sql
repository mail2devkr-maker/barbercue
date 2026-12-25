-- Owner dashboard: the shop's own daily revenue target. Nullable, no default, no row changes.
ALTER TABLE "salons" ADD COLUMN IF NOT EXISTS "dailyRevenueTarget" DECIMAL(12,2);
