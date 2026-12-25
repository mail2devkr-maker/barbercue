-- When a shop last asked one of its customers to come back or to join. New table only; nothing existing is read or changed.
CREATE TABLE "salon_customer_invites" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "person" VARCHAR(64) NOT NULL,
    "channel" VARCHAR(16) NOT NULL,
    "invitedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salon_customer_invites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "salon_customer_invites_salonId_kind_person_key" ON "salon_customer_invites"("salonId", "kind", "person");

ALTER TABLE "salon_customer_invites" ADD CONSTRAINT "salon_customer_invites_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
