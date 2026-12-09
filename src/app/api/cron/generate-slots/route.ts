import { bearerMatches } from "@/lib/bearer-auth";
import { logger } from "@/lib/logger";
import { generateSlotsForAllAgents } from "@/lib/posting/generate-slots";
import { prunePostingSlots } from "@/lib/posting/prune-slots";

/**
 * Hourly slot generation. Runs hourly rather than nightly because agents
 * span WIB/WITA/WIT and one UTC firing cannot match every local midnight.
 * Idempotent, so extra invocations are harmless.
 *
 * Also prunes posting_slots past its retention window (see
 * `prunePostingSlots`). Piggybacking on this route rather than adding new
 * cron infrastructure keeps the maintenance work next to the table it
 * cleans up; the prune runs AFTER generation and is wrapped so a failure
 * there is logged but never stops slot generation, which is the route's
 * primary job.
 *
 * Requires `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(request: Request) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await generateSlotsForAllAgents();
  logger.info("cron.generate_slots.run", result);

  let prunedSlots = 0;
  try {
    prunedSlots = (await prunePostingSlots()).deleted;
  } catch (error) {
    logger.error("cron.generate_slots.prune_failed", { error });
  }

  return Response.json({ ...result, prunedSlots });
}
