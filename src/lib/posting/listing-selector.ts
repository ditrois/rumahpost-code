import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";
import { localDateOf } from "@/lib/posting/generate-slots";
import { localDayUtc } from "@/lib/posting/slot-generator";

// Picks which of an agent's listings to post next, ported from ditrois's
// BufferPropertySelector.

/**
 * Job statuses that establish posting history for fair rotation. Failed jobs
 * are excluded because the listing was never successfully sent.
 */
const POST_HISTORY_STATUSES = [
  "PENDING",
  "RENDERING",
  "SENDING",
  "SENT",
  "RETRYING",
  "COMPLETED",
  "PARTIAL",
] as const;

/**
 * Returns the id of the listing this agent should post next, or null when
 * nothing is eligible (no active plan or no published listing with photos).
 */
export async function selectNextListing(
  agentId: string,
  now: Date = new Date(),
  random: () => number = Math.random,
): Promise<string | null> {
  // Reuses billing's helper: it also requires endsAt > now, so a lapsed
  // subscription stops scheduled posting even before the sweep runs.
  if (!(await getActivePlan(agentId))) return null;

  // Once per listing per day. Without this, an agent whose plan allows
  // several posts a day but who has few listings would post the same
  // property two or three times before lunch — which reads as spam and is
  // what gets a channel limited.
  //
  // Measured in the AGENT's local day, since that is the day their audience
  // experiences; a UTC day would let a post at 06:00 WIB and one at 23:00
  // WIB the previous evening count as different days.
  const config = await db.agentPostingConfig.findUnique({
    where: { agentId },
    select: { timezone: true },
  });
  const timezone = config?.timezone ?? "Asia/Jakarta";
  const today = localDayUtc(localDateOf(now, timezone), timezone);

  const postedToday = await db.autopostJob.findMany({
    where: {
      agentId,
      createdAt: { gte: today.start, lt: today.end },
      // A failed job never reached a platform, so it must not consume the
      // listing's turn for the day.
      status: { in: [...POST_HISTORY_STATUSES] },
    },
    select: { listingId: true },
    distinct: ["listingId"],
  });
  const usedToday = new Set(postedToday.map((job) => job.listingId));

  const eligible = (
    await db.listing.findMany({
      where: {
        agentId,
        status: "PUBLISHED",
        photos: { some: {} },
      },
      select: { id: true },
    })
  ).filter((listing) => !usedToday.has(listing.id));
  // Every listing already went out today: skip the slot rather than repeat
  // one. claimDueSlots records NO_ELIGIBLE_LISTING, which is the honest
  // reason.
  if (eligible.length === 0) return null;

  const history = await db.autopostJob.groupBy({
    by: ["listingId"],
    where: {
      agentId,
      listingId: { in: eligible.map((listing) => listing.id) },
      status: { in: [...POST_HISTORY_STATUSES] },
      createdAt: { lte: now },
    },
    _max: { createdAt: true },
  });

  const lastPostedAt = new Map(
    history.map((row) => [row.listingId, row._max.createdAt?.getTime() ?? 0]),
  );

  // Prefer listings this agent has never posted, picked at random so a
  // large inventory does not always start from the same end.
  const never = eligible.filter((listing) => !lastPostedAt.has(listing.id));
  if (never.length > 0) {
    // Clamped because a test double may return exactly 1, which Math.random
    // never does — unclamped that indexes past the end. Same guard as
    // media-plan's shuffle and slot-generator's pickSlotsForDay.
    const index = Math.min(never.length - 1, Math.floor(random() * never.length));
    return never[index]!.id;
  }

  // Otherwise the one posted longest ago.
  return eligible.reduce((oldest, listing) =>
    (lastPostedAt.get(listing.id) ?? 0) < (lastPostedAt.get(oldest.id) ?? 0)
      ? listing
      : oldest,
  ).id;
}
