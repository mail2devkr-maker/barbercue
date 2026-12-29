-- Daily count of visits from search engines for each page. Holds nothing about visitors.
CREATE TABLE "search_visits" (
    "day" DATE NOT NULL,
    "engine" VARCHAR(12) NOT NULL,
    "path" VARCHAR(200) NOT NULL,
    "visits" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "search_visits_pkey" PRIMARY KEY ("day", "engine", "path")
);
