-- FastQue Digital Tips (docs/tips/). Additive: new tables, plus one new value in two existing types.
-- No existing row or column changes. Off until TIPS_ENABLED and the platform, salon and staff
-- switches are turned on.

-- CreateEnum
CREATE TYPE "TipPaymentStatus" AS ENUM ('CREATED', 'INITIATED', 'PENDING', 'CONFIRMED', 'FAILED', 'CANCELLED', 'EXPIRED', 'UNVERIFIED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REVERSED');

-- CreateEnum
CREATE TYPE "TipSettlementStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING', 'PROCESSING', 'SETTLED', 'FAILED', 'REVERSED');

-- CreateEnum
CREATE TYPE "TipChannel" AS ENUM ('CHECKOUT', 'INVOICE_QR', 'DASHBOARD');

-- CreateEnum
CREATE TYPE "TipMethod" AS ENUM ('PROVIDER', 'DIRECT_UPI');

-- CreateEnum
CREATE TYPE "TipDestinationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'DISABLED', 'VERIFICATION_REQUIRED');

-- CreateEnum
CREATE TYPE "TipLedgerKind" AS ENUM ('TIP', 'REFUND', 'CHARGEBACK', 'CORRECTION');

-- AlterEnum
ALTER TYPE "PayPurpose" ADD VALUE IF NOT EXISTS 'STAFF_TIP';

-- AlterEnum
ALTER TYPE "PayPayeeType" ADD VALUE IF NOT EXISTS 'SALON_STAFF';

-- CreateTable
CREATE TABLE "tip_platform_config" (
    "id" VARCHAR(20) NOT NULL DEFAULT 'default',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "providerEnabled" BOOLEAN NOT NULL DEFAULT false,
    "directUpiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "combinedCheckoutEnabled" BOOLEAN NOT NULL DEFAULT false,
    "minPaise" INTEGER NOT NULL DEFAULT 1000,
    "maxPaise" INTEGER NOT NULL DEFAULT 500000,
    "suggestedPaise" INTEGER[] DEFAULT ARRAY[2000, 5000, 10000, 20000]::INTEGER[],
    "tipWindowDays" INTEGER NOT NULL DEFAULT 60,
    "lastReconciledAt" TIMESTAMPTZ(6),
    "lastReconcileProblems" INTEGER NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tip_platform_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_salon_settings" (
    "salonId" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "suggestedPaise" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "invoiceQrEnabled" BOOLEAN NOT NULL DEFAULT true,
    "remindersEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tip_salon_settings_pkey" PRIMARY KEY ("salonId")
);

-- CreateTable
CREATE TABLE "tip_staff_profiles" (
    "staffId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "showPhoto" BOOLEAN NOT NULL DEFAULT true,
    "consentAt" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tip_staff_profiles_pkey" PRIMARY KEY ("staffId")
);

