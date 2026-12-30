-- Remembers every earlier price of a service. From 1 January 2027 a price cut must show the lowest price
-- of the last 30 days, and that is only possible if earlier prices were kept. Additive.
-- CreateTable
CREATE TABLE "service_price_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "serviceId" TEXT NOT NULL,
    "oldPrice" DECIMAL(10,2) NOT NULL,
    "changedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_price_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_price_changes_serviceId_changedAt_idx" ON "service_price_changes"("serviceId", "changedAt");

-- AddForeignKey
ALTER TABLE "service_price_changes" ADD CONSTRAINT "service_price_changes_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prices are changed in several places (service page, rate card, onboarding, imports): the database notes it for all of them.
CREATE FUNCTION "note_service_price_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "service_price_changes" ("serviceId", "oldPrice") VALUES (OLD."id", OLD."price");
  RETURN NULL;
END;
$$;

CREATE TRIGGER "services_price_change" AFTER UPDATE OF "price" ON "services"
FOR EACH ROW WHEN (OLD."price" IS DISTINCT FROM NEW."price") EXECUTE FUNCTION "note_service_price_change"();
