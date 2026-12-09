import { createHmac, randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import {
  activatePostingConfigFor,
  activateSubscriptionFor,
  connectSocialAccountsFor,
  createAndPublishListing,
  interceptCloudinary,
  registerAgent,
  uniqueSuffix,
} from "./helpers";

// End-to-end autopost pipeline: publish → a due PostingSlot is claimed by
// the slot tick (/api/jobs/slots, JOBS_SECRET) → the resulting SCHEDULED
// AutopostJob is picked up by the worker route (/api/jobs/process) and
// sends ONE Zernio createPost through the local mock → posting history
// shows the per-channel state → a signed post.partial webhook settles the
// outcomes. Rendering/upload are stubbed via E2E_FAKE_RENDER
// (playwright.config.ts); the real ffmpeg render is covered by the golden
// vitest integration test.

const JOBS_SECRET = process.env.JOBS_SECRET ?? "e2e-jobs-secret";

test("publish autoposts to connected channels and the history tracks the webhook results", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await interceptCloudinary(page);
  const agent = await registerAgent(page);
  await activateSubscriptionFor(agent.email);
  await connectSocialAccountsFor(agent.email, ["INSTAGRAM", "TIKTOK"]);
  // claimDueSlots gates on AgentPostingConfig.isActive; a real agent turns
  // this on by saving Pengaturan Posting.
  await activatePostingConfigFor(agent.email);

  const title = `Rumah Autopost ${uniqueSuffix()}`;
  await createAndPublishListing(page, title);
  const editUrl = page.url();

  // Seed a due PostingSlot for this agent — scheduledAt a minute in the
  // past, inside the tick's [now - 5min, now] claim window — then run the
  // slot tick exactly like the 5-minute cron. This is what turns a
  // published listing into a SCHEDULED AutopostJob now that publishing no
  // longer enqueues one directly.
  const prisma = new PrismaClient();
  let job: {
    id: string;
    attempts: {
      zernioPostId: string | null;
      socialAccount: { platform: string; zernioAccountId: string };
    }[];
  };
  try {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: agent.email },
    });
    await prisma.postingSlot.create({
      data: {
        agentId: user.id,
        scheduledAt: new Date(Date.now() - 60_000),
        claimedAt: null,
      },
    });

    const slotsResponse = await request.post("/api/jobs/slots", {
      headers: { authorization: `Bearer ${JOBS_SECRET}` },
    });
    expect(slotsResponse.status()).toBe(200);
    // A silent skip (e.g. a missing precondition for selectNextListing)
    // must fail loudly here, not as a confusing SENT-poll timeout below.
    await expect(slotsResponse.json()).resolves.toMatchObject({
      claimed: 1,
      enqueued: 1,
    });

    // Trigger the queue worker exactly like the Vercel cron.
    const workerResponse = await request.post("/api/jobs/process", {
      headers: { authorization: `Bearer ${JOBS_SECRET}` },
    });
    expect(workerResponse.status()).toBe(200);

    // Poll the DB until the job reaches SENT (mock Zernio answers instantly).
    await expect
      .poll(
        async () => {
          const row = await prisma.autopostJob.findFirst({
            where: { agentId: user.id },
            select: { status: true },
          });
          return row?.status ?? "MISSING";
        },
        { timeout: 30_000 },
      )
      .toBe("SENT");
    job = await prisma.autopostJob.findFirstOrThrow({
      where: { agentId: user.id },
      select: {
        id: true,
        attempts: {
          select: {
            zernioPostId: true,
            socialAccount: {
              select: { platform: true, zernioAccountId: true },
            },
          },
        },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
  // The post id lives on the attempts now: one job issues one Zernio post
  // per media group, so there is no single id on the job to assert.
  expect(job.attempts).toHaveLength(2);
  for (const attempt of job.attempts) expect(attempt.zernioPostId).toBeTruthy();

  // Posting history: both channels were handed to Zernio.
  await page.getByRole("link", { name: "Posting" }).click();
  await page.waitForURL("**/dashboard/posting");
  const jobRow = page
    .getByTestId("posting-job")
    .filter({ hasText: title });
  await expect(jobRow).toBeVisible();
  // "Terjadwal" (SCHEDULED), not "Terbit" (PUBLISH): the job now comes from
  // a claimed posting slot, since publishing no longer enqueues anything.
  await expect(jobRow.getByText("Terjadwal")).toBeVisible();
  await expect(jobRow.getByTestId("attempt-instagram")).toHaveText(
    /Terkirim/,
  );
  await expect(jobRow.getByTestId("attempt-tiktok")).toHaveText(/Terkirim/);

  // Zernio reports a partial result via a REAL HMAC-signed webhook.
  const instagramAccount = job.attempts.find(
    (attempt) => attempt.socialAccount.platform === "INSTAGRAM",
  )!.socialAccount;
  const tiktokAccount = job.attempts.find(
    (attempt) => attempt.socialAccount.platform === "TIKTOK",
  )!.socialAccount;
  // Real webhook shape: the data is nested under `post` with per-platform
  // entries in `platforms[]` (publishedUrl / error), not top-level results.
  const rawBody = JSON.stringify({
    id: randomUUID(),
    event: "post.partial",
    timestamp: new Date().toISOString(),
    post: {
      id: job.attempts[0]!.zernioPostId,
      content: title,
      status: "partial",
      scheduledFor: new Date().toISOString(),
      platforms: [
        {
          platform: "instagram",
          status: "published",
          accountId: instagramAccount.zernioAccountId,
          platformPostId: "e2e-abc123",
          publishedUrl: "https://instagram.com/p/e2e-abc123",
        },
        {
          platform: "tiktok",
          status: "failed",
          accountId: tiktokAccount.zernioAccountId,
          error: "Video processing failed on TikTok",
        },
      ],
    },
  });
  const signature = createHmac("sha256", process.env.ZERNIO_WEBHOOK_SECRET!)
    .update(rawBody, "utf8")
    .digest("hex");
  const webhookResponse = await request.post("/api/webhooks/zernio", {
    headers: {
      "content-type": "application/json",
      "x-zernio-signature": signature,
    },
    data: rawBody,
  });
  expect(webhookResponse.status()).toBe(200);

  // Badges update: Diposting with a "Lihat" link, Gagal with the message.
  await page.reload();
  await expect(jobRow.getByText("Sebagian")).toBeVisible();
  const instagramBadge = jobRow.getByTestId("attempt-instagram");
  await expect(instagramBadge).toHaveText(/Diposting/);
  await expect(instagramBadge.getByRole("link", { name: "Lihat" })).toHaveAttribute(
    "href",
    "https://instagram.com/p/e2e-abc123",
  );
  const tiktokBadge = jobRow.getByTestId("attempt-tiktok");
  await expect(tiktokBadge).toHaveText(/Gagal/);

  // Reshare is rate-limited: the publish job is < 24h old.
  await page.goto(editUrl);
  const reshareButton = page.getByRole("button", { name: "Posting Ulang" });
  await expect(reshareButton).toBeDisabled();
  await expect(
    page.getByText("Tunggu 24 jam antar posting ulang"),
  ).toBeVisible();
});

test("per-platform format settings persist and lock YouTube to video", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const agent = await registerAgent(page);
  await activateSubscriptionFor(agent.email);
  // Two channels with different capabilities: Threads takes images, YouTube
  // does not.
  await connectSocialAccountsFor(agent.email, ["THREADS", "YOUTUBE"]);

  await page.goto("/dashboard/posting/pengaturan");

  const youtube = page.getByTestId("platform-format-youtube");
  const threads = page.getByTestId("platform-format-threads");

  // YouTube is locked with a reason rather than silently swapped.
  await expect(youtube.locator("select#format-YOUTUBE")).toBeDisabled();
  await expect(youtube).toContainText("hanya menerima video");

  // Switching Threads to images reveals the overlay templates.
  await threads.locator("select#format-THREADS").selectOption("IMAGE");
  await threads.locator("select#overlay-THREADS").selectOption("DETAIL_PROPERTI");
  await page.getByRole("button", { name: "Simpan Format" }).click();
  await expect(page.getByText("Tersimpan.")).toBeVisible();

  // The choice survives a reload — read back from the database, not state.
  await page.reload();
  const reloaded = page.getByTestId("platform-format-threads");
  await expect(reloaded.locator("select#format-THREADS")).toHaveValue("IMAGE");
  await expect(reloaded.locator("select#overlay-THREADS")).toHaveValue(
    "DETAIL_PROPERTI",
  );
  await expect(
    page.getByTestId("platform-format-youtube").locator("select#format-YOUTUBE"),
  ).toHaveValue("VIDEO");
});
