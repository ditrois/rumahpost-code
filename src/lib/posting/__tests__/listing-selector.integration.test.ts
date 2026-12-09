import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import {
  createTracker,
  daysFromNow,
} from "@/lib/__tests__/helpers/db-fixtures";
import { selectNextListing } from "@/lib/posting/listing-selector";

const tracker = createTracker();

afterEach(async () => {
  await db.autopostJob.deleteMany({});
  await tracker.cleanup();
});

const NOW = new Date("2026-08-05T03:00:00.000Z");

/**
 * Gives the agent an ACTIVE subscription so selectNextListing doesn't bail
 * out at the plan check (createUser alone gives no subscription — that
 * association is deliberately left to the caller, same as in
 * autopost.integration.test.ts's createPipelineFixture).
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

/** A completed scheduled job, `daysAgo` in the past. */
async function recordPost(
  agentId: string,
  listingId: string,
  daysAgo: number,
): Promise<void> {
  await db.autopostJob.create({
    data: {
      agentId,
      listingId,
      trigger: "SCHEDULED",
      status: "COMPLETED",
      createdAt: new Date(NOW.getTime() - daysAgo * 24 * 60 * 60_000),
    },
  });
}

/** A job still on its way to Zernio — not delivered, not dead. */
async function recordInFlight(
  agentId: string,
  listingId: string,
  status: "PENDING" | "RENDERING" | "SENDING" | "RETRYING",
): Promise<void> {
  await db.autopostJob.create({
    data: {
      agentId,
      listingId,
      trigger: "SCHEDULED",
      status,
      createdAt: new Date(NOW.getTime() - 60_000),
    },
  });
}

describe("selectNextListing", () => {
  it("returns null when the agent has no published listings", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);

    expect(await selectNextListing(agent.id, NOW)).toBeNull();
  });

  it("returns null when the agent has no active subscription", async () => {
    const agent = await tracker.createUser("AGENT");
    await tracker.createPublishedListing(agent.id);

    expect(await selectNextListing(agent.id, NOW)).toBeNull();
  });

  it("prefers a listing never posted before", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const posted = await tracker.createPublishedListing(agent.id);
    const fresh = await tracker.createPublishedListing(agent.id);
    await recordPost(agent.id, posted.id, 3);

    expect(await selectNextListing(agent.id, NOW)).toBe(fresh.id);
  });

  it("falls back to the oldest-posted listing when all have been posted", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const older = await tracker.createPublishedListing(agent.id);
    const newer = await tracker.createPublishedListing(agent.id);
    await recordPost(agent.id, older.id, 5);
    await recordPost(agent.id, newer.id, 1);

    expect(await selectNextListing(agent.id, NOW)).toBe(older.id);
  });

  it("can reuse a listing posted earlier in the same week", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const listing = await tracker.createPublishedListing(agent.id);
    await recordPost(agent.id, listing.id, 2);

    expect(await selectNextListing(agent.id, NOW)).toBe(listing.id);
  });

  it("uses full posting history when choosing the oldest listing", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const oldest = await tracker.createPublishedListing(agent.id);
    const newer = await tracker.createPublishedListing(agent.id);
    await recordPost(agent.id, oldest.id, 30);
    await recordPost(agent.id, newer.id, 10);

    expect(await selectNextListing(agent.id, NOW)).toBe(oldest.id);
  });

  it("treats a listing with only failed jobs as never posted", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const failed = await tracker.createPublishedListing(agent.id);
    const posted = await tracker.createPublishedListing(agent.id);
    await db.autopostJob.create({
      data: {
        agentId: agent.id,
        listingId: failed.id,
        trigger: "SCHEDULED",
        status: "FAILED",
        createdAt: new Date(NOW.getTime() - 60_000),
      },
    });
    await recordPost(agent.id, posted.id, 1);

    expect(await selectNextListing(agent.id, NOW)).toBe(failed.id);
  });

  it("pins the never-posted tiebreak to an injected random source", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    // Both listings are never-posted, so the choice comes down entirely to
    // the tiebreak between the two `eligible` positions (index 0 or 1).
    await tracker.createPublishedListing(agent.id);
    await tracker.createPublishedListing(agent.id);

    // random() == 0 must deterministically pick index 0, and a value near 1
    // must deterministically pick index 1 (clamped, since Math.random never
    // actually returns 1) — repeatable across calls, unlike Math.random.
    const low = await selectNextListing(agent.id, NOW, () => 0);
    const lowAgain = await selectNextListing(agent.id, NOW, () => 0);
    const high = await selectNextListing(agent.id, NOW, () => 0.999999);

    expect(low).toBe(lowAgain);
    expect(high).not.toBe(low);
  });

  it.each(["PENDING", "RENDERING", "SENDING", "RETRYING"] as const)(
    "rotates away from a listing with an in-flight %s job when possible",
    async (status) => {
      const agent = await tracker.createUser("AGENT");
      await givenActivePlan(agent.id);
      const inFlight = await tracker.createPublishedListing(agent.id);
      const available = await tracker.createPublishedListing(agent.id);
      await recordInFlight(agent.id, inFlight.id, status);
      await recordPost(agent.id, available.id, 1);

      expect(await selectNextListing(agent.id, NOW)).toBe(available.id);
    },
  );

  it("never returns another agent's listing", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const other = await tracker.createUser("AGENT");
    await givenActivePlan(other.id);
    await tracker.createPublishedListing(other.id);

    expect(await selectNextListing(agent.id, NOW)).toBeNull();
  });
});

