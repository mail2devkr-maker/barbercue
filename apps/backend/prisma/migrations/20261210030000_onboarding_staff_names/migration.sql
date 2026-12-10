-- Co-founder report #14: staff names captured during salon onboarding.
ALTER TABLE "salon_onboarding_applications" ADD COLUMN "staffNames" TEXT[] DEFAULT ARRAY[]::TEXT[];
