-- Auth hardening: refresh-token reuse detection + per-account password lockout. Additive only.
ALTER TABLE "refresh_tokens" ADD COLUMN "familyId" TEXT;
ALTER TABLE "refresh_tokens" ADD COLUMN "rotatedAt" TIMESTAMP(3);
CREATE INDEX "refresh_tokens_familyId_idx" ON "refresh_tokens"("familyId");

CREATE TABLE "login_failures" (
    "key_hash" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "window_started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "login_failures_pkey" PRIMARY KEY ("key_hash")
);
CREATE INDEX "login_failures_updated_at_idx" ON "login_failures"("updated_at");
