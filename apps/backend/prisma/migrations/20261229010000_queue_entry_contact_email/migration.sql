-- Walk-in form: the optional email a shop types in. Nullable, no default, no row changes.
ALTER TABLE "queue_entries" ADD COLUMN IF NOT EXISTS "contactEmail" VARCHAR(160);
