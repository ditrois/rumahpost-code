-- Persist the ranking inputs so selection does not depend on what happened
-- to be in the last payload, and so a plan change can re-rank with none.
ALTER TABLE "listings"
    ADD COLUMN "source_status" TEXT,
    ADD COLUMN "source_priority" TEXT,
    ADD COLUMN "source_verified_at" TIMESTAMP(3),
    ADD COLUMN "source_updated_at" TIMESTAMP(3);

-- Existing synced rows: infer status from the listing so the first
-- reconciliation after deploy does not archive everything.
UPDATE "listings"
SET "source_status" = CASE WHEN "status" = 'PUBLISHED' THEN 'Published' ELSE 'Archived' END
WHERE "source_system" IS NOT NULL;
