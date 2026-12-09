import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { createTracker, daysFromNow } from "@/lib/__tests__/helpers/db-fixtures";
import {
  POSTING_SLOT_RETENTION_DAYS,
  prunePostingSlots,
} from "@/lib/posting/prune-slots";

const tracker = createTracker();

afterEach(async () => {
  await db.postingSlot.deleteMany({});
  await tracker.cleanup();
});

describe("prunePostingSlots", () => {
  it("deletes slots older than the retention window", async () => {
    const agent = await tracker.createUser("AGENT");
    const old = await db.postingSlot.create({
      data: {
        agentId: agent.id,
        scheduledAt: daysFromNow(-(POSTING_SLOT_RETENTION_DAYS + 1)),
      },
    });

    const result = await prunePostingSlots();

    expect(result.deleted).toBe(1);
    expect(await db.postingSlot.findUnique({ where: { id: old.id } })).toBeNull();
  });

  it("keeps slots inside the retention window", async () => {
    const agent = await tracker.createUser("AGENT");
    const recent = await db.postingSlot.create({
      data: {
        agentId: agent.id,
        scheduledAt: daysFromNow(-(POSTING_SLOT_RETENTION_DAYS - 1)),
      },
    });
    const today = await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: new Date() },
    });

    const result = await prunePostingSlots();

    expect(result.deleted).toBe(0);
    expect(
      await db.postingSlot.findUnique({ where: { id: recent.id } }),
    ).not.toBeNull();
    expect(
      await db.postingSlot.findUnique({ where: { id: today.id } }),
    ).not.toBeNull();
  });

  it("only deletes the old rows, keeping the rest intact", async () => {
    const agent = await tracker.createUser("AGENT");
    await db.postingSlot.create({
      data: {
        agentId: agent.id,
        scheduledAt: daysFromNow(-(POSTING_SLOT_RETENTION_DAYS + 10)),
      },
    });
    const recent = await db.postingSlot.create({
      data: { agentId: agent.id, scheduledAt: daysFromNow(-1) },
    });

    const result = await prunePostingSlots();

    expect(result.deleted).toBe(1);
    expect(await db.postingSlot.count()).toBe(1);
    expect(
      await db.postingSlot.findUnique({ where: { id: recent.id } }),
    ).not.toBeNull();
  });
});
