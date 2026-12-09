import { createHmac, randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Delegating mock: every test runs the REAL handler, but individual tests can
// inject a one-shot failure to exercise the 500-then-retry path.
vi.mock("@/lib/social/webhook-handlers", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/social/webhook-handlers")>();
  return {
    ...original,
    handleWebhookEvent: vi.fn(original.handleWebhookEvent),
  };
});

import { db } from "@/lib/db";
import { createTracker } from "@/lib/__tests__/helpers/db-fixtures";
import { handleWebhookEvent } from "@/lib/social/webhook-handlers";

import { POST } from "../route";

const mockedHandleWebhookEvent = vi.mocked(handleWebhookEvent);

const SECRET = "integration-test-webhook-secret";

const tracker = createTracker();
const webhookEventIds: string[] = [];

beforeEach(() => {
  vi.stubEnv("ZERNIO_WEBHOOK_SECRET", SECRET);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await db.webhookEvent.deleteMany({ where: { id: { in: webhookEventIds } } });
  webhookEventIds.length = 0;
  await tracker.cleanup();
});

/** Signs rawBody with the REAL HMAC-SHA256 hex the route must verify. */
function sign(rawBody: string, secret = SECRET): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

function webhookRequest(rawBody: string, signature: string | null): Request {
  return new Request("http://localhost:3000/api/webhooks/zernio", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(signature !== null ? { "x-zernio-signature": signature } : {}),
    },
    body: rawBody,
  });
}

function makeEvent(event: string, data: Record<string, unknown>) {
  const id = randomUUID();
  webhookEventIds.push(id);
  return {
    id,
    event,
    timestamp: new Date().toISOString(),
    ...data,
  };
}

/** Real-shaped account.disconnected payload (spec nests under `account`). */
function makeAccountDisconnectedEvent(accountId: string) {
  return makeEvent("account.disconnected", {
    account: {
      accountId,
      profileId: `zp-${randomUUID()}`,
      platform: "instagram",
      username: "agen-ig",
      disconnectionType: "unintentional",
      reason: "Token expired",
    },
  });
}

type PlatformResult = {
  platform: string;
  status: string;
  accountId: string;
  publishedUrl?: string;
  error?: string;
};

/** Real-shaped post.* payload (spec nests under `post` with platforms[]). */
function makePostEvent(
  event: string,
  postId: string,
  platforms: PlatformResult[],
) {
  return makeEvent(event, {
    post: {
      id: postId,
      content: "Rumah dijual di Jakarta",
      status: event.replace("post.", ""),
      scheduledFor: new Date().toISOString(),
      platforms,
    },
  });
}

async function createConnectedAccount(
  agentId: string,
  platform: "INSTAGRAM" | "TIKTOK" = "INSTAGRAM",
) {
  return db.socialAccount.create({
    data: {
      agentId,
      zernioAccountId: `zacc-${randomUUID()}`,
      platform,
      displayName: `agen-${platform.toLowerCase()}`,
      status: "CONNECTED",
    },
  });
}

describe("POST /api/webhooks/zernio — signature", () => {
  it("accepts a correctly signed event, stores and marks it processed", async () => {
    const event = makePostEvent("post.published", "zpost-none", []);
    const rawBody = JSON.stringify(event);

    const response = await POST(webhookRequest(rawBody, sign(rawBody)));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });

    const stored = await db.webhookEvent.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(stored.event).toBe("post.published");
    expect(stored.payload).toEqual(event);
    expect(stored.processedAt).not.toBeNull();
  });

  it("rejects a tampered body with 401 and stores nothing", async () => {
    const event = makeAccountDisconnectedEvent("zacc-x");
    const rawBody = JSON.stringify(event);
    const tamperedBody = rawBody.replace("zacc-x", "zacc-y");

    const response = await POST(webhookRequest(tamperedBody, sign(rawBody)));

    expect(response.status).toBe(401);
    expect(await db.webhookEvent.findUnique({ where: { id: event.id } })).toBe(
      null,
    );
  });

  it("rejects a missing signature with 401", async () => {
    const rawBody = JSON.stringify(makePostEvent("post.published", "z", []));
    const response = await POST(webhookRequest(rawBody, null));
    expect(response.status).toBe(401);
  });
});

