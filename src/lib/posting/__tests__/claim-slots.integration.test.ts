import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import {
  createTracker,
  daysFromNow,
} from "@/lib/__tests__/helpers/db-fixtures";
import { claimDueSlots } from "@/lib/posting/claim-slots";
import { selectNextListing } from "@/lib/posting/listing-selector";

// Module-mocked so individual tests can force selectNextListing to reject —
// the real seam for testing per-slot error isolation in claimDueSlots. Every
// test still gets the REAL selection behaviour by default (wired up in
// beforeEach below), so pre-existing tests are unaffected.
vi.mock("@/lib/posting/listing-selector", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/posting/listing-selector")>();
  return { ...original, selectNextListing: vi.fn() };
});

const { selectNextListing: realSelectNextListing } = await vi.importActual<
  typeof import("@/lib/posting/listing-selector")
>("@/lib/posting/listing-selector");

const mockedSelectNextListing = vi.mocked(selectNextListing);

const tracker = createTracker();

beforeEach(() => {
  // Default: delegate to the real implementation. Tests that need a failure
  // override with mockRejectedValueOnce, which takes precedence only for
  // that one call.
  mockedSelectNextListing.mockImplementation(realSelectNextListing);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await db.postingSlot.deleteMany({});
  await db.autopostJob.deleteMany({});
  await tracker.cleanup();
});

const NOW = new Date("2026-08-05T03:00:00.000Z");
const DUE = new Date(NOW.getTime() - 60_000); // one minute ago

/**
 * Gives the agent an ACTIVE subscription so selectNextListing doesn't bail
 * out at the plan check (createUser alone gives no subscription — that
 * association is deliberately left to the caller, same convention as
 * listing-selector.integration.test.ts and autopost.integration.test.ts).
 */
async function givenActivePlan(agentId: string): Promise<void> {
  const plan = await tracker.createPlan();
  await db.subscription.create({
    data: {
      agentId,
      planId: plan.id,
      status: "ACTIVE",
      startsAt: new Date(),
      endsAt: daysFromNow(30),
    },
  });
}

