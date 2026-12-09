import { afterEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { createTracker, daysFromNow } from "@/lib/__tests__/helpers/db-fixtures";
import { generateSlotsForAllAgents } from "@/lib/posting/generate-slots";

const tracker = createTracker();

afterEach(async () => {
  await db.postingSlot.deleteMany({});
  await db.agentPostingConfig.deleteMany({});
  await tracker.cleanup();
});

async function agentWithConfig(overrides: {
  postsPerDay?: number;
  isActive?: boolean;
  timezone?: string;
  expired?: boolean;
} = {}) {
  const agent = await tracker.createUser("AGENT");
  // generateSlotsForAllAgents skips agents with no active subscription, so the
  // plan's postsPerDay must cover (or exceed) the config's postsPerDay.
  const plan = await tracker.createPlan({
    postsPerDay: overrides.postsPerDay ?? 3,
  });
  await db.subscription.create({
    data: {
      agentId: agent.id,
      planId: plan.id,
      status: "ACTIVE",
      // status stays ACTIVE (as it would before the nightly sweep flips it)
      // but endsAt is already in the past when `expired` is set.
      startsAt: overrides.expired ? daysFromNow(-30) : new Date(),
      endsAt: overrides.expired ? daysFromNow(-1) : daysFromNow(30),
    },
  });
  await db.agentPostingConfig.create({
    data: {
      agentId: agent.id,
      isActive: overrides.isActive ?? true,
      postsPerDay: overrides.postsPerDay ?? 3,
      timezone: overrides.timezone ?? "Asia/Jakarta",
    },
  });
  return agent;
}

// 2026-08-05 00:30 Jakarta — before the 07:00 window, so a whole day fits.
const BEFORE_WINDOW = new Date("2026-08-04T17:30:00.000Z");

describe("generateSlotsForAllAgents", () => {
  it("creates postsPerDay slots for an active agent", async () => {
    const agent = await agentWithConfig({ postsPerDay: 3 });
    const result = await generateSlotsForAllAgents(BEFORE_WINDOW);

    expect(result.slots).toBe(3);
    const slots = await db.postingSlot.findMany({ where: { agentId: agent.id } });
    expect(slots).toHaveLength(3);
  });

  it("is idempotent — a second run creates nothing", async () => {
    await agentWithConfig({ postsPerDay: 3 });
    await generateSlotsForAllAgents(BEFORE_WINDOW);
    const second = await generateSlotsForAllAgents(BEFORE_WINDOW);

    expect(second.slots).toBe(0);
    expect(await db.postingSlot.count()).toBe(3);
  });

  it("skips agents whose config is inactive", async () => {
    await agentWithConfig({ isActive: false });
    const result = await generateSlotsForAllAgents(BEFORE_WINDOW);
    expect(result.slots).toBe(0);
  });

  it("never creates a slot in the past", async () => {
    // 20:00 Jakarta — most of the window has already gone.
    const lateInDay = new Date("2026-08-05T13:00:00.000Z");
    await agentWithConfig({ postsPerDay: 5 });
    await generateSlotsForAllAgents(lateInDay);

    const slots = await db.postingSlot.findMany({});
    expect(slots.length).toBeLessThan(5);
    for (const slot of slots) {
      expect(slot.scheduledAt.getTime()).toBeGreaterThan(lateInDay.getTime());
    }
  });

  it("leaves an agent with no future window left with no slots", async () => {
    // 23:00 Jakarta — the window closed at 22:00.
    const afterWindow = new Date("2026-08-05T16:00:00.000Z");
    await agentWithConfig({ postsPerDay: 3 });
    const result = await generateSlotsForAllAgents(afterWindow);
    expect(result.slots).toBe(0);
  });

  it("skips an agent whose subscription has expired (status ACTIVE, endsAt in the past)", async () => {
    // Mirrors a subscription the nightly sweep hasn't flipped to EXPIRED yet.
    await agentWithConfig({ postsPerDay: 3, expired: true });
    const result = await generateSlotsForAllAgents(BEFORE_WINDOW);

    expect(result.slots).toBe(0);
    expect(result.agents).toBe(0);
    expect(await db.postingSlot.count()).toBe(0);
  });

  it("creates slots on every consecutive local day, not every other day", async () => {
    // Regression test for the hand-fudged ±24h/+48h pre-check band, which
    // fully contained the previous day's slots and caused every other day
    // to be wrongly treated as already-generated.
    const agent = await agentWithConfig({ postsPerDay: 3 });
    const day1 = new Date("2026-08-04T17:30:00.000Z"); // 2026-08-05 00:30 Jakarta
    const day2 = new Date("2026-08-05T17:30:00.000Z"); // 2026-08-06 00:30 Jakarta
    const day3 = new Date("2026-08-06T17:30:00.000Z"); // 2026-08-07 00:30 Jakarta

    const r1 = await generateSlotsForAllAgents(day1);
    const r2 = await generateSlotsForAllAgents(day2);
    const r3 = await generateSlotsForAllAgents(day3);

    expect(r1.slots).toBe(3);
    expect(r2.slots).toBe(3);
    expect(r3.slots).toBe(3);
    expect(await db.postingSlot.count({ where: { agentId: agent.id } })).toBe(9);
  });

  it("looks up active plans in one batched query, not one per agent", async () => {
    // Regression test for the N+1: generateSlotsForAllAgents used to call
    // getActivePlan (-> subscription.findFirst) once per active agent,
    // sequentially, every hourly tick. With 3 agents that's 3 round trips;
    // the batched replacement must do it in one subscription.findMany
    // regardless of agent count, and must never fall back to findFirst.
    await agentWithConfig({ postsPerDay: 2 });
    await agentWithConfig({ postsPerDay: 2 });
    await agentWithConfig({ postsPerDay: 2 });

    const findManySpy = vi.spyOn(db.subscription, "findMany");
    const findFirstSpy = vi.spyOn(db.subscription, "findFirst");
    try {
      const result = await generateSlotsForAllAgents(BEFORE_WINDOW);

      expect(result.agents).toBe(3);
      expect(findFirstSpy).not.toHaveBeenCalled();
      expect(findManySpy).toHaveBeenCalledTimes(1);
    } finally {
      findManySpy.mockRestore();
      findFirstSpy.mockRestore();
    }
  });

  it("does not double a day's slots when two runs overlap", async () => {
    // Regression test: without a seeded random, two overlapping runs draw
    // different timestamps, so the (agentId, scheduledAt) unique index never
    // fires and both inserts succeed, doubling the day's slots.
    //
    // The pre-check/insert race window is normally narrow and its timing
    // depends on connection-pool warmth, so a plain Promise.all can pass by
    // accident even against the buggy code (the two calls happen to
    // serialise instead of interleaving). A barrier on the pre-check forces
    // both calls to observe "existing = 0" before either one inserts,
    // reproducing the race deterministically regardless of scheduling luck.
    // There's exactly one active agent/config in this test, so exactly two
    // `count` calls are expected — one per concurrent run.
    const agent = await agentWithConfig({ postsPerDay: 3 });
    const originalCount = db.postingSlot.count.bind(db.postingSlot);
    let arrivals = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });
    const countSpy = vi.spyOn(db.postingSlot, "count").mockImplementation(((
      ...args: Parameters<typeof originalCount>
    ) => {
      arrivals += 1;
      if (arrivals >= 2) releaseBarrier();
      return barrier.then(() => originalCount(...args));
    }) as typeof originalCount);

    try {
      const [r1, r2] = await Promise.all([
        generateSlotsForAllAgents(BEFORE_WINDOW),
        generateSlotsForAllAgents(BEFORE_WINDOW),
      ]);

      expect(r1.slots + r2.slots).toBe(3);
      expect(await originalCount({ where: { agentId: agent.id } })).toBe(3);
    } finally {
      countSpy.mockRestore();
    }
  });
});
