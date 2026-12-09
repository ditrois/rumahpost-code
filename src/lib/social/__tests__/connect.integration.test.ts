import { randomUUID } from "node:crypto";

import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/lib/db";
import {
  createTracker,
  daysFromNow,
  uniqueSuffix,
} from "@/lib/__tests__/helpers/db-fixtures";
import { completeSocialConnect } from "@/lib/social/connect";

const ZERNIO_BASE = "https://zernio.com/api/v1";

const server = setupServer();
const tracker = createTracker();

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

beforeEach(() => {
  vi.stubEnv("ZERNIO_API_KEY", "test-api-key");
  vi.stubEnv("ZERNIO_API_BASE_URL", ZERNIO_BASE);
});

afterEach(async () => {
  server.resetHandlers();
  vi.unstubAllEnvs();
  await tracker.cleanup();
});

/** Agent with Zernio profile, a 1-channel plan and a CONNECTED Instagram. */
async function createAgentAtCap() {
  const agent = await tracker.createUser("AGENT");
  const plan = await tracker.createPlan({ maxChannels: 1 });
  await db.subscription.create({
    data: {
      agentId: agent.id,
      planId: plan.id,
      status: "ACTIVE",
      startsAt: new Date(),
      endsAt: daysFromNow(30),
    },
  });
  const profileId = `zp-${randomUUID()}`;
  await db.agentProfile.create({
    data: {
      userId: agent.id,
      slug: `agen-cap-${uniqueSuffix()}`,
      whatsappPhone: "6281234567890",
      zernioProfileId: profileId,
    },
  });
  const instagram = await db.socialAccount.create({
    data: {
      agentId: agent.id,
      zernioAccountId: `zacc-instagram-${randomUUID()}`,
      platform: "INSTAGRAM",
      displayName: "agen-ig",
      status: "CONNECTED",
    },
  });
  return { agent, plan, profileId, instagram };
}

function mockZernio(input: {
  profileId: string;
  accounts: { _id: string; platform: string; username: string }[];
  disconnectStatus?: number;
}) {
  const disconnectedIds: string[] = [];
  server.use(
    http.get(`${ZERNIO_BASE}/accounts`, ({ request }) => {
      const url = new URL(request.url);
      expect(url.searchParams.get("profileId")).toBe(input.profileId);
      // Real shape: { accounts, hasAnalyticsAccess } envelope with
      // SocialAccount fields.
      return HttpResponse.json({
        accounts: input.accounts.map((account) => ({
          ...account,
          profileId: input.profileId,
          isActive: true,
          profilePicture: null,
        })),
        hasAnalyticsAccess: true,
      });
    }),
    http.delete(`${ZERNIO_BASE}/accounts/:accountId`, ({ params }) => {
      disconnectedIds.push(String(params.accountId));
      if (input.disconnectStatus && input.disconnectStatus >= 400) {
        return HttpResponse.json(
          { message: "boom" },
          { status: input.disconnectStatus },
        );
      }
      return HttpResponse.json({
        message: "Account disconnected successfully",
      });
    }),
  );
  return disconnectedIds;
}

describe("completeSocialConnect — channel cap re-check (P5a carry-over)", () => {
  it("rejects a NEW platform at cap: no row, Zernio account disconnected", async () => {
    const { agent, profileId } = await createAgentAtCap();
    const newAccountId = `zacc-tiktok-${randomUUID()}`;
    const disconnected = mockZernio({
      profileId,
      accounts: [
        { _id: newAccountId, platform: "tiktok", username: "agen-tt" },
      ],
    });

    const result = await completeSocialConnect({
      profileId,
      accountId: newAccountId,
    });

    expect(result).toEqual({ ok: false, errorCode: "channel_cap" });
    // The excess channel would bill us at Zernio — must be disconnected.
    expect(disconnected).toEqual([newAccountId]);
    expect(
      await db.socialAccount.findUnique({
        where: { agentId_platform: { agentId: agent.id, platform: "TIKTOK" } },
      }),
    ).toBeNull();
  });

  it("still returns channel_cap when the Zernio disconnect itself fails", async () => {
    const { agent, profileId } = await createAgentAtCap();
    const newAccountId = `zacc-twitter-${randomUUID()}`;
    const disconnected = mockZernio({
      profileId,
      accounts: [
        { _id: newAccountId, platform: "twitter", username: "agen-x" },
      ],
      disconnectStatus: 500,
    });

    const result = await completeSocialConnect({
      profileId,
      accountId: newAccountId,
    });

    expect(result).toEqual({ ok: false, errorCode: "channel_cap" });
    expect(disconnected).toEqual([newAccountId]);
    expect(
      await db.socialAccount.count({
        where: { agentId: agent.id, platform: "TWITTER" },
      }),
    ).toBe(0);
  });

  it("allows RE-connecting an already CONNECTED platform at cap", async () => {
    const { profileId, instagram } = await createAgentAtCap();
    const refreshedAccountId = `zacc-instagram-${randomUUID()}`;
    const disconnected = mockZernio({
      profileId,
      accounts: [
        {
          _id: refreshedAccountId,
          platform: "instagram",
          username: "agen-ig-baru",
        },
      ],
    });

    const result = await completeSocialConnect({
      profileId,
      accountId: refreshedAccountId,
    });

    expect(result).toEqual({ ok: true, platform: "instagram" });
    expect(disconnected).toEqual([]);
    const updated = await db.socialAccount.findUniqueOrThrow({
      where: { id: instagram.id },
    });
    expect(updated.zernioAccountId).toBe(refreshedAccountId);
    expect(updated.status).toBe("CONNECTED");
  });

  it("counts re-connecting a DISCONNECTED platform against the cap", async () => {
    const { agent, profileId } = await createAgentAtCap();
    // A soft-disconnected TikTok row exists; bringing it back would make 2
    // connected channels on a 1-channel plan.
    await db.socialAccount.create({
      data: {
        agentId: agent.id,
        zernioAccountId: `zacc-tiktok-${randomUUID()}`,
        platform: "TIKTOK",
        displayName: "agen-tt",
        status: "DISCONNECTED",
        disconnectedAt: new Date(),
      },
    });
    const newAccountId = `zacc-tiktok-${randomUUID()}`;
    const disconnected = mockZernio({
      profileId,
      accounts: [
        { _id: newAccountId, platform: "tiktok", username: "agen-tt" },
      ],
    });

    const result = await completeSocialConnect({
      profileId,
      accountId: newAccountId,
    });

    expect(result).toEqual({ ok: false, errorCode: "channel_cap" });
    expect(disconnected).toEqual([newAccountId]);
    const row = await db.socialAccount.findUniqueOrThrow({
      where: { agentId_platform: { agentId: agent.id, platform: "TIKTOK" } },
    });
    expect(row.status).toBe("DISCONNECTED");
  });
});
