-- AlterEnum
ALTER TYPE "AutopostTrigger" ADD VALUE 'SCHEDULED';

-- AlterTable
ALTER TABLE "subscription_plans" ADD COLUMN     "max_posts_per_listing_per_week" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "posts_per_day" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "posting_slots" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "claimed_at" TIMESTAMP(3),
    "autopost_job_id" TEXT,
    "skip_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "posting_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_posting_configs" (
    "id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "posts_per_day" INTEGER NOT NULL DEFAULT 1,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    "watermark_text" TEXT,
    "hide_price" BOOLEAN NOT NULL DEFAULT false,
    "audio_category" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_posting_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "posting_slots_autopost_job_id_key" ON "posting_slots"("autopost_job_id");

-- CreateIndex
CREATE INDEX "posting_slots_claimed_at_scheduled_at_idx" ON "posting_slots"("claimed_at", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "posting_slots_agent_id_scheduled_at_key" ON "posting_slots"("agent_id", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "agent_posting_configs_agent_id_key" ON "agent_posting_configs"("agent_id");

-- AddForeignKey
ALTER TABLE "posting_slots" ADD CONSTRAINT "posting_slots_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posting_slots" ADD CONSTRAINT "posting_slots_autopost_job_id_fkey" FOREIGN KEY ("autopost_job_id") REFERENCES "autopost_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_posting_configs" ADD CONSTRAINT "agent_posting_configs_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
