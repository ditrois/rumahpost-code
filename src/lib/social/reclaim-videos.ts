import type { AutopostJobStatus } from "@prisma/client";

import { destroyAssetById } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

// Issue #30's last deferred piece: video caching was removed by design (see
// `ensureListingVideo` in autopost.ts), so EVERY post renders and uploads a
// fresh ~23.6 MB reel to Cloudinary. #39 started recording each upload's
// public_id on `AutopostJob.videoPublicId`; this is what finally destroys
// them, so the bucket doesn't grow forever with nothing ever deleting it.

/**
 * Statuses whose per-channel outcome is fully settled — nothing will ever
 * write to this job again, so its video can be destroyed.
 *
 * Deliberately EXCLUDES:
 * - PENDING / RENDERING / SENDING: still in flight.
 * - SENT: `createPost` returned, but `publishNow` fetching + publishing the
 *   media on Zernio's side happens after that call returns, settled only by
 *   the P5a webhook (or, failing that, `reconcileStaleJobs` up to
 *   `GIVE_UP_AFTER_MS` = 24h later). Destroying the asset while a job sits in
 *   SENT risks yanking the file out from under an in-progress Zernio fetch —
 *   this is exactly the "reconciliation can still poll it" case the job spec
 *   warns about, so SENT is treated as NOT safe to reclaim.
 * - RETRYING: will render a brand-new video on its next attempt (no video
 *   caching), so whatever `videoPublicId` it currently holds is already
 *   superseded/stale — but it is also NOT a terminal state, so it is left
 *   alone here rather than special-cased. (A retry that overwrites
 *   `videoPublicId` without first destroying the old asset is a separate,
 *   pre-existing leak outside this pass's scope.)
 */
const TERMINAL_STATUSES: readonly AutopostJobStatus[] = [
  "COMPLETED",
  "PARTIAL",
  "FAILED",
];

const HOUR_MS = 60 * 60 * 1000;

/**
 * How long a terminal job's video is kept after `completedAt` before it is
 * reclaimed.
 *
 * Anchored on `completedAt` (when the per-channel outcome was settled by
 * webhook or reconciliation), not `createdAt` (when the row was created) —
 * the asset stops being needed once publishing has completed, and platforms
 * keep their own copy of the media from that point on. 24 hours is a
 * generous safety margin on top of that for webhook-delivery races,
 * eventual consistency on the platform side, and same-day support/debugging
 * look-ups, while still being short enough that the daily cron this runs on
 * clears each day's completions the very next day rather than let them pile
 * up.
 */
export const VIDEO_RECLAIM_RETENTION_HOURS = 24;

/**
 * Upper bound on destroys attempted per run. At 3 posts/day × 100 agents,
 * ~300 jobs/day become eligible — comfortably under this, so steady state
 * clears in one run. A large backlog (e.g. the first run after this pass
 * ships, with weeks of unreclaimed videos) instead drains a bounded slice
 * per day rather than firing thousands of Cloudinary API calls in one tick.
 */
export const VIDEO_RECLAIM_BATCH_SIZE = 200;

export interface ReclaimVideosResult {
  /** Jobs whose video was destroyed and `videoPublicId` cleared. */
  reclaimed: number;
  /** Jobs whose destroy call failed; `videoPublicId` was left intact for a later run. */
  failed: number;
  /** Overlay copies destroyed (one job can hold several). */
  reclaimedImages: number;
}

/**
 * Destroys the Cloudinary video for terminal `AutopostJob`s old enough that
 * nothing can still be fetching the media, then clears `videoPublicId` so a
 * later run never attempts (or retries) the same asset twice.
 *
 * Per-job isolation, same precedent as `claimDueSlots`: one bad asset (a
 * transient Cloudinary error, an already-deleted id) must not abort the rest
 * of the batch. A failed destroy leaves `videoPublicId` untouched, so the
 * next run simply retries it.
 */
export async function reclaimRenderedVideos(
  now: Date = new Date(),
): Promise<ReclaimVideosResult> {
  const cutoff = new Date(now.getTime() - VIDEO_RECLAIM_RETENTION_HOURS * HOUR_MS);

  const jobs = await db.autopostJob.findMany({
    where: {
      status: { in: TERMINAL_STATUSES as AutopostJobStatus[] },
      videoPublicId: { not: null },
      completedAt: { not: null, lt: cutoff },
    },
    orderBy: { completedAt: "asc" },
    take: VIDEO_RECLAIM_BATCH_SIZE,
    select: { id: true, videoPublicId: true },
  });

  let reclaimed = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      await destroyAssetById(job.videoPublicId!, "video");
      await db.autopostJob.update({
        where: { id: job.id },
        data: { videoPublicId: null },
      });
      reclaimed += 1;
    } catch (error) {
      logger.error("social.reclaim_videos.destroy_failed", {
        jobId: job.id,
        videoPublicId: job.videoPublicId,
        error,
      });
      failed += 1;
    }
  }

  const reclaimedImages = await reclaimOverlayImages(cutoff);

  logger.info("social.reclaim_videos.run", { reclaimed, failed, reclaimedImages });
  return { reclaimed, failed, reclaimedImages };
}

/**
 * Destroys the overlay COPIES made for image posts.
 *
 * Same eligibility and retention as the video pass — terminal job, settled
 * more than VIDEO_RECLAIM_RETENTION_HOURS ago — for the same reason: while a
 * job sits in SENT, Zernio may still be fetching the media, and pulling it
 * would break the post.
 *
 * A job holds a LIST rather than one id (one copy per photo), so ids are
 * cleared only once every destroy for that job succeeded. Clearing after a
 * partial failure would strand whatever was left, which is the exact bug
 * this pass exists to fix.
 */
async function reclaimOverlayImages(cutoff: Date): Promise<number> {
  const jobs = await db.autopostJob.findMany({
    where: {
      status: { in: TERMINAL_STATUSES as AutopostJobStatus[] },
      completedAt: { not: null, lt: cutoff },
      NOT: { imagePublicIds: { isEmpty: true } },
    },
    orderBy: { completedAt: "asc" },
    take: VIDEO_RECLAIM_BATCH_SIZE,
    select: { id: true, imagePublicIds: true },
  });

  let destroyed = 0;
  for (const job of jobs) {
    const remaining: string[] = [];
    for (const publicId of job.imagePublicIds) {
      try {
        await destroyAssetById(publicId, "image");
        destroyed += 1;
      } catch (error) {
        // Per-asset isolation, same precedent as the video loop: one bad id
        // must not abort the batch. Keeping it means the next run retries.
        logger.error("social.reclaim_images.destroy_failed", {
          jobId: job.id,
          publicId,
          error,
        });
        remaining.push(publicId);
      }
    }
    await db.autopostJob.update({
      where: { id: job.id },
      data: { imagePublicIds: remaining },
    });
  }
  return destroyed;
}
