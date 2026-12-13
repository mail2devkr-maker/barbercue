-- CreateEnum
CREATE TYPE "TalentShiftStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'FILLED', 'EXPIRED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "TalentBookingStatus" AS ENUM ('APPLIED', 'SELECTED', 'ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED', 'COMPLETED', 'PAYMENT_PENDING', 'CLOSED', 'DECLINED', 'WITHDRAWN', 'EXPIRED', 'CANCELLED_BY_EMPLOYER', 'CANCELLED_BY_PROFESSIONAL', 'NO_SHOW_PROFESSIONAL', 'NO_SHOW_EMPLOYER', 'DISPUTED', 'DISPUTE_RESOLVED');

-- CreateEnum
CREATE TYPE "TalentPaymentStatus" AS ENUM ('PENDING', 'EMPLOYER_MARKED_PAID', 'PARTIAL', 'CONFIRMED', 'DISPUTED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "TalentParty" AS ENUM ('EMPLOYER', 'PROFESSIONAL');

-- CreateTable
CREATE TABLE "talent_instant_profiles" (
    "professionalId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "days" INTEGER[],
    "fromMinute" INTEGER NOT NULL,
    "toMinute" INTEGER NOT NULL,
    "travelKm" INTEGER NOT NULL DEFAULT 10,
    "cities" TEXT[],
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "emergency" BOOLEAN NOT NULL DEFAULT true,
    "alertsPerDay" INTEGER NOT NULL DEFAULT 5,
    "quietFrom" INTEGER NOT NULL DEFAULT 1320,
    "quietTo" INTEGER NOT NULL DEFAULT 480,
    "availableNowUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_instant_profiles_pkey" PRIMARY KEY ("professionalId")
);

-- CreateTable
CREATE TABLE "talent_time_off" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_time_off_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_shifts" (
    "id" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,
    "seriesId" TEXT,
    "kind" VARCHAR(12) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "profession" VARCHAR(60) NOT NULL,
    "skills" TEXT[],
    "description" VARCHAR(2000) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "locality" VARCHAR(120),
    "addressLine" VARCHAR(240) NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "positions" INTEGER NOT NULL DEFAULT 1,
    "payType" VARCHAR(8) NOT NULL,
    "ratePaise" INTEGER NOT NULL,
    "overtimeRatePaise" INTEGER NOT NULL DEFAULT 0,
    "travelPaise" INTEGER NOT NULL DEFAULT 0,
    "lateCancelPaise" INTEGER NOT NULL DEFAULT 0,
    "freeCancelHours" INTEGER NOT NULL DEFAULT 6,
    "meals" BOOLEAN NOT NULL DEFAULT false,
    "mode" VARCHAR(8) NOT NULL,
    "acceptMinutes" INTEGER NOT NULL DEFAULT 120,
    "status" "TalentShiftStatus" NOT NULL DEFAULT 'DRAFT',
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "notifiedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_shift_bookings" (
    "id" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "status" "TalentBookingStatus" NOT NULL DEFAULT 'APPLIED',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "terms" JSONB NOT NULL,
    "sharePhone" BOOLEAN NOT NULL DEFAULT false,
    "acceptBy" TIMESTAMP(3),
    "late" BOOLEAN NOT NULL DEFAULT false,
    "reason" VARCHAR(600),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_shift_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_attendance" (
    "bookingId" TEXT NOT NULL,
    "inAt" TIMESTAMP(3),
    "outAt" TIMESTAMP(3),
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "workedMinutes" INTEGER,
    "startConfirmedAt" TIMESTAMP(3),
    "hoursConfirmedAt" TIMESTAMP(3),
    "distanceM" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_attendance_pkey" PRIMARY KEY ("bookingId")
);

-- CreateTable
CREATE TABLE "talent_attendance_tokens" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "purpose" VARCHAR(4) NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_attendance_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_shift_changes" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "proposedBy" "TalentParty" NOT NULL,
    "proposedById" TEXT NOT NULL,
    "minutes" INTEGER,
    "inAt" TIMESTAMP(3),
    "outAt" TIMESTAMP(3),
    "breakMinutes" INTEGER,
    "reason" VARCHAR(400),
    "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_shift_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_payments" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "basePaise" INTEGER NOT NULL DEFAULT 0,
    "overtimePaise" INTEGER NOT NULL DEFAULT 0,
    "travelPaise" INTEGER NOT NULL DEFAULT 0,
    "incentivePaise" INTEGER NOT NULL DEFAULT 0,
    "serviceFeePaise" INTEGER NOT NULL DEFAULT 0,
    "payablePaise" INTEGER NOT NULL,
    "status" "TalentPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "talent_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_payment_entries" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "reference" VARCHAR(80),
    "status" VARCHAR(10) NOT NULL DEFAULT 'MARKED',
    "markedById" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_payment_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "talent_disputes" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "openedBy" "TalentParty" NOT NULL,
    "openedById" TEXT NOT NULL,
    "reason" VARCHAR(20) NOT NULL,
    "details" VARCHAR(1500) NOT NULL,
    "fromStatus" VARCHAR(30) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'OPEN',
    "resolution" VARCHAR(1000),
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "talent_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "talent_instant_profiles_enabled_expiresAt_idx" ON "talent_instant_profiles"("enabled", "expiresAt");

-- CreateIndex
CREATE INDEX "talent_time_off_professionalId_startsAt_idx" ON "talent_time_off"("professionalId", "startsAt");

-- CreateIndex
CREATE INDEX "talent_shifts_status_startsAt_idx" ON "talent_shifts"("status", "startsAt");

-- CreateIndex
CREATE INDEX "talent_shifts_status_city_profession_idx" ON "talent_shifts"("status", "city", "profession");

-- CreateIndex
CREATE INDEX "talent_shifts_employerId_startsAt_idx" ON "talent_shifts"("employerId", "startsAt");

-- CreateIndex
CREATE INDEX "talent_shift_bookings_professionalId_startsAt_idx" ON "talent_shift_bookings"("professionalId", "startsAt");

-- CreateIndex
CREATE INDEX "talent_shift_bookings_status_acceptBy_idx" ON "talent_shift_bookings"("status", "acceptBy");

-- CreateIndex
CREATE INDEX "talent_shift_bookings_status_startsAt_idx" ON "talent_shift_bookings"("status", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "talent_shift_bookings_shiftId_professionalId_key" ON "talent_shift_bookings"("shiftId", "professionalId");

-- CreateIndex
CREATE UNIQUE INDEX "talent_attendance_tokens_tokenHash_key" ON "talent_attendance_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "talent_attendance_tokens_bookingId_purpose_idx" ON "talent_attendance_tokens"("bookingId", "purpose");

-- CreateIndex
CREATE INDEX "talent_shift_changes_bookingId_status_idx" ON "talent_shift_changes"("bookingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "talent_payments_bookingId_key" ON "talent_payments"("bookingId");

-- CreateIndex
CREATE INDEX "talent_payments_status_idx" ON "talent_payments"("status");

-- CreateIndex
CREATE INDEX "talent_payment_entries_paymentId_idx" ON "talent_payment_entries"("paymentId");

-- CreateIndex
CREATE INDEX "talent_disputes_status_createdAt_idx" ON "talent_disputes"("status", "createdAt");

-- CreateIndex
CREATE INDEX "talent_disputes_bookingId_idx" ON "talent_disputes"("bookingId");

-- AddForeignKey
ALTER TABLE "talent_instant_profiles" ADD CONSTRAINT "talent_instant_profiles_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_time_off" ADD CONSTRAINT "talent_time_off_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_shifts" ADD CONSTRAINT "talent_shifts_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "talent_employers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_shift_bookings" ADD CONSTRAINT "talent_shift_bookings_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "talent_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_shift_bookings" ADD CONSTRAINT "talent_shift_bookings_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "talent_professionals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_attendance" ADD CONSTRAINT "talent_attendance_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "talent_shift_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_attendance_tokens" ADD CONSTRAINT "talent_attendance_tokens_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "talent_shift_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_shift_changes" ADD CONSTRAINT "talent_shift_changes_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "talent_shift_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_payments" ADD CONSTRAINT "talent_payments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "talent_shift_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_payment_entries" ADD CONSTRAINT "talent_payment_entries_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "talent_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "talent_disputes" ADD CONSTRAINT "talent_disputes_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "talent_shift_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules Prisma cannot express.
ALTER TABLE "talent_shifts" ADD CONSTRAINT "talent_shifts_sane" CHECK ("endsAt" > "startsAt" AND "positions" BETWEEN 1 AND 20 AND "ratePaise" > 0 AND "breakMinutes" >= 0);
ALTER TABLE "talent_shift_bookings" ADD CONSTRAINT "talent_shift_bookings_times" CHECK ("endsAt" > "startsAt");
ALTER TABLE "talent_payments" ADD CONSTRAINT "talent_payments_sane" CHECK ("payablePaise" >= 0 AND "basePaise" >= 0 AND "overtimePaise" >= 0 AND "travelPaise" >= 0 AND "incentivePaise" >= 0 AND "serviceFeePaise" >= 0);
ALTER TABLE "talent_payment_entries" ADD CONSTRAINT "talent_payment_entries_sane" CHECK ("amountPaise" > 0);
CREATE UNIQUE INDEX "talent_disputes_one_open" ON "talent_disputes" ("bookingId") WHERE "status" = 'OPEN';

-- A professional can never hold two accepted shifts that overlap, whatever the application does.
-- The advisory lock makes concurrent acceptances for one person run one after the other.
CREATE FUNCTION talent_booking_no_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IN ('ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('talent-booking:' || NEW."professionalId", 0));
    IF EXISTS (
      SELECT 1 FROM "talent_shift_bookings" b
      WHERE b."professionalId" = NEW."professionalId" AND b."id" <> NEW."id"
        AND b."status" IN ('ACCEPTED', 'ARRIVAL_PENDING', 'CHECKED_IN', 'STARTED')
        AND b."startsAt" < NEW."endsAt" AND NEW."startsAt" < b."endsAt"
    ) THEN
      RAISE EXCEPTION 'TALENT_SHIFT_OVERLAP';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER talent_booking_no_overlap BEFORE INSERT OR UPDATE OF "status", "startsAt", "endsAt" ON "talent_shift_bookings"
  FOR EACH ROW EXECUTE FUNCTION talent_booking_no_overlap();
