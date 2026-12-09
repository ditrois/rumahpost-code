-- AlterEnum
ALTER TYPE "AutopostJobStatus" ADD VALUE 'RETRYING';

-- AlterTable
ALTER TABLE "autopost_jobs" ADD COLUMN     "attempt_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locked_at" TIMESTAMP(3),
ADD COLUMN     "max_attempts" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "run_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "autopost_jobs_status_run_after_idx" ON "autopost_jobs"("status", "run_after");
