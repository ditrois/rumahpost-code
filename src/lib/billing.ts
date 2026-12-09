import { randomInt } from "node:crypto";

import { db } from "@/lib/db";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Crypto-random unique transfer code (1–999). Added to the plan price so the
 * admin can match an incoming bank transfer to a specific payment.
 */
export function generateUniqueCode(): number {
  return randomInt(1, 1000);
}

/**
 * Computes the activation window for an approved subscription.
 * `startsAt = max(now, currentEndsAt ?? now)`: a renewal EXTENDS the current
 * active subscription instead of overlapping it; an expired or missing
 * subscription starts now. Pure — callers pass the clock.
 */
export function computeActivation(
  now: Date,
  currentEndsAt: Date | null,
  durationDays: number,
): { startsAt: Date; endsAt: Date } {
  const startsAt =
    currentEndsAt && currentEndsAt.getTime() > now.getTime()
      ? new Date(currentEndsAt)
      : new Date(now);
  return {
    startsAt,
    endsAt: new Date(startsAt.getTime() + durationDays * DAY_MS),
  };
}

/** Latest ACTIVE subscription with endsAt in the future, plan included. */
export async function getActiveSubscription(agentId: string) {
  return db.subscription.findFirst({
    where: { agentId, status: "ACTIVE", endsAt: { gt: new Date() } },
    orderBy: { endsAt: "desc" },
    include: { plan: true },
  });
}

/**
 * The agent's current plan, or null without an active subscription.
 * Phase 5 reuses this for the maxChannels quota.
 */
export async function getActivePlan(agentId: string) {
  const subscription = await getActiveSubscription(agentId);
  return subscription?.plan ?? null;
}
