-- Additive only: counts free AI Style Advisor / Gallery pictures per customer per day. No existing
-- table or row changes, and no photo is ever stored here.

-- CreateTable
CREATE TABLE "style_advisor_usage" (
    "userId" TEXT NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "images" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "style_advisor_usage_pkey" PRIMARY KEY ("userId","day")
);

-- CreateIndex
CREATE INDEX "style_advisor_usage_day_idx" ON "style_advisor_usage"("day");