describe("POST /api/webhooks/zernio — dedupe", () => {
  it("processes an event id only once (second delivery is a no-op)", async () => {
    const agent = await tracker.createUser("AGENT");
    const account = await createConnectedAccount(agent.id);
    const event = makeAccountDisconnectedEvent(account.zernioAccountId);
    const rawBody = JSON.stringify(event);

    const first = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ status: "ok" });
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({
          where: { id: account.id },
        })
      ).status,
    ).toBe("DISCONNECTED");

    // Reconnect manually; a duplicate delivery must NOT disconnect again.
    await db.socialAccount.update({
      where: { id: account.id },
      data: { status: "CONNECTED", disconnectedAt: null },
    });

    const second = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ status: "duplicate" });
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({
          where: { id: account.id },
        })
      ).status,
    ).toBe("CONNECTED");
  });

  it("processes a retry of a delivery whose first processing failed (500)", async () => {
    const agent = await tracker.createUser("AGENT");
    const account = await createConnectedAccount(agent.id);
    const event = makeAccountDisconnectedEvent(account.zernioAccountId);
    const rawBody = JSON.stringify(event);

    // First delivery: the handler blows up AFTER the event row was stored —
    // Zernio gets a 500 and will retry the same event id.
    mockedHandleWebhookEvent.mockRejectedValueOnce(
      new Error("transient db failure"),
    );
    const first = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(first.status).toBe(500);
    const storedAfterFailure = await db.webhookEvent.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(storedAfterFailure.processedAt).toBeNull();
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })
      ).status,
    ).toBe("CONNECTED");

    // Zernio's retry hits the P2002 branch — it must PROCESS the event
    // (processedAt is null), not ACK it away as a duplicate.
    const retry = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ status: "ok" });
    expect(
      (
        await db.webhookEvent.findUniqueOrThrow({ where: { id: event.id } })
      ).processedAt,
    ).not.toBeNull();
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })
      ).status,
    ).toBe("DISCONNECTED");

    // A third delivery is now a plain duplicate: no work, no state change.
    await db.socialAccount.update({
      where: { id: account.id },
      data: { status: "CONNECTED", disconnectedAt: null },
    });
    const third = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(third.status).toBe(200);
    expect(await third.json()).toEqual({ status: "duplicate" });
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })
      ).status,
    ).toBe("CONNECTED");
  });
});

describe("POST /api/webhooks/zernio — account.disconnected", () => {
  it("flips only the matching SocialAccount to DISCONNECTED", async () => {
    const agent = await tracker.createUser("AGENT");
    const target = await createConnectedAccount(agent.id, "INSTAGRAM");
    const other = await createConnectedAccount(agent.id, "TIKTOK");

    const event = makeAccountDisconnectedEvent(target.zernioAccountId);
    const rawBody = JSON.stringify(event);
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(200);

    const updated = await db.socialAccount.findUniqueOrThrow({
      where: { id: target.id },
    });
    expect(updated.status).toBe("DISCONNECTED");
    expect(updated.disconnectedAt).not.toBeNull();

    const untouched = await db.socialAccount.findUniqueOrThrow({
      where: { id: other.id },
    });
    expect(untouched.status).toBe("CONNECTED");
    expect(untouched.disconnectedAt).toBeNull();
  });

  it("also accepts the legacy flat shape (top-level accountId)", async () => {
    const agent = await tracker.createUser("AGENT");
    const target = await createConnectedAccount(agent.id, "INSTAGRAM");

    const event = makeEvent("account.disconnected", {
      accountId: target.zernioAccountId,
    });
    const rawBody = JSON.stringify(event);
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(200);

    const updated = await db.socialAccount.findUniqueOrThrow({
      where: { id: target.id },
    });
    expect(updated.status).toBe("DISCONNECTED");
  });

  it("tolerates an unknown accountId (still 200 + processed)", async () => {
    const event = makeAccountDisconnectedEvent(
      `zacc-unknown-${randomUUID()}`,
    );
    const rawBody = JSON.stringify(event);
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });
});