describe("once per listing per day", () => {
  /** A post at a specific instant, so day boundaries can be exercised. */
  async function recordPostAt(
    agentId: string,
    listingId: string,
    createdAt: Date,
    status: "COMPLETED" | "FAILED" = "COMPLETED",
  ): Promise<void> {
    await db.autopostJob.create({
      data: { agentId, listingId, trigger: "SCHEDULED", status, createdAt },
    });
  }

  it("skips the slot rather than posting the only listing twice", async () => {
    // The whole point: a plan allowing several posts a day must not send the
    // same property out repeatedly to an agent with one listing.
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const listing = await tracker.createPublishedListing(agent.id);

    await recordPostAt(agent.id, listing.id, NOW);

    expect(await selectNextListing(agent.id, NOW)).toBeNull();
  });

  it("moves to the next listing instead of repeating one", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const first = await tracker.createPublishedListing(agent.id);
    const second = await tracker.createPublishedListing(agent.id);

    await recordPostAt(agent.id, first.id, NOW);

    expect(await selectNextListing(agent.id, NOW)).toBe(second.id);
  });

  it("frees a listing again the next local day", async () => {
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const listing = await tracker.createPublishedListing(agent.id);

    await recordPostAt(agent.id, listing.id, NOW);
    expect(await selectNextListing(agent.id, NOW)).toBeNull();

    const tomorrow = new Date(NOW.getTime() + 24 * 60 * 60_000);
    expect(await selectNextListing(agent.id, tomorrow)).toBe(listing.id);
  });

  it("counts the AGENT's local day, not the UTC one", async () => {
    // 2026-08-05T18:00Z is already 2026-08-06 01:00 in WIB (UTC+7). A post
    // made then belongs to the 6th locally; treating it as the 5th would let
    // the same listing go out twice on the 6th.
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    await db.agentPostingConfig.create({
      data: { agentId: agent.id, timezone: "Asia/Jakarta" },
    });
    const listing = await tracker.createPublishedListing(agent.id);

    const lateUtcEarlyLocal = new Date("2026-08-05T18:00:00.000Z");
    await recordPostAt(agent.id, listing.id, lateUtcEarlyLocal);

    // Later that same LOCAL day (6th), still blocked.
    const sameLocalDay = new Date("2026-08-06T05:00:00.000Z"); // 12:00 WIB
    expect(await selectNextListing(agent.id, sameLocalDay)).toBeNull();
  });

  it("does not let a FAILED job consume the listing's turn", async () => {
    // It never reached a platform, so the listing has not actually been
    // posted today.
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const listing = await tracker.createPublishedListing(agent.id);

    await recordPostAt(agent.id, listing.id, NOW, "FAILED");

    expect(await selectNextListing(agent.id, NOW)).toBe(listing.id);
  });

  it("blocks a listing posted MANUALLY earlier the same day", async () => {
    // A reshare is still a post the audience saw.
    const agent = await tracker.createUser("AGENT");
    await givenActivePlan(agent.id);
    const listing = await tracker.createPublishedListing(agent.id);
    await db.autopostJob.create({
      data: {
        agentId: agent.id,
        listingId: listing.id,
        trigger: "MANUAL",
        status: "COMPLETED",
        createdAt: NOW,
      },
    });

    expect(await selectNextListing(agent.id, NOW)).toBeNull();
  });
});
