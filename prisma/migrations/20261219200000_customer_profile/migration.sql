CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

ALTER TABLE "User"
    ADD COLUMN "gender" "Gender",
    ADD COLUMN "address" TEXT,
    ADD COLUMN "latitude" DOUBLE PRECISION,
    ADD COLUMN "longitude" DOUBLE PRECISION,
    ADD CONSTRAINT "User_location_range" CHECK (
        ("latitude" IS NULL AND "longitude" IS NULL) OR
        ("latitude" IS NOT NULL AND "longitude" IS NOT NULL AND
         "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
    );
