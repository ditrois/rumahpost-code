-- Per-agent, per-platform media format (issue #62).
CREATE TYPE "MediaFormat" AS ENUM ('VIDEO', 'IMAGE');
CREATE TYPE "ImageOverlayTemplate" AS ENUM ('NONE', 'MINIMAL', 'BARIS_BAWAH', 'DETAIL_PROPERTI');

CREATE TABLE "agent_platform_formats" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "media_format" "MediaFormat" NOT NULL DEFAULT 'VIDEO',
    "overlay_template" "ImageOverlayTemplate" NOT NULL DEFAULT 'NONE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "agent_platform_formats_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agent_platform_formats_agent_id_platform_key"
    ON "agent_platform_formats"("agent_id", "platform");

ALTER TABLE "agent_platform_formats"
    ADD CONSTRAINT "agent_platform_formats_agent_id_fkey"
    FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A job can now issue one Zernio post per media group, so the post id moves
-- from the job to the attempt. Backfill from the parent job first so
-- in-flight and historical rows keep resolving through the webhook and the
-- reconciler, THEN drop the old column.
ALTER TABLE "autopost_attempts" ADD COLUMN "zernio_post_id" TEXT;

UPDATE "autopost_attempts" a
SET "zernio_post_id" = j."zernio_post_id"
FROM "autopost_jobs" j
WHERE a."job_id" = j."id" AND j."zernio_post_id" IS NOT NULL;

CREATE INDEX "autopost_attempts_zernio_post_id_idx"
    ON "autopost_attempts"("zernio_post_id");

ALTER TABLE "autopost_jobs" DROP COLUMN "zernio_post_id";
