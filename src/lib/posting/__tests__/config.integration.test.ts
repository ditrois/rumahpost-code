import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { createTracker } from "@/lib/__tests__/helpers/db-fixtures";
import {
  savePostingConfigFor,
  type PostingConfigInput,
} from "@/lib/posting/config";

// savePostingConfigFor lives in a PLAIN module (no "use server"): it takes an
// arbitrary agentId and performs no authorisation of its own, so it must
// never be reachable except through the session-authenticated action in
// src/actions/posting-config.ts. Testing it directly here — with no
// next-auth/next-cache mocking required — is exactly what that split buys:
// this module has no framework entanglement left.

const tracker = createTracker();

afterEach(async () => {
  await db.agentPostingConfig.deleteMany({});
  await tracker.cleanup();
});

describe("savePostingConfigFor", () => {
  it("creates a config on first save", async () => {
    const agent = await tracker.createUser("AGENT");
    // savePostingConfigFor requires an active plan (getActivePlan), which
    // createUser alone does not attach — see db-fixtures.ts.
    await tracker.createActiveSubscription(agent.id, { postsPerDay: 3 });

    const result = await savePostingConfigFor(agent.id, {
      isActive: true,
      postsPerDay: 2,
      timezone: "Asia/Makassar",
      watermarkText: "rumahpost.com",
      hidePrice: false,
      audioCategory: null,
    });

    expect(result.ok).toBe(true);
    const saved = await db.agentPostingConfig.findUniqueOrThrow({
      where: { agentId: agent.id },
    });
    expect(saved.postsPerDay).toBe(2);
    expect(saved.timezone).toBe("Asia/Makassar");
  });

  it("clamps postsPerDay to the agent's plan limit", async () => {
    const agent = await tracker.createUser("AGENT");
    // A plan capped at 1 post/day so the clamp below is actually exercised.
    await tracker.createActiveSubscription(agent.id, { postsPerDay: 1 });

    // 10 stays under the schema's own sanity cap (max 50) but still exceeds
    // this plan's limit — 99 (the brief's original value) would be rejected
    // by z.number().max(50) before the clamp ever ran, which would make this
    // test pass for the wrong reason (validation failure, not clamping).
    await savePostingConfigFor(agent.id, {
      isActive: true,
      postsPerDay: 10,
      timezone: "Asia/Jakarta",
      watermarkText: null,
      hidePrice: false,
      audioCategory: null,
    });

    const saved = await db.agentPostingConfig.findUniqueOrThrow({
      where: { agentId: agent.id },
    });
    expect(saved.postsPerDay).toBe(1);
  });

  it("rejects an unknown timezone", async () => {
    const agent = await tracker.createUser("AGENT");
    const result = await savePostingConfigFor(agent.id, {
      isActive: true,
      postsPerDay: 1,
      // Deliberately outside the enum — cast past the literal-union type to
      // exercise the runtime zod rejection an arbitrary POST body would hit.
      timezone: "Mars/Olympus" as PostingConfigInput["timezone"],
      watermarkText: null,
      hidePrice: false,
      audioCategory: null,
    });

    expect(result.ok).toBe(false);
  });

  it("rejects saving without an active subscription", async () => {
    const agent = await tracker.createUser("AGENT");

    const result = await savePostingConfigFor(agent.id, {
      isActive: true,
      postsPerDay: 1,
      timezone: "Asia/Jakarta",
      watermarkText: null,
      hidePrice: false,
      audioCategory: null,
    });

    expect(result.ok).toBe(false);
  });

  it("updates an existing config rather than duplicating", async () => {
    const agent = await tracker.createUser("AGENT");
    await tracker.createActiveSubscription(agent.id, { postsPerDay: 3 });
    const input: PostingConfigInput = {
      isActive: true,
      postsPerDay: 1,
      timezone: "Asia/Jakarta",
      watermarkText: null,
      hidePrice: false,
      audioCategory: null,
    };
    await savePostingConfigFor(agent.id, input);
    await savePostingConfigFor(agent.id, { ...input, hidePrice: true });

    expect(
      await db.agentPostingConfig.count({ where: { agentId: agent.id } }),
    ).toBe(1);
  });

  // CRITICAL: the agent's off-switch must stop today's remaining posts, not
  // just future generation. Without this cleanup, re-enabling the toggle (or
  // lowering postsPerDay) leaves stale unclaimed slots that
  // generate-slots.ts's idempotency pre-check treats as "already generated
  // for today" — so no fresh slots ever get created. Only unclaimed FUTURE
  // rows must go: claimed slots and past slots are history.
  it("deletes unclaimed future slots but keeps claimed and past slots", async () => {
    const agent = await tracker.createUser("AGENT");
    await tracker.createActiveSubscription(agent.id, { postsPerDay: 3 });

    const now = new Date("2026-08-05T03:00:00.000Z");
    const unclaimedFuture = await db.postingSlot.create({
      data: {
        agentId: agent.id,
        scheduledAt: new Date(now.getTime() + 3_600_000),
      },
    });
    const claimedFuture = await db.postingSlot.create({
      data: {
        agentId: agent.id,
        scheduledAt: new Date(now.getTime() + 7_200_000),
        claimedAt: now,
      },
    });
    const unclaimedPast = await db.postingSlot.create({
      data: {
        agentId: agent.id,
        scheduledAt: new Date(now.getTime() - 3_600_000),
      },
    });

    const result = await savePostingConfigFor(
      agent.id,
      {
        isActive: true,
        postsPerDay: 2,
        timezone: "Asia/Jakarta",
        watermarkText: null,
        hidePrice: false,
        audioCategory: null,
      },
      now,
    );

    expect(result.ok).toBe(true);
    expect(
      await db.postingSlot.findUnique({ where: { id: unclaimedFuture.id } }),
    ).toBeNull();
    expect(
      await db.postingSlot.findUnique({ where: { id: claimedFuture.id } }),
    ).not.toBeNull();
    expect(
      await db.postingSlot.findUnique({ where: { id: unclaimedPast.id } }),
    ).not.toBeNull();
  });
});
