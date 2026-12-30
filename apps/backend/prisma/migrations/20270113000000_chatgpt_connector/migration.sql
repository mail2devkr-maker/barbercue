-- ChatGPT connector (docs/chatgpt-connector/). Additive only: one new table.
-- Rollback: DROP TABLE "chatgpt_connector_grants";
CREATE TABLE "chatgpt_connector_grants" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "redirectUri" VARCHAR(400) NOT NULL,
    "codeHash" CHAR(64) NOT NULL,
    "codeChallenge" VARCHAR(43) NOT NULL,
    "codeExpiresAt" TIMESTAMPTZ(6) NOT NULL,
    "codeUsedAt" TIMESTAMPTZ(6),
    "refreshHash" CHAR(64),
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "lastUsedAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chatgpt_connector_grants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "chatgpt_connector_grants_codeHash_key" ON "chatgpt_connector_grants"("codeHash");
CREATE UNIQUE INDEX "chatgpt_connector_grants_refreshHash_key" ON "chatgpt_connector_grants"("refreshHash");
CREATE INDEX "chatgpt_connector_grants_userId_idx" ON "chatgpt_connector_grants"("userId");

ALTER TABLE "chatgpt_connector_grants" ADD CONSTRAINT "chatgpt_connector_grants_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