-- CreateTable
CREATE TABLE "tip_destinations" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "TipDestinationStatus" NOT NULL DEFAULT 'PENDING',
    "holderName" VARCHAR(100) NOT NULL,
    "vpaEncrypted" VARCHAR(600) NOT NULL,
    "vpaMasked" VARCHAR(120) NOT NULL,
    "vpaHash" VARCHAR(64) NOT NULL,
    "providerAccountId" VARCHAR(60),
    "submittedById" TEXT NOT NULL,
    "submittedBy" VARCHAR(10) NOT NULL,
    "staffConfirmedAt" TIMESTAMPTZ(6),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewNote" VARCHAR(300),
    "activatedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tip_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_visits" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "bookingId" TEXT,
    "queueEntryId" TEXT,
    "customerId" TEXT,
    "completedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_visit_credits" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "serviceId" TEXT,
    "serviceName" VARCHAR(200) NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "staffId" TEXT,
    "staffName" VARCHAR(120),
    "source" VARCHAR(10),
    "setById" TEXT,
    "reason" VARCHAR(200),
    "supersededAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_visit_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_links" (
    "id" TEXT NOT NULL,
    "token" VARCHAR(40) NOT NULL,
    "visitId" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "revokedAt" TIMESTAMPTZ(6),
    "revokedById" TEXT,
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_orders" (
    "id" TEXT NOT NULL,
    "reference" VARCHAR(20) NOT NULL,
    "visitId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "customerId" TEXT,
    "channel" "TipChannel" NOT NULL,
    "method" "TipMethod" NOT NULL,
    "status" "TipPaymentStatus" NOT NULL DEFAULT 'CREATED',
    "splitMode" VARCHAR(20) NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "billPaise" INTEGER NOT NULL DEFAULT 0,
    "billInvoiceId" TEXT,
    "billAppliedPaise" INTEGER,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "feePolicy" VARCHAR(30) NOT NULL DEFAULT 'PLATFORM_ABSORBS',
    "providerFeePaise" INTEGER,
    "message" VARCHAR(200),
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "displayName" VARCHAR(60),
    "payIntentId" TEXT,
    "providerPaymentId" VARCHAR(80),
    "failureReason" VARCHAR(200),
    "reportedAt" TIMESTAMPTZ(6),
    "reportedUtr" VARCHAR(30),
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "confirmedAt" TIMESTAMPTZ(6),
    "followedUpAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tip_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_allocations" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "staffName" VARCHAR(120) NOT NULL,
    "services" TEXT[],
    "amountPaise" INTEGER NOT NULL,
    "refundedPaise" INTEGER NOT NULL DEFAULT 0,
    "adjustedPaise" INTEGER NOT NULL DEFAULT 0,
    "paymentStatus" "TipPaymentStatus" NOT NULL DEFAULT 'CREATED',
    "settlementStatus" "TipSettlementStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
    "staffAcknowledged" BOOLEAN,
    "staffAcknowledgedAt" TIMESTAMPTZ(6),
    "confirmedAt" TIMESTAMPTZ(6),
    "settledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tip_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_settlements" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "reversedPaise" INTEGER NOT NULL DEFAULT 0,
    "status" "TipSettlementStatus" NOT NULL DEFAULT 'PENDING',
    "providerTransferId" VARCHAR(80),
    "utr" VARCHAR(60),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(6),
    "nextAttemptAt" TIMESTAMPTZ(6),
    "lastError" VARCHAR(300),
    "processedAt" TIMESTAMPTZ(6),
    "settledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tip_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_refunds" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "allocationId" TEXT,
    "payRefundId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "reversalPaise" INTEGER NOT NULL DEFAULT 0,
    "processedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_ledger_entries" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "allocationId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "kind" "TipLedgerKind" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_adjustments" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "kind" "TipLedgerKind" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "decisionNote" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_disputes" (
    "id" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "raisedById" TEXT NOT NULL,
    "raisedBy" VARCHAR(10) NOT NULL,
    "reason" VARCHAR(20) NOT NULL,
    "details" VARCHAR(500),
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "decidedById" TEXT,
    "decisionNote" VARCHAR(500),
    "decidedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_alerts" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(140) NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "salonId" TEXT,
    "staffId" TEXT,
    "orderId" TEXT,
    "allocationId" TEXT,
    "detail" VARCHAR(300) NOT NULL,
    "resolvedAt" TIMESTAMPTZ(6),
    "resolvedById" TEXT,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_cash_records" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "receivedOn" DATE NOT NULL,
    "bookingId" TEXT,
    "note" VARCHAR(200),
    "removedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_cash_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tip_audit_events" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" VARCHAR(60) NOT NULL,
    "salonId" TEXT,
    "staffId" TEXT,
    "entityId" VARCHAR(80),
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tip_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tip_destinations_status_createdAt_idx" ON "tip_destinations"("status", "createdAt");

-- CreateIndex
CREATE INDEX "tip_destinations_vpaHash_idx" ON "tip_destinations"("vpaHash");

-- CreateIndex
CREATE UNIQUE INDEX "tip_destinations_staffId_version_key" ON "tip_destinations"("staffId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "tip_visits_bookingId_key" ON "tip_visits"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "tip_visits_queueEntryId_key" ON "tip_visits"("queueEntryId");

-- CreateIndex
CREATE INDEX "tip_visits_salonId_completedAt_idx" ON "tip_visits"("salonId", "completedAt");

-- CreateIndex
CREATE INDEX "tip_visits_customerId_idx" ON "tip_visits"("customerId");

-- CreateIndex
CREATE INDEX "tip_visit_credits_visitId_idx" ON "tip_visit_credits"("visitId");

-- CreateIndex
CREATE INDEX "tip_visit_credits_staffId_idx" ON "tip_visit_credits"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "tip_links_token_key" ON "tip_links"("token");

-- CreateIndex
CREATE INDEX "tip_links_visitId_idx" ON "tip_links"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "tip_orders_reference_key" ON "tip_orders"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "tip_orders_payIntentId_key" ON "tip_orders"("payIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "tip_orders_idempotencyKey_key" ON "tip_orders"("idempotencyKey");

-- CreateIndex
CREATE INDEX "tip_orders_visitId_idx" ON "tip_orders"("visitId");

-- CreateIndex
CREATE INDEX "tip_orders_salonId_createdAt_idx" ON "tip_orders"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "tip_orders_customerId_createdAt_idx" ON "tip_orders"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "tip_orders_status_createdAt_idx" ON "tip_orders"("status", "createdAt");

-- CreateIndex
CREATE INDEX "tip_allocations_staffId_createdAt_idx" ON "tip_allocations"("staffId", "createdAt");

-- CreateIndex
CREATE INDEX "tip_allocations_staffId_confirmedAt_idx" ON "tip_allocations"("staffId", "confirmedAt");

-- CreateIndex
CREATE INDEX "tip_allocations_salonId_confirmedAt_idx" ON "tip_allocations"("salonId", "confirmedAt");

-- CreateIndex
CREATE INDEX "tip_allocations_settlementStatus_idx" ON "tip_allocations"("settlementStatus");

-- CreateIndex
CREATE UNIQUE INDEX "tip_allocations_orderId_staffId_key" ON "tip_allocations"("orderId", "staffId");

-- CreateIndex
CREATE UNIQUE INDEX "tip_settlements_allocationId_key" ON "tip_settlements"("allocationId");

-- CreateIndex
CREATE UNIQUE INDEX "tip_settlements_providerTransferId_key" ON "tip_settlements"("providerTransferId");

-- CreateIndex
CREATE INDEX "tip_settlements_status_nextAttemptAt_idx" ON "tip_settlements"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "tip_refunds_payRefundId_key" ON "tip_refunds"("payRefundId");

-- CreateIndex
CREATE INDEX "tip_refunds_orderId_idx" ON "tip_refunds"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "tip_ledger_entries_key_key" ON "tip_ledger_entries"("key");

-- CreateIndex
CREATE INDEX "tip_ledger_entries_staffId_createdAt_idx" ON "tip_ledger_entries"("staffId", "createdAt");

-- CreateIndex
CREATE INDEX "tip_ledger_entries_salonId_createdAt_idx" ON "tip_ledger_entries"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "tip_ledger_entries_createdAt_idx" ON "tip_ledger_entries"("createdAt");

-- CreateIndex
CREATE INDEX "tip_adjustments_status_createdAt_idx" ON "tip_adjustments"("status", "createdAt");

-- CreateIndex
CREATE INDEX "tip_disputes_status_createdAt_idx" ON "tip_disputes"("status", "createdAt");

-- CreateIndex
CREATE INDEX "tip_disputes_raisedById_idx" ON "tip_disputes"("raisedById");

-- CreateIndex
CREATE UNIQUE INDEX "tip_alerts_key_key" ON "tip_alerts"("key");

-- CreateIndex
CREATE INDEX "tip_alerts_resolvedAt_createdAt_idx" ON "tip_alerts"("resolvedAt", "createdAt");

-- CreateIndex
CREATE INDEX "tip_alerts_salonId_idx" ON "tip_alerts"("salonId");

-- CreateIndex
CREATE INDEX "tip_cash_records_staffId_receivedOn_idx" ON "tip_cash_records"("staffId", "receivedOn");

-- CreateIndex
CREATE INDEX "tip_audit_events_staffId_createdAt_idx" ON "tip_audit_events"("staffId", "createdAt");

-- CreateIndex
CREATE INDEX "tip_audit_events_salonId_createdAt_idx" ON "tip_audit_events"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "tip_audit_events_createdAt_idx" ON "tip_audit_events"("createdAt");

-- AddForeignKey
ALTER TABLE "tip_salon_settings" ADD CONSTRAINT "tip_salon_settings_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_staff_profiles" ADD CONSTRAINT "tip_staff_profiles_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "salon_staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_destinations" ADD CONSTRAINT "tip_destinations_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "salon_staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_visits" ADD CONSTRAINT "tip_visits_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_visit_credits" ADD CONSTRAINT "tip_visit_credits_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "tip_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_visit_credits" ADD CONSTRAINT "tip_visit_credits_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "salon_staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_links" ADD CONSTRAINT "tip_links_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "tip_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_orders" ADD CONSTRAINT "tip_orders_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "tip_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_allocations" ADD CONSTRAINT "tip_allocations_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "tip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_allocations" ADD CONSTRAINT "tip_allocations_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "salon_staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_allocations" ADD CONSTRAINT "tip_allocations_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "tip_destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_settlements" ADD CONSTRAINT "tip_settlements_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "tip_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_settlements" ADD CONSTRAINT "tip_settlements_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "tip_destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_refunds" ADD CONSTRAINT "tip_refunds_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "tip_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_ledger_entries" ADD CONSTRAINT "tip_ledger_entries_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "tip_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_adjustments" ADD CONSTRAINT "tip_adjustments_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "tip_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_disputes" ADD CONSTRAINT "tip_disputes_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "tip_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tip_cash_records" ADD CONSTRAINT "tip_cash_records_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "salon_staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- Rules Prisma cannot express ----------

-- One verified account per person.
CREATE UNIQUE INDEX "tip_destinations_one_verified" ON "tip_destinations"("staffId") WHERE "status" = 'VERIFIED';
-- One current performer per service line.
CREATE UNIQUE INDEX "tip_visit_credits_one_current" ON "tip_visit_credits"("visitId", "lineNo") WHERE "supersededAt" IS NULL;
-- The checks that run every few minutes only look at open work.
CREATE INDEX "tip_orders_not_followed_up" ON "tip_orders"("confirmedAt") WHERE "confirmedAt" IS NOT NULL AND "followedUpAt" IS NULL;
CREATE INDEX "tip_refunds_to_reverse" ON "tip_refunds"("createdAt") WHERE "reversalPaise" > 0;

ALTER TABLE "tip_visits" ADD CONSTRAINT "tip_visits_source" CHECK ("bookingId" IS NOT NULL OR "queueEntryId" IS NOT NULL);
ALTER TABLE "tip_platform_config" ADD CONSTRAINT "tip_platform_config_one_row" CHECK ("id"::text = 'default'::text);
ALTER TABLE "tip_platform_config" ADD CONSTRAINT "tip_platform_config_limits" CHECK ("minPaise" >= 100 AND "minPaise" <= "maxPaise" AND "maxPaise" <= 1000000 AND "tipWindowDays" >= 1 AND "tipWindowDays" <= 365);
ALTER TABLE "tip_orders" ADD CONSTRAINT "tip_orders_amounts" CHECK ("totalPaise" > 0 AND "billPaise" >= 0 AND ("billAppliedPaise" IS NULL OR ("billAppliedPaise" >= 0 AND "billAppliedPaise" <= "billPaise")));
ALTER TABLE "tip_orders" ADD CONSTRAINT "tip_orders_direct_never_confirmed" CHECK ("method"::text <> 'DIRECT_UPI'::text OR "confirmedAt" IS NULL);
ALTER TABLE "tip_allocations" ADD CONSTRAINT "tip_allocations_amounts" CHECK ("amountPaise" > 0 AND "refundedPaise" >= 0 AND "refundedPaise" <= "amountPaise" AND "amountPaise" - "refundedPaise" + "adjustedPaise" >= 0 AND "amountPaise" - "refundedPaise" + "adjustedPaise" <= "amountPaise");
ALTER TABLE "tip_settlements" ADD CONSTRAINT "tip_settlements_amounts" CHECK ("amountPaise" > 0 AND "reversedPaise" >= 0 AND "reversedPaise" <= "amountPaise");
ALTER TABLE "tip_refunds" ADD CONSTRAINT "tip_refunds_shape" CHECK ("amountPaise" > 0 AND "reversalPaise" >= 0 AND "reversalPaise" <= "amountPaise" AND "kind"::text = ANY (ARRAY['TIP'::text,'BILL'::text,'BILL_UNUSED'::text]) AND (("kind"::text = 'TIP'::text) = ("allocationId" IS NOT NULL)));
ALTER TABLE "tip_ledger_entries" ADD CONSTRAINT "tip_ledger_entries_sign" CHECK ("amountPaise" <> 0 AND ("kind"::text <> 'TIP'::text OR "amountPaise" > 0) AND ("kind"::text <> 'REFUND'::text OR "amountPaise" < 0));
ALTER TABLE "tip_adjustments" ADD CONSTRAINT "tip_adjustments_shape" CHECK ("amountPaise" <> 0 AND "kind"::text = ANY (ARRAY['CHARGEBACK'::text,'CORRECTION'::text]) AND "status"::text = ANY (ARRAY['REQUESTED'::text,'APPROVED'::text,'REJECTED'::text]) AND ("decidedById" IS NULL OR "decidedById" <> "requestedById"));
ALTER TABLE "tip_disputes" ADD CONSTRAINT "tip_disputes_shape" CHECK ("raisedBy"::text = ANY (ARRAY['STAFF'::text,'CUSTOMER'::text]) AND "status"::text = ANY (ARRAY['OPEN'::text,'IN_REVIEW'::text,'RESOLVED'::text,'REJECTED'::text]));
ALTER TABLE "tip_cash_records" ADD CONSTRAINT "tip_cash_records_amount" CHECK ("amountPaise" > 0);

-- Earnings and the audit trail are append-only: corrections are new rows.
CREATE FUNCTION tip_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER tip_ledger_entries_append_only BEFORE UPDATE OR DELETE ON "tip_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION tip_append_only();
CREATE TRIGGER tip_audit_events_append_only BEFORE UPDATE OR DELETE ON "tip_audit_events"
  FOR EACH ROW EXECUTE FUNCTION tip_append_only();

-- Payment details are never rewritten or removed; a change is a new version. (The encrypted value
-- itself may be sealed again with a new key, and the provider account is set when it is verified.)
CREATE FUNCTION tip_destinations_frozen() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'tip_destinations rows are kept as history';
  END IF;
  IF (NEW."staffId", NEW."version", NEW."holderName", NEW."vpaMasked", NEW."vpaHash", NEW."submittedById", NEW."submittedBy", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."staffId", OLD."version", OLD."holderName", OLD."vpaMasked", OLD."vpaHash", OLD."submittedById", OLD."submittedBy", OLD."createdAt")
     OR (OLD."providerAccountId" IS NOT NULL AND NEW."providerAccountId" IS DISTINCT FROM OLD."providerAccountId") THEN
    RAISE EXCEPTION 'tip_destinations details cannot be changed; add a new version';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER tip_destinations_frozen BEFORE UPDATE OR DELETE ON "tip_destinations"
  FOR EACH ROW EXECUTE FUNCTION tip_destinations_frozen();

-- A paid tip never changes its person or amount.
CREATE FUNCTION tip_allocations_frozen() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'tip_allocations rows are kept as history';
  END IF;
  IF (NEW."orderId", NEW."salonId", NEW."staffId", NEW."staffName", NEW."amountPaise")
     IS DISTINCT FROM (OLD."orderId", OLD."salonId", OLD."staffId", OLD."staffName", OLD."amountPaise")
     OR (OLD."confirmedAt" IS NOT NULL AND (NEW."confirmedAt" IS DISTINCT FROM OLD."confirmedAt" OR NEW."destinationId" <> OLD."destinationId")) THEN
    RAISE EXCEPTION 'tip_allocations: the person and amount cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER tip_allocations_frozen BEFORE UPDATE OR DELETE ON "tip_allocations"
  FOR EACH ROW EXECUTE FUNCTION tip_allocations_frozen();
