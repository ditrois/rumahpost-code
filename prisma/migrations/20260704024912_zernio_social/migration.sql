-- CreateEnum
CREATE TYPE "SocialPlatform" AS ENUM ('INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'TWITTER', 'THREADS', 'YOUTUBE');

-- CreateEnum
CREATE TYPE "SocialAccountStatus" AS ENUM ('CONNECTED', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "AutopostTrigger" AS ENUM ('PUBLISH', 'MANUAL');

-- CreateEnum
CREATE TYPE "AutopostJobStatus" AS ENUM ('PENDING', 'RENDERING', 'SENDING', 'SENT', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "AutopostAttemptStatus" AS ENUM ('PENDING', 'SENT', 'POSTED', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "agent_profiles" ADD COLUMN     "zernio_profile_id" TEXT;

-- CreateTable
CREATE TABLE "social_accounts" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "zernio_account_id" TEXT NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "display_name" TEXT NOT NULL,
    "avatar_url" TEXT,
    "status" "SocialAccountStatus" NOT NULL DEFAULT 'CONNECTED',
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMP(3),

    CONSTRAINT "social_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "autopost_jobs" (
    "id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "trigger" "AutopostTrigger" NOT NULL,
    "zernio_post_id" TEXT,
    "status" "AutopostJobStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "autopost_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "autopost_attempts" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "social_account_id" TEXT NOT NULL,
    "caption_text" TEXT NOT NULL,
    "status" "AutopostAttemptStatus" NOT NULL DEFAULT 'PENDING',
    "skip_reason" TEXT,
    "error_message" TEXT,
    "platform_post_url" TEXT,
    "posted_at" TIMESTAMP(3),

    CONSTRAINT "autopost_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processed_at" TIMESTAMP(3),
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "social_accounts_zernio_account_id_key" ON "social_accounts"("zernio_account_id");

-- CreateIndex
CREATE INDEX "social_accounts_agent_id_status_idx" ON "social_accounts"("agent_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "social_accounts_agent_id_platform_key" ON "social_accounts"("agent_id", "platform");

-- CreateIndex
CREATE INDEX "autopost_jobs_listing_id_created_at_idx" ON "autopost_jobs"("listing_id", "created_at");

-- CreateIndex
CREATE INDEX "autopost_jobs_agent_id_created_at_idx" ON "autopost_jobs"("agent_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "autopost_attempts_job_id_social_account_id_key" ON "autopost_attempts"("job_id", "social_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_profiles_zernio_profile_id_key" ON "agent_profiles"("zernio_profile_id");

-- AddForeignKey
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "autopost_jobs" ADD CONSTRAINT "autopost_jobs_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "autopost_jobs" ADD CONSTRAINT "autopost_jobs_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "autopost_attempts" ADD CONSTRAINT "autopost_attempts_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "autopost_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "autopost_attempts" ADD CONSTRAINT "autopost_attempts_social_account_id_fkey" FOREIGN KEY ("social_account_id") REFERENCES "social_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

