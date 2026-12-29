-- The booking hooter: the same alarm on every caller's laptop, silent for all once one of them takes the booking.
ALTER TABLE "sr_requests" ADD COLUMN "takenById" TEXT, ADD COLUMN "takenByName" VARCHAR(60), ADD COLUMN "takenHooterId" UUID, ADD COLUMN "takenAt" TIMESTAMPTZ(6);

CREATE TABLE "sr_hooters" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "codeHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sr_hooters_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "sr_takes" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "action" VARCHAR(10) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sr_takes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sr_hooters_codeHash_key" ON "sr_hooters"("codeHash");
CREATE INDEX "sr_hooters_userId_idx" ON "sr_hooters"("userId");
CREATE INDEX "sr_takes_requestId_createdAt_idx" ON "sr_takes"("requestId", "createdAt");
ALTER TABLE "sr_hooters" ADD CONSTRAINT "sr_hooters_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sr_takes" ADD CONSTRAINT "sr_takes_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "sr_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
