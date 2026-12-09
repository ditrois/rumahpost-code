ALTER TABLE "listings"
ADD COLUMN "price_unit" TEXT NOT NULL DEFAULT 'GLOBAL',
ADD COLUMN "facing_directions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "road_width_m" DOUBLE PRECISION,
ADD COLUMN "road_access" TEXT,
ADD COLUMN "is_corner" BOOLEAN,
ADD COLUMN "frontage_width_m" DOUBLE PRECISION,
ADD COLUMN "land_length_m" DOUBLE PRECISION,
ADD COLUMN "electricity_va" INTEGER,
ADD COLUMN "water_source" TEXT,
ADD COLUMN "carport_capacity" INTEGER,
ADD COLUMN "land_zone" TEXT,
ADD COLUMN "selling_points" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "additional_benefits" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
