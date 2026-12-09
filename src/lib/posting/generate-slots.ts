import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  dayWindowUtc,
  pickSlotsForDay,
  seededRandom,
} from "@/lib/posting/slot-generator";

// Materialises each agent's posting slots for their current LOCAL day.
//
// Runs hourly rather than once nightly: agents span WIB/WITA/WIT, so no
// single UTC firing lines up with every agent's local midnight. Re-running
// is free — the (agentId, scheduledAt) unique index absorbs duplicates.

/**
 * The agent's current local calendar day, as a UTC-midnight Date.
 *
 * Exported so callers that need a day key (dayWindowUtc/pickSlotsForDay's
 * contract — see their docstrings) derive it exactly this way rather than
 * duplicating the logic. A second copy of "local day from an instant" is
 * how the near-midnight day-key bug reappears.
 */
export function localDateOf(instant: Date, timezone: string): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return new Date(`${get("year")}-${get("month")}-${get("day")}T00:00:00.000Z`);
}

export async function generateSlotsForAllAgents(
  now: Date = new Date(),
): Promise<{ agents: number; slots: number }> {
  const configs = await db.agentPostingConfig.findMany({
    where: { isActive: true },
    select: { agentId: true, postsPerDay: true, timezone: true },
  });

  // Batched replacement for one getActivePlan round trip per agent — this
  // ran sequentially, every hourly tick, and getActivePlan is otherwise a
  // single findFirst per call (see src/lib/billing.ts). One findMany here
  // preserves its exact semantics: status ACTIVE AND endsAt > now, latest
  // endsAt first. NOTE: like the getActivePlan call it replaces, this uses
  // the real clock (`new Date()`), not this function's `now` parameter —
  // getActivePlan never threaded `now` through either, so agent selection
  // here is unchanged, only the number of round trips is.
  const planByAgentId = new Map<
    string,
    Prisma.SubscriptionGetPayload<{ include: { plan: true } }>["plan"]
  >();
  if (configs.length > 0) {
    const activeSubscriptions = await db.subscription.findMany({
      where: {
        agentId: { in: configs.map((config) => config.agentId) },
        status: "ACTIVE",
        endsAt: { gt: new Date() },
      },
      orderBy: { endsAt: "desc" },
      include: { plan: true },
    });
    for (const subscription of activeSubscriptions) {
      // Rows are globally sorted by endsAt desc, so the first one seen for a
      // given agentId already has that agent's latest endsAt — exactly the
      // row getActiveSubscription's per-agent orderBy + findFirst picked.
      if (!planByAgentId.has(subscription.agentId)) {
        planByAgentId.set(subscription.agentId, subscription.plan);
      }
    }
  }

  let slots = 0;
  let agents = 0;

  for (const config of configs) {
    const plan = planByAgentId.get(config.agentId);
    // No active subscription means no scheduled posting.
    if (!plan) continue;

    const count = Math.min(config.postsPerDay, plan.postsPerDay);
    if (count <= 0) continue;

    const localDate = localDateOf(now, config.timezone);
    // Check EXACTLY this local day's window. A wider band overlaps the
    // previous day's slots and silently skips generation every other day.
    const { start, end } = dayWindowUtc(localDate, config.timezone);
    const existing = await db.postingSlot.count({
      where: { agentId: config.agentId, scheduledAt: { gte: start, lt: end } },
    });
    if (existing > 0) continue;

    // Only future slots: an agent enabling their config mid-afternoon gets
    // fewer posts today rather than a burst of already-due slots firing at
    // once.
    // Seeded per (agent, day): two overlapping cron runs must propose the
    // SAME timestamps so skipDuplicates can collapse the second one.
    const picked = pickSlotsForDay(
      count,
      localDate,
      config.timezone,
      seededRandom(`${config.agentId}:${localDate.toISOString()}`),
    ).filter((slot) => slot.getTime() > now.getTime());
    if (picked.length === 0) continue;

    const created = await db.postingSlot.createMany({
      data: picked.map((scheduledAt) => ({ agentId: config.agentId, scheduledAt })),
      skipDuplicates: true,
    });
    slots += created.count;
    agents += 1;
  }

  logger.info("posting.generate_slots.run", { agents, slots });
  return { agents, slots };
}
