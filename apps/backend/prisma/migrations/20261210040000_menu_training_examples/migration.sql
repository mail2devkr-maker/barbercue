-- Owner decision (10 Dec 2026): keep every onboarded menu as IRISH training data.
CREATE TABLE "menu_training_examples" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "stage" VARCHAR(16) NOT NULL,
    "menuImages" JSONB NOT NULL,
    "aiReads" JSONB NOT NULL,
    "finalRows" JSONB NOT NULL,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_training_examples_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "menu_training_examples_applicationId_stage_key" ON "menu_training_examples"("applicationId", "stage");
