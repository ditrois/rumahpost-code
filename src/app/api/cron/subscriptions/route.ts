import { bearerMatches } from "@/lib/bearer-auth";
import { logger } from "@/lib/logger";
import { reclaimRenderedVideos } from "@/lib/social/reclaim-videos";
import { runSubscriptionCron } from "@/lib/subscription-cron";

/**
 * Daily subscription maintenance, triggered by the Vercel cron (see
 * vercel.json). Requires `Authorization: Bearer ${CRON_SECRET}`.
 *
 * Also reclaims rendered-reel videos from Cloudinary past their retention
 * window (see `reclaimRenderedVideos`) — piggybacking here rather than
 * adding new cron infrastructure, since this route already runs daily and
 * that cadence comfortably covers the 24h retention window. `generate-slots`
 * runs hourly, which would be more often than this needs. The reclaim runs
 * AFTER subscription maintenance and is wrapped so a failure there is logged
 * but never stops this route's primary job.
 */
export async function GET(request: Request) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const counts = await runSubscriptionCron();
  logger.info("cron.subscriptions.run", counts);

  let reclaimedVideos = 0;
  let reclaimedImages = 0;
  try {
    const reclaimed = await reclaimRenderedVideos();
    reclaimedVideos = reclaimed.reclaimed;
    reclaimedImages = reclaimed.reclaimedImages;
  } catch (error) {
    logger.error("cron.subscriptions.reclaim_videos_failed", { error });
  }

  return Response.json({ ...counts, reclaimedVideos, reclaimedImages });
}
