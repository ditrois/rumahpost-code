import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { createTracker, uniqueSuffix } from "@/lib/__tests__/helpers/db-fixtures";
import { savePlatformFormatsFor } from "@/lib/posting/platform-format";

const tracker = createTracker();

afterEach(async () => {
  await tracker.cleanup();
});

async function connect(agentId: string, platform: "THREADS" | "YOUTUBE" | "INSTAGRAM") {
  return db.socialAccount.create({
    data: {
      agentId,
      platform,
      zernioAccountId: `zacc-${uniqueSuffix()}`,
      displayName: `${platform} test`,
      status: "CONNECTED",
    },
  });
}

async function storedFor(agentId: string) {
  const rows = await db.agentPlatformFormat.findMany({
    where: { agentId },
    select: { platform: true, mediaFormat: true, overlayTemplate: true },
    orderBy: { platform: "asc" },
  });
  return rows;
}

describe("savePlatformFormatsFor", () => {
  it("persists a choice and survives a reload", async () => {
    const agent = await tracker.createUser("AGENT");
    await connect(agent.id, "THREADS");

    const result = await savePlatformFormatsFor(agent.id, {
      formats: [
        { platform: "THREADS", mediaFormat: "IMAGE", overlayTemplate: "MINIMAL" },
      ],
    });

    expect(result).toEqual({ ok: true });
    expect(await storedFor(agent.id)).toEqual([
      { platform: "THREADS", mediaFormat: "IMAGE", overlayTemplate: "MINIMAL" },
    ]);
  });

  it("updates an existing row rather than creating a second", async () => {
    const agent = await tracker.createUser("AGENT");
    await connect(agent.id, "THREADS");

    await savePlatformFormatsFor(agent.id, {
      formats: [
        { platform: "THREADS", mediaFormat: "IMAGE", overlayTemplate: "MINIMAL" },
      ],
    });
    await savePlatformFormatsFor(agent.id, {
      formats: [
        {
          platform: "THREADS",
          mediaFormat: "IMAGE",
          overlayTemplate: "DETAIL_PROPERTI",
        },
      ],
    });

    expect(await storedFor(agent.id)).toEqual([
      {
        platform: "THREADS",
        mediaFormat: "IMAGE",
        overlayTemplate: "DETAIL_PROPERTI",
      },
    ]);
  });

  it("stores VIDEO for YouTube however the request was built", async () => {
    // The form disables the choice, so an IMAGE here is stale or forged.
    // Coerced rather than rejected: there is no action the agent could take
    // on an error, and the only valid value is unambiguous.
    const agent = await tracker.createUser("AGENT");
    await connect(agent.id, "YOUTUBE");

    await savePlatformFormatsFor(agent.id, {
      formats: [
        { platform: "YOUTUBE", mediaFormat: "IMAGE", overlayTemplate: "MINIMAL" },
      ],
    });

    expect(await storedFor(agent.id)).toEqual([
      { platform: "YOUTUBE", mediaFormat: "VIDEO", overlayTemplate: "NONE" },
    ]);
  });

  it("clears a template when the format is video", async () => {
    // A leftover template would otherwise split one video group into two and
    // issue duplicate posts.
    const agent = await tracker.createUser("AGENT");
    await connect(agent.id, "THREADS");

    await savePlatformFormatsFor(agent.id, {
      formats: [
        { platform: "THREADS", mediaFormat: "VIDEO", overlayTemplate: "MINIMAL" },
      ],
    });

    expect(await storedFor(agent.id)).toEqual([
      { platform: "THREADS", mediaFormat: "VIDEO", overlayTemplate: "NONE" },
    ]);
  });

  it("ignores a platform the agent has not connected", async () => {
    // A stale form must not create rows for a channel that was disconnected
    // in another tab.
    const agent = await tracker.createUser("AGENT");
    await connect(agent.id, "THREADS");

    await savePlatformFormatsFor(agent.id, {
      formats: [
        { platform: "THREADS", mediaFormat: "IMAGE", overlayTemplate: "NONE" },
        { platform: "INSTAGRAM", mediaFormat: "IMAGE", overlayTemplate: "MINIMAL" },
      ],
    });

    expect(await storedFor(agent.id)).toEqual([
      { platform: "THREADS", mediaFormat: "IMAGE", overlayTemplate: "NONE" },
    ]);
  });

  it("rejects an unrecognised template without writing anything", async () => {
    const agent = await tracker.createUser("AGENT");
    await connect(agent.id, "THREADS");

    const result = await savePlatformFormatsFor(agent.id, {
      formats: [
        {
          platform: "THREADS",
          mediaFormat: "IMAGE",
          // Deliberately invalid — the action is the trust boundary.
          overlayTemplate: "NEON_GLOW" as never,
        },
      ],
    });

    expect(result.ok).toBe(false);
    expect(await storedFor(agent.id)).toEqual([]);
  });
});
