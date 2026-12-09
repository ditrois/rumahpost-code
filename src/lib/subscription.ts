import { getActivePlan, getActiveSubscription } from "@/lib/billing";
import { db } from "@/lib/db";

/** Thrown when publishing requires an active paid subscription. */
export class SubscriptionRequiredError extends Error {
  constructor() {
    super("Langganan Anda belum aktif");
    this.name = "SubscriptionRequiredError";
  }
}

/** Thrown when the agent's active-listing quota is already used up. */
export class QuotaExceededError extends Error {
  constructor() {
    super("Kuota iklan aktif paket Anda sudah penuh");
    this.name = "QuotaExceededError";
  }
}

/**
 * Publishing guard: rejects agents without an ACTIVE subscription ending in
 * the future. SUBSCRIPTION_ENFORCEMENT=off short-circuits for local dev.
 * Callers must treat SubscriptionRequiredError as a user-facing rejection.
 */
export async function requireActiveSubscription(
  agentId: string,
): Promise<void> {
  if (process.env.SUBSCRIPTION_ENFORCEMENT === "off") return;
  const subscription = await getActiveSubscription(agentId);
  if (!subscription) throw new SubscriptionRequiredError();
}

/**
 * Quota guard: rejects publishing when the agent already has
 * `plan.maxActiveListings` PUBLISHED listings. Also short-circuited by
 * SUBSCRIPTION_ENFORCEMENT=off (without it, dev agents have no plan at all).
 */
export async function assertPublishQuota(agentId: string): Promise<void> {
  if (process.env.SUBSCRIPTION_ENFORCEMENT === "off") return;
  const plan = await getActivePlan(agentId);
  if (!plan) throw new SubscriptionRequiredError();
  const published = await db.listing.count({
    where: { agentId, status: "PUBLISHED" },
  });
  if (published >= plan.maxActiveListings) throw new QuotaExceededError();
}
