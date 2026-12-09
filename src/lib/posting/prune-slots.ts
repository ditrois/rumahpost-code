import { db } from "@/lib/db";

/**
 * How long a `PostingSlot` row is kept after its `scheduledAt`.
 *
 * `posting_slots` gets one row per agent per post per day, forever, unless
 * pruned (issue #30). The rows stay useful after the fact for two things:
 * the agent's settings page renders *today's* slots, and `skipReason` is the
 * only record of why a scheduled post did not happen — so the window can't
 * be so short that a support conversation about "why didn't anything post
 * last week/month" comes up empty. 60 days comfortably outlives a full
 * 30-day subscription cycle (the most common billing/complaint horizon)
 * plus a spare cycle of slack, while still bounding the table to a couple of
 * months of rows per agent instead of growing without limit.
 */
export const POSTING_SLOT_RETENTION_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes `PostingSlot` rows whose `scheduledAt` is older than the retention
 * window. Pure best-effort maintenance: callers (the generate-slots cron)
 * must not let a failure here stop slot generation, so this never throws by
 * design — see its call site for the try/catch that enforces that.
 */
export async function prunePostingSlots(
  now: Date = new Date(),
): Promise<{ deleted: number }> {
  const cutoff = new Date(now.getTime() - POSTING_SLOT_RETENTION_DAYS * DAY_MS);
  const result = await db.postingSlot.deleteMany({
    where: { scheduledAt: { lt: cutoff } },
  });
  return { deleted: result.count };
}
