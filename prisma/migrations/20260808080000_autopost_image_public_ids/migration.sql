-- Overlay copies uploaded for image posts were unreachable once the job
-- finished: renderListingImages returned only URLs, so nothing could ever
-- reclaim them. Recording the ids is what makes them reclaimable.
ALTER TABLE "autopost_jobs"
    ADD COLUMN "image_public_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
