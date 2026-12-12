-- Issue DropBox #11: a shop's own list of customers it had before FastQue (existing vs new customers).
CREATE TABLE "salon_known_customers" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "name" VARCHAR(60),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salon_known_customers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "salon_known_customers_salonId_phone_key" ON "salon_known_customers"("salonId", "phone");

ALTER TABLE "salon_known_customers" ADD CONSTRAINT "salon_known_customers_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
