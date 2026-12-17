BEGIN;

ALTER TABLE "Category"
ALTER COLUMN "name" TYPE JSONB
USING jsonb_build_object('en', "name"),
ALTER COLUMN "description" TYPE JSONB
USING CASE WHEN "description" IS NULL THEN NULL
ELSE jsonb_build_object('en', "description") END;

ALTER TABLE "Product"
ALTER COLUMN "name" TYPE JSONB
USING jsonb_build_object('en', "name"),
ALTER COLUMN "description" TYPE JSONB
USING CASE WHEN "description" IS NULL THEN NULL
ELSE jsonb_build_object('en', "description") END;

ALTER TABLE "ProductVariant"
ALTER COLUMN "name" DROP DEFAULT;

ALTER TABLE "ProductVariant"
ALTER COLUMN "name" TYPE JSONB
USING jsonb_build_object('en', "name");

ALTER TABLE "ProductImage"
ALTER COLUMN "alt" TYPE JSONB
USING CASE WHEN "alt" IS NULL THEN NULL
ELSE jsonb_build_object('en', "alt") END;

COMMIT;