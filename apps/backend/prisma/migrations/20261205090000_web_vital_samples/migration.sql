-- Anonymous real-user speed samples (no visitor/user identifiers). Additive only.
CREATE TABLE "web_vital_samples" (
    "id" UUID NOT NULL,
    "metric" VARCHAR(8) NOT NULL,
    "value" INTEGER NOT NULL,
    "rating" VARCHAR(20) NOT NULL,
    "path" VARCHAR(200) NOT NULL,
    "device" VARCHAR(10),
    "connection" VARCHAR(12),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "web_vital_samples_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "web_vital_samples_createdAt_metric_idx" ON "web_vital_samples"("createdAt", "metric");
