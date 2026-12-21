-- Additive: optional self-service profile details (name, gender, contact email, address, avatar key).
CREATE TABLE "user_profiles" (
    "userId" TEXT NOT NULL,
    "displayName" VARCHAR(80),
    "gender" VARCHAR(20),
    "contactEmail" VARCHAR(254),
    "addressLine" VARCHAR(200),
    "city" VARCHAR(80),
    "postalCode" VARCHAR(12),
    "avatarKey" VARCHAR(200),
    "avatarMime" VARCHAR(20),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
