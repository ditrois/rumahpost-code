import { randomUUID } from "node:crypto";

import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  describe,
  it,
  expect,
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  vi,
  type MockedFunction,
} from "vitest";

vi.mock("@/lib/mailer", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import { db } from "@/lib/db";
import { sendEmail } from "@/lib/mailer";
import { runSubscriptionCron } from "@/lib/subscription-cron";

import { createTracker, daysFromNow } from "./helpers/db-fixtures";

// NOTE: the cron sweeps the whole database, which is the shared local one and
// may already hold rows this file did not create, so count assertions are
// lower bounds; per-row state and per-agent email assertions carry the exact
// expectations. (Integration files no longer run concurrently — see the
// "integration" project in vitest.config.ts — so rows belonging to another
// test file are no longer appearing and disappearing mid-sweep.)

const ZERNIO_BASE = "https://zernio.com/api/v1";

const mockedSendEmail = sendEmail as MockedFunction<typeof sendEmail>;
const tracker = createTracker();

// Step 4 (channel auto-disconnect) calls Zernio's DELETE /accounts/:id; the
// default handler records the ids and succeeds. Tests override per-id to
// simulate failures.
const zernioDeletedIds: string[] = [];
const server = setupServer(
  http.delete(`${ZERNIO_BASE}/accounts/:accountId`, ({ params }) => {
    zernioDeletedIds.push(String(params.accountId));
    return HttpResponse.json({ success: true });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

beforeEach(() => {
  vi.stubEnv("ZERNIO_API_BASE_URL", ZERNIO_BASE);
});

afterEach(async () => {
  server.resetHandlers();
  zernioDeletedIds.length = 0;
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  await tracker.cleanup();
});

const now = new Date();

function emailsTo(email: string) {
  return mockedSendEmail.mock.calls.filter((call) => call[0].to === email);
}

async function createSubscription(
  agentId: string,
  planId: string,
  status: "ACTIVE" | "EXPIRED",
  endsAt: Date,
) {
  return db.subscription.create({
    data: {
      agentId,
      planId,
      status,
      startsAt: daysFromNow(-30, endsAt),
      endsAt,
    },
  });
}

describe("runSubscriptionCron", () => {
  it("expires past-due ACTIVE subscriptions and emails once", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    const subscription = await createSubscription(
      agent.id,
      plan.id,
      "ACTIVE",
      daysFromNow(-1, now),
    );

    const counts = await runSubscriptionCron(now);
    expect(counts.expired).toBeGreaterThanOrEqual(1);
    expect(
      (await db.subscription.findUniqueOrThrow({ where: { id: subscription.id } }))
        .status,
    ).toBe("EXPIRED");
    expect(emailsTo(agent.email)).toHaveLength(1);
    expect(emailsTo(agent.email)[0][0].subject).toContain("berakhir");

    // Second run: already expired — no duplicate email for this agent.
    await runSubscriptionCron(now);
    expect(emailsTo(agent.email)).toHaveLength(1);
  });

  it("sends the H-7 reminder exactly once (idempotent via reminderSentH7At)", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    const subscription = await createSubscription(
      agent.id,
      plan.id,
      "ACTIVE",
      daysFromNow(6, now),
    );

    const counts = await runSubscriptionCron(now);
    expect(counts.remindedH7).toBeGreaterThanOrEqual(1);
    const updated = await db.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(updated.reminderSentH7At).not.toBeNull();
    expect(updated.reminderSentH1At).toBeNull();
    expect(updated.status).toBe("ACTIVE");

    await runSubscriptionCron(now);
    expect(emailsTo(agent.email)).toHaveLength(1);
    expect(emailsTo(agent.email)[0][0].subject).toContain("6 hari");
  });

  it("sends the H-1 reminder exactly once inside the last day", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    const subscription = await db.subscription.create({
      data: {
        agentId: agent.id,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: daysFromNow(-30, now),
        endsAt: daysFromNow(0.5, now),
        reminderSentH7At: daysFromNow(-6, now), // H-7 already handled
      },
    });

    const counts = await runSubscriptionCron(now);
    expect(counts.remindedH1).toBeGreaterThanOrEqual(1);
    expect(
      (await db.subscription.findUniqueOrThrow({ where: { id: subscription.id } }))
        .reminderSentH1At,
    ).not.toBeNull();

    await runSubscriptionCron(now);
    expect(emailsTo(agent.email)).toHaveLength(1);
    expect(emailsTo(agent.email)[0][0].subject).toContain("1 hari");
  });

  it("does not remind subscriptions far from expiry", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    const subscription = await createSubscription(
      agent.id,
      plan.id,
      "ACTIVE",
      daysFromNow(20, now),
    );

    await runSubscriptionCron(now);
    const untouched = await db.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(untouched.reminderSentH7At).toBeNull();
    expect(untouched.reminderSentH1At).toBeNull();
    expect(emailsTo(agent.email)).toHaveLength(0);
  });

  it("archives published listings 8 days after the last subscription ended", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-8, now));
    const wilayah = await tracker.createWilayah();
    const published1 = await tracker.createListing(agent.id, wilayah, "PUBLISHED");
    const published2 = await tracker.createListing(agent.id, wilayah, "PUBLISHED");
    const draft = await tracker.createListing(agent.id, wilayah, "DRAFT");

    const counts = await runSubscriptionCron(now);
    expect(counts.archivedListings).toBeGreaterThanOrEqual(2);

    for (const id of [published1.id, published2.id]) {
      expect(
        (await db.listing.findUniqueOrThrow({ where: { id } })).status,
      ).toBe("ARCHIVED");
    }
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: draft.id } })).status,
    ).toBe("DRAFT");

    // One "listings archived" email despite two listings.
    expect(emailsTo(agent.email)).toHaveLength(1);
    expect(emailsTo(agent.email)[0][0].subject).toContain("diturunkan");
  });

  it("leaves listings alone while still inside the 7-day grace window", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-6, now));
    const wilayah = await tracker.createWilayah();
    const published = await tracker.createListing(agent.id, wilayah, "PUBLISHED");

    await runSubscriptionCron(now);
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: published.id } }))
        .status,
    ).toBe("PUBLISHED");
    expect(emailsTo(agent.email)).toHaveLength(0);
  });

  it("keeps listings when the agent renewed (has another ACTIVE subscription)", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-20, now));
    await createSubscription(agent.id, plan.id, "ACTIVE", daysFromNow(15, now));
    const wilayah = await tracker.createWilayah();
    const published = await tracker.createListing(agent.id, wilayah, "PUBLISHED");

    await runSubscriptionCron(now);
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: published.id } }))
        .status,
    ).toBe("PUBLISHED");
    expect(emailsTo(agent.email)).toHaveLength(0);
  });
});