describe("POST /api/webhooks/zernio — post results", () => {
  async function seedJobWithTwoAttempts() {
    // One shared post id across both attempts — the single-media-group case.
    const zernioPostId = `zpost-${randomUUID()}`;
    const agent = await tracker.createUser("AGENT");
    const wilayah = await tracker.createWilayah();
    const listing = await tracker.createListing(agent.id, wilayah, "PUBLISHED");
    const instagram = await createConnectedAccount(agent.id, "INSTAGRAM");
    const tiktok = await createConnectedAccount(agent.id, "TIKTOK");
    const job = await db.autopostJob.create({
      data: {
        listingId: listing.id,
        agentId: agent.id,
        trigger: "PUBLISH",
        status: "SENT",
        attempts: {
          create: [
            {
              socialAccountId: instagram.id,
              captionText: "Rumah dijual di Jakarta",
              status: "SENT",
              zernioPostId,
            },
            {
              socialAccountId: tiktok.id,
              captionText: "Rumah dijual di Jakarta #properti",
              status: "SENT",
              zernioPostId,
            },
          ],
        },
      },
    });
    return { job, instagram, tiktok, zernioPostId };
  }

  it("post.partial updates the two attempts differently and the job to PARTIAL", async () => {
    const { job, instagram, tiktok, zernioPostId } = await seedJobWithTwoAttempts();

    const event = makePostEvent("post.partial", zernioPostId, [
      {
        platform: "instagram",
        status: "published",
        accountId: instagram.zernioAccountId,
        publishedUrl: "https://instagram.com/p/abc123",
      },
      {
        platform: "tiktok",
        status: "failed",
        accountId: tiktok.zernioAccountId,
        error: "Video duration exceeds the platform limit",
      },
    ]);
    const rawBody = JSON.stringify(event);
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(200);

    const updatedJob = await db.autopostJob.findUniqueOrThrow({
      where: { id: job.id },
      include: { attempts: true },
    });
    expect(updatedJob.status).toBe("PARTIAL");
    expect(updatedJob.completedAt).not.toBeNull();

    const igAttempt = updatedJob.attempts.find(
      (attempt) => attempt.socialAccountId === instagram.id,
    )!;
    expect(igAttempt.status).toBe("POSTED");
    expect(igAttempt.platformPostUrl).toBe("https://instagram.com/p/abc123");
    expect(igAttempt.postedAt).not.toBeNull();
    expect(igAttempt.errorMessage).toBeNull();

    const ttAttempt = updatedJob.attempts.find(
      (attempt) => attempt.socialAccountId === tiktok.id,
    )!;
    expect(ttAttempt.status).toBe("FAILED");
    expect(ttAttempt.errorMessage).toBe(
      "Video duration exceeds the platform limit",
    );
    expect(ttAttempt.platformPostUrl).toBeNull();
    expect(ttAttempt.postedAt).toBeNull();
  });

  it("post.published completes the job and marks all attempts POSTED", async () => {
    const { job, instagram, tiktok, zernioPostId } = await seedJobWithTwoAttempts();

    const event = makePostEvent("post.published", zernioPostId, [
      {
        platform: "instagram",
        status: "published",
        accountId: instagram.zernioAccountId,
        publishedUrl: "https://instagram.com/p/xyz",
      },
      {
        platform: "tiktok",
        status: "published",
        accountId: tiktok.zernioAccountId,
      },
    ]);
    const rawBody = JSON.stringify(event);
    expect((await POST(webhookRequest(rawBody, sign(rawBody)))).status).toBe(
      200,
    );

    const updatedJob = await db.autopostJob.findUniqueOrThrow({
      where: { id: job.id },
      include: { attempts: true },
    });
    expect(updatedJob.status).toBe("COMPLETED");
    expect(updatedJob.completedAt).not.toBeNull();
    expect(updatedJob.attempts.map((a) => a.status)).toEqual([
      "POSTED",
      "POSTED",
    ]);
    const igAttempt = updatedJob.attempts.find(
      (attempt) => attempt.socialAccountId === instagram.id,
    )!;
    expect(igAttempt.platformPostUrl).toBe("https://instagram.com/p/xyz");
  });

  it("post.failed fails the job and its attempts with the platform error", async () => {
    const { job, instagram, tiktok, zernioPostId } = await seedJobWithTwoAttempts();

    const event = makePostEvent("post.failed", zernioPostId, [
      {
        platform: "instagram",
        status: "failed",
        accountId: instagram.zernioAccountId,
        error: "Zernio could not reach the platforms",
      },
      {
        platform: "tiktok",
        status: "failed",
        accountId: tiktok.zernioAccountId,
        error: "Zernio could not reach the platforms",
      },
    ]);
    const rawBody = JSON.stringify(event);
    expect((await POST(webhookRequest(rawBody, sign(rawBody)))).status).toBe(
      200,
    );

    const updatedJob = await db.autopostJob.findUniqueOrThrow({
      where: { id: job.id },
      include: { attempts: true },
    });
    expect(updatedJob.status).toBe("FAILED");
    expect(updatedJob.error).toBe("Zernio could not reach the platforms");
    expect(updatedJob.attempts.map((a) => a.status)).toEqual([
      "FAILED",
      "FAILED",
    ]);
  });

  it("also accepts the legacy flat shape (top-level postId/results)", async () => {
    const { job, instagram, tiktok, zernioPostId } = await seedJobWithTwoAttempts();

    const event = makeEvent("post.partial", {
      postId: zernioPostId,
      results: [
        {
          accountId: instagram.zernioAccountId,
          platform: "instagram",
          success: true,
          postUrl: "https://instagram.com/p/legacy",
        },
        {
          accountId: tiktok.zernioAccountId,
          platform: "tiktok",
          success: false,
          error: "Video duration exceeds the platform limit",
        },
      ],
    });
    const rawBody = JSON.stringify(event);
    expect((await POST(webhookRequest(rawBody, sign(rawBody)))).status).toBe(
      200,
    );

    const updatedJob = await db.autopostJob.findUniqueOrThrow({
      where: { id: job.id },
      include: { attempts: true },
    });
    expect(updatedJob.status).toBe("PARTIAL");
    const igAttempt = updatedJob.attempts.find(
      (attempt) => attempt.socialAccountId === instagram.id,
    )!;
    expect(igAttempt.status).toBe("POSTED");
    expect(igAttempt.platformPostUrl).toBe("https://instagram.com/p/legacy");
    const ttAttempt = updatedJob.attempts.find(
      (attempt) => attempt.socialAccountId === tiktok.id,
    )!;
    expect(ttAttempt.status).toBe("FAILED");
  });

  it("tolerates a post event whose job does not exist yet (P5a)", async () => {
    const event = makePostEvent(
      "post.published",
      `zpost-missing-${randomUUID()}`,
      [{ platform: "instagram", status: "published", accountId: "zacc-nope" }],
    );
    const rawBody = JSON.stringify(event);
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(
      (
        await db.webhookEvent.findUniqueOrThrow({ where: { id: event.id } })
      ).processedAt,
    ).not.toBeNull();
  });
});

describe("POST /api/webhooks/zernio — validation", () => {
  it("rejects invalid JSON with 400", async () => {
    const rawBody = "not-json{";
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(400);
  });

  it("rejects a payload without id/event with 400", async () => {
    const rawBody = JSON.stringify({ foo: "bar" });
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(400);
  });

  it("acknowledges unhandled event types with 200 (stored for later)", async () => {
    const event = makeEvent("account.token_refreshed", {
      accountId: "zacc-any",
    });
    const rawBody = JSON.stringify(event);
    const response = await POST(webhookRequest(rawBody, sign(rawBody)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });
});