describe("claimDueSlots", () => {
  it("ignores slots that are not due yet", async () => {
    const agent = await tracker.createUser("AGENT");
    await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: new Date(NOW.getTime() + 600_000) },
    });

    expect(await claimDueSlots(NOW)).toMatchObject({ claimed: 0 });
  });

  it("ignores slots older than the claim window", async () => {
    const agent = await tracker.createUser("AGENT");
    await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: new Date(NOW.getTime() - 60 * 60_000) },
    });

    expect(await claimDueSlots(NOW)).toMatchObject({ claimed: 0 });
  });

  // IMPORTANT 3: a skipped/late tick must not orphan a slot forever. The
  // 5-minute claim window used to equal the cron interval exactly, so any
  // tick that ran late or was skipped left the slot's scheduledAt below
  // every future tick's lower bound — unclaimable, forever. 20 minutes is
  // older than one tick interval but well inside the widened 30-minute
  // lookback.
  it("claims a slot that came due 20 minutes ago, older than one tick interval", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    await tracker.createPublishedListing(agent.id);
    await tracker.createConnectedChannel(agent.id);
    await tracker.createPostingConfig(agent.id);
    await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: new Date(NOW.getTime() - 20 * 60_000) },
    });

    expect(await claimDueSlots(NOW)).toMatchObject({ claimed: 1, enqueued: 1 });
  });

  // CRITICAL: the agent's off-switch must stop today's remaining posts, not
  // just future generation. claimDueSlots must consult
  // AgentPostingConfig.isActive at claim time — not only at slot-generation
  // time — so flipping the toggle off before a slot fires actually prevents
  // it from posting.
  it("does not claim a due slot when the agent's posting config is inactive", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    await tracker.createPublishedListing(agent.id);
    await tracker.createConnectedChannel(agent.id);
    await tracker.createPostingConfig(agent.id, { isActive: false });
    await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: DUE },
    });

    expect(await claimDueSlots(NOW)).toMatchObject({ claimed: 0 });
  });

  it("claims a due slot and creates a SCHEDULED job", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    await tracker.createPublishedListing(agent.id);
    await tracker.createConnectedChannel(agent.id);
    await tracker.createPostingConfig(agent.id);
    const slot = await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: DUE },
    });

    const result = await claimDueSlots(NOW);
    expect(result).toMatchObject({ claimed: 1, enqueued: 1 });

    const reloaded = await db.postingSlot.findUniqueOrThrow({ where: { id: slot.id } });
    expect(reloaded.claimedAt).not.toBeNull();
    expect(reloaded.autopostJobId).not.toBeNull();

    const job = await db.autopostJob.findUniqueOrThrow({
      where: { id: reloaded.autopostJobId! },
    });
    expect(job.trigger).toBe("SCHEDULED");
  });

  it("records a skipReason when nothing is eligible", async () => {
    const agent = await tracker.createUser("AGENT");
    await tracker.createPostingConfig(agent.id);
    const slot = await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: DUE },
    });

    const result = await claimDueSlots(NOW);
    expect(result).toMatchObject({ claimed: 1, enqueued: 0, skipped: 1 });

    const reloaded = await db.postingSlot.findUniqueOrThrow({ where: { id: slot.id } });
    expect(reloaded.skipReason).toBe("NO_ELIGIBLE_LISTING");
    expect(reloaded.autopostJobId).toBeNull();
  });

  it("claims each slot exactly once under concurrency", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    await tracker.createPublishedListing(agent.id);
    await tracker.createConnectedChannel(agent.id);
    await tracker.createPostingConfig(agent.id);
    await db.postingSlot.create({ data: { agentId: agent.id, scheduledAt: DUE } });

    // A plain Promise.all([claimDueSlots(NOW), claimDueSlots(NOW)]) is flaky:
    // whichever call's findMany+updateMany round-trip happens to finish
    // first can complete its ENTIRE claim before the second call's findMany
    // even runs, so the second never sees the slot as a candidate at all —
    // the conditional-updateMany race never actually gets exercised. Force a
    // real race instead: hold every updateMany call at a barrier until both
    // concurrent claimDueSlots invocations have reached it, then release
    // both together so the conditional update genuinely contends in
    // Postgres, and exactly one of them can see count === 1.
    const originalUpdateMany = db.postingSlot.updateMany.bind(db.postingSlot);
    let arrivals = 0;
    let release!: () => void;
    const bothArrived = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(db.postingSlot, "updateMany").mockImplementation(((
      ...args: Parameters<typeof originalUpdateMany>
    ) => {
      arrivals += 1;
      if (arrivals >= 2) release();
      return bothArrived.then(() => originalUpdateMany(...args));
    }) as unknown as typeof originalUpdateMany);

    const [a, b] = await Promise.all([claimDueSlots(NOW), claimDueSlots(NOW)]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(await db.autopostJob.count()).toBe(1);
  });

  it("does not reclaim an already-claimed slot", async () => {
    const agent = await tracker.createUser("AGENT");
    await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: DUE, claimedAt: new Date() },
    });

    expect(await claimDueSlots(NOW)).toMatchObject({ claimed: 0 });
  });

  it("does not strand a slot when selectNextListing throws", async () => {
    const agent = await tracker.createUser("AGENT");
    await tracker.createPostingConfig(agent.id);
    const slot = await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: DUE },
    });

    mockedSelectNextListing.mockRejectedValueOnce(new Error("boom"));

    const result = await claimDueSlots(NOW);
    expect(result).toMatchObject({ claimed: 1, enqueued: 0, skipped: 1 });

    const reloaded = await db.postingSlot.findUniqueOrThrow({
      where: { id: slot.id },
    });
    expect(reloaded.claimedAt).not.toBeNull();
    expect(reloaded.skipReason).toBe("CLAIM_PROCESSING_ERROR");
    expect(reloaded.autopostJobId).toBeNull();
  });

  it("still processes the next slot when an earlier one throws", async () => {
    const failingAgent = await tracker.createUser("AGENT");
    const okAgent = await tracker.createUser("AGENT");
    await tracker.createPostingConfig(failingAgent.id);
    await givenActivePlan(okAgent.id);
    await tracker.createPublishedListing(okAgent.id);
    await tracker.createConnectedChannel(okAgent.id);
    await tracker.createPostingConfig(okAgent.id);

    // Earlier scheduledAt so the failing slot is processed first — order
    // matters, since claimDueSlots processes due slots ascending by time.
    await db.postingSlot.create({
      data: { agentId: failingAgent.id, scheduledAt: new Date(DUE.getTime() - 1000) },
    });
    const okSlot = await db.postingSlot.create({
      data: { agentId: okAgent.id, scheduledAt: DUE },
    });

    mockedSelectNextListing.mockRejectedValueOnce(new Error("boom"));

    const result = await claimDueSlots(NOW);
    expect(result).toMatchObject({ claimed: 2, enqueued: 1, skipped: 1 });

    const reloadedOk = await db.postingSlot.findUniqueOrThrow({
      where: { id: okSlot.id },
    });
    expect(reloadedOk.autopostJobId).not.toBeNull();
  });
});
