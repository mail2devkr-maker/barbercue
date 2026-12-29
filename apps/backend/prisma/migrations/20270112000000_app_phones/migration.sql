-- Daily count of phones on which the app was opened for the first time. Holds nothing about the phones.
CREATE TABLE "app_phones" (
    "day" DATE NOT NULL,
    "platform" VARCHAR(10) NOT NULL,
    "phones" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "app_phones_pkey" PRIMARY KEY ("day", "platform")
);
