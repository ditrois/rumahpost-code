import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { selectNextListing } from "@/lib/posting/listing-selector";
import { enqueueAutopost } from "@/lib/social/autopost";

// The 5-minute tick. Claims slots that came due since the last tick and
// turns each into an ordinary AutopostJob — from there the existing worker
// (/api/jobs/process) renders and posts it with no knowledge of scheduling.

/**
 * How far back a tick looks. Deliberately wider than the 5-minute cron
 * interval: a tick that is skipped or runs late (deploy restart, a 500, a
 * cron hiccup) must not orphan a slot forever. The claim is idempotent
 * (`claimedAt: null` in the conditional updateMany), so widening this is
 * harmless — a slot is still claimed at most once.
 */
export const CLAIM_WINDOW_MS = 30 * 60_000;

const NO_LISTING = "NO_ELIGIBLE_LISTING";
const NOT_ENQUEUED = "ENQUEUE_RETURNED_NULL";
const PROCESSING_ERROR = "CLAIM_PROCESSING_ERROR";

export async function claimDueSlots(
  now: Date = new Date(),
): Promise<{ claimed: number; enqueued: number; skipped: number }> {
  const due = await db.postingSlot.findMany({
    where: {
      claimedAt: null,
      scheduledAt: {
        gte: new Date(now.getTime() - CLAIM_WINDOW_MS),
        lte: now,
      },
      // The durable half of the off-switch: isActive is read once at
      // generation time, but an agent can flip it off any time before a
      // generated slot fires. Without this check here, turning posting off
      // does nothing to slots that already exist — they still claim and
      // publish. Also covers a config deleted out from under a slot.
      agent: { agentPostingConfig: { isActive: true } },
    },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, agentId: true },
  });

  let claimed = 0;
  let enqueued = 0;
  let skipped = 0;

  for (const slot of due) {
    // Per-slot isolation, same precedent as processAutopostJob inside
    // processDueAutopostJobs. Without it one throwing agent leaves ITS slot
    // claimed with neither autopostJobId nor skipReason — invisible, and
    // never reprocessed since later ticks only look at claimedAt: null — and
    // drops every remaining due slot, which the sliding window then skips
    // past forever. The claim itself is inside this try too: a transient DB
    // error on the updateMany must not abort the whole tick and drop every
    // remaining due slot.
    try {
      // Atomic claim: of two concurrent ticks racing on this row, exactly
      // one sees count === 1. Same pattern as
      // claimNextDueJob/recoverStaleLockedJobs in src/lib/social/autopost.ts.
      const won = await db.postingSlot.updateMany({
        where: { id: slot.id, claimedAt: null },
        data: { claimedAt: now },
      });
      if (won.count !== 1) continue;
      claimed += 1;

      const listingId = await selectNextListing(slot.agentId, now);
      if (!listingId) {
        await db.postingSlot.update({
          where: { id: slot.id },
          data: { skipReason: NO_LISTING },
        });
        skipped += 1;
        continue;
      }

      // enqueueAutopost never throws; null means kill switch off, no
      // connected channel, or the listing stopped being published.
      const jobId = await enqueueAutopost({
        listingId,
        agentId: slot.agentId,
        trigger: "SCHEDULED",
      });
      if (!jobId) {
        await db.postingSlot.update({
          where: { id: slot.id },
          data: { skipReason: NOT_ENQUEUED },
        });
        skipped += 1;
        continue;
      }

      await db.postingSlot.update({
        where: { id: slot.id },
        data: { autopostJobId: jobId },
      });
      enqueued += 1;
    } catch (error) {
      logger.error("posting.claim_slots.slot_failed", { slotId: slot.id, error });
      // Best-effort: if this write also fails the slot stays claimed-but-blank,
      // but the tick still continues to the remaining slots.
      await db.postingSlot
        .update({ where: { id: slot.id }, data: { skipReason: PROCESSING_ERROR } })
        .catch(() => undefined);
      skipped += 1;
    }
  }

  logger.info("posting.claim_slots.run", { claimed, enqueued, skipped });
  return { claimed, enqueued, skipped };
}
