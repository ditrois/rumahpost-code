import { logger } from "@/lib/logger";
import { reconcileAgentListings } from "@/lib/property-sync/apply";

/**
 * Re-ranks an agent's synced listings after their plan changed.
 *
 * Deliberately swallows its own errors: this runs inside payment approval
 * and the expiry sweep, and a sync problem must never fail an activation the
 * agent has already paid for, or stop the rest of the sweep. The next sync
 * re-ranks anyway, so the worst case is a delay rather than wrong state.
 */
export async function reconcileForAgent(agentId: string): Promise<void> {
  try {
    await reconcileAgentListings(agentId);
  } catch (error) {
    logger.error("property_sync.reconcile_failed", { agentId, error });
  }
}