describe("runSubscriptionCron — channel auto-disconnect (1-day grace)", () => {
  async function createConnectedAccount(agentId: string) {
    return db.socialAccount.create({
      data: {
        agentId,
        zernioAccountId: `zacc-cron-${randomUUID()}`,
        platform: "INSTAGRAM",
        displayName: "agen-cron-ig",
        status: "CONNECTED",
      },
    });
  }

  it("disconnects all channels of an agent expired for 2 days (Zernio + local + audit)", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-2, now));
    const instagram = await createConnectedAccount(agent.id);
    const tiktok = await db.socialAccount.create({
      data: {
        agentId: agent.id,
        zernioAccountId: `zacc-cron-${randomUUID()}`,
        platform: "TIKTOK",
        displayName: "agen-cron-tt",
        status: "CONNECTED",
      },
    });

    const counts = await runSubscriptionCron(now);
    expect(counts.disconnectedChannels).toBeGreaterThanOrEqual(2);

    for (const account of [instagram, tiktok]) {
      expect(zernioDeletedIds).toContain(account.zernioAccountId);
      const updated = await db.socialAccount.findUniqueOrThrow({
        where: { id: account.id },
      });
      expect(updated.status).toBe("DISCONNECTED");
      expect(updated.disconnectedAt).not.toBeNull();

      const audits = await db.auditLog.findMany({
        where: { entityType: "SocialAccount", entityId: account.id },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0].action).toBe("social.auto_disconnect");
      expect(audits[0].actorId).toBe(agent.id);
    }

    // Idempotent: the next run has nothing left to disconnect.
    zernioDeletedIds.length = 0;
    await runSubscriptionCron(now);
    expect(zernioDeletedIds).not.toContain(instagram.zernioAccountId);
    expect(
      await db.auditLog.count({
        where: { entityType: "SocialAccount", entityId: instagram.id },
      }),
    ).toBe(1);
  });

  it("leaves channels alone while inside the 1-day window (12 hours)", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-0.5, now));
    const account = await createConnectedAccount(agent.id);

    await runSubscriptionCron(now);

    expect(zernioDeletedIds).not.toContain(account.zernioAccountId);
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })
      ).status,
    ).toBe("CONNECTED");
  });

  it("keeps channels when the agent renewed (ACTIVE subscription)", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-30, now));
    await createSubscription(agent.id, plan.id, "ACTIVE", daysFromNow(15, now));
    const account = await createConnectedAccount(agent.id);

    await runSubscriptionCron(now);

    expect(zernioDeletedIds).not.toContain(account.zernioAccountId);
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })
      ).status,
    ).toBe("CONNECTED");
  });

  it("a Zernio failure keeps that account CONNECTED (retry next run) without blocking others", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-2, now));
    const failing = await createConnectedAccount(agent.id);
    const succeeding = await db.socialAccount.create({
      data: {
        agentId: agent.id,
        zernioAccountId: `zacc-cron-${randomUUID()}`,
        platform: "FACEBOOK",
        displayName: "agen-cron-fb",
        status: "CONNECTED",
      },
    });
    server.use(
      http.delete(
        `${ZERNIO_BASE}/accounts/${failing.zernioAccountId}`,
        () => HttpResponse.json({ message: "boom" }, { status: 500 }),
      ),
    );

    await runSubscriptionCron(now);

    // The failed one stays CONNECTED so the billing-stop is retried later…
    const failedRow = await db.socialAccount.findUniqueOrThrow({
      where: { id: failing.id },
    });
    expect(failedRow.status).toBe("CONNECTED");
    expect(
      await db.auditLog.count({
        where: { entityType: "SocialAccount", entityId: failing.id },
      }),
    ).toBe(0);

    // …while the other channel of the same agent was still disconnected.
    const okRow = await db.socialAccount.findUniqueOrThrow({
      where: { id: succeeding.id },
    });
    expect(okRow.status).toBe("DISCONNECTED");

    // Next run (Zernio healthy again) picks the failed one up.
    server.resetHandlers();
    const counts = await runSubscriptionCron(now);
    expect(counts.disconnectedChannels).toBeGreaterThanOrEqual(1);
    expect(
      (
        await db.socialAccount.findUniqueOrThrow({ where: { id: failing.id } })
      ).status,
    ).toBe("DISCONNECTED");
  });

  it("treats a Zernio 404 as already-disconnected and syncs locally", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-2, now));
    const account = await createConnectedAccount(agent.id);
    server.use(
      http.delete(
        `${ZERNIO_BASE}/accounts/${account.zernioAccountId}`,
        () => HttpResponse.json({ message: "not found" }, { status: 404 }),
      ),
    );

    await runSubscriptionCron(now);

    expect(
      (
        await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })
      ).status,
    ).toBe("DISCONNECTED");
  });
});
