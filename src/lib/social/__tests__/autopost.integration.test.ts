import { randomUUID } from "node:crypto";

import type { SocialPlatform } from "@prisma/client";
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

// Render/upload are module-mocked: the golden integration test covers the
// real ffmpeg spawn; here they must be controllable (success, failure).
vi.mock("@/lib/video/render-reel", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/video/render-reel")>();
  return { ...original, renderListingReel: vi.fn() };
});
vi.mock("@/lib/video/upload", () => ({ uploadListingVideo: vi.fn() }));
vi.mock("@/lib/social/listing-images", () => ({ renderListingImages: vi.fn() }));

import { cloudinary } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { renderListingImages } from "@/lib/social/listing-images";
import {
  createTracker,
  daysFromNow,
} from "@/lib/__tests__/helpers/db-fixtures";
import {
  enqueueAutopost,
  processAutopostJob,
  processDueAutopostJobs,
  reconcileStaleJobs,
} from "@/lib/social/autopost";
import { composeCaption, type CaptionListing } from "@/lib/social/caption";
import type { ZernioCreatePostInput } from "@/lib/social/zernio";
import { renderListingReel } from "@/lib/video/render-reel";
import { uploadListingVideo } from "@/lib/video/upload";

const ZERNIO_BASE = "https://zernio.com/api/v1";
const UPLOADED_VIDEO_URL =
  "https://res.cloudinary.test/video/upload/generated.mp4";
const UPLOADED_VIDEO_PUBLIC_ID = "listing-videos/generated";
const HOUR_MS = 60 * 60 * 1000;

const mockedRender = vi.mocked(renderListingReel);
const mockedUpload = vi.mocked(uploadListingVideo);
const mockedRenderImages = vi.mocked(renderListingImages);

const server = setupServer(
  // enqueueAutopost fire-and-forget kicks the worker over HTTP — absorb it.
  http.post("http://localhost:3000/api/jobs/process", () =>
    HttpResponse.json({ claimed: 0 }),
  ),
);

const tracker = createTracker();

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

beforeEach(() => {
  vi.stubEnv("ZERNIO_API_KEY", "test-api-key");
  vi.stubEnv("ZERNIO_API_BASE_URL", ZERNIO_BASE);
  mockedRender.mockResolvedValue(undefined);
  mockedUpload.mockResolvedValue({
    url: UPLOADED_VIDEO_URL,
    publicId: UPLOADED_VIDEO_PUBLIC_ID,
  });
});

afterEach(async () => {
  server.resetHandlers();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  await db.appSetting.deleteMany({ where: { key: "autopost_enabled" } });
  await tracker.cleanup();
});

/** Captures the next Zernio createPost payload and answers with a post id. */
function captureCreatePost(postId = `zpost-${randomUUID()}`) {
  const captured: { body: ZernioCreatePostInput | null } = { body: null };
  server.use(
    http.post(`${ZERNIO_BASE}/posts`, async ({ request }) => {
      captured.body = (await request.json()) as ZernioCreatePostInput;
      // Real shape: 201 { message, post: { _id, … } }.
      return HttpResponse.json(
        {
          post: { _id: postId, status: "publishing" },
          message: "Post published successfully",
        },
        { status: 201 },
      );
    }),
  );
  return captured;
}

/** Captures EVERY Zernio createPost call, answering with a distinct id. */
function captureAllCreatePosts() {
  const calls: ZernioCreatePostInput[] = [];
  let index = 0;
  server.use(
    http.post(`${ZERNIO_BASE}/posts`, async ({ request }) => {
      calls.push((await request.json()) as ZernioCreatePostInput);
      index += 1;
      return HttpResponse.json(
        { post: { _id: `zpost-group-${index}`, status: "publishing" } },
        { status: 201 },
      );
    }),
  );
  return calls;
}

/** Sets the agent's stored choice for one platform. */
async function setPlatformFormat(
  agentId: string,
  platform: SocialPlatform,
  mediaFormat: "VIDEO" | "IMAGE",
  overlayTemplate: "NONE" | "MINIMAL" | "BARIS_BAWAH" | "DETAIL_PROPERTI" = "NONE",
) {
  await db.agentPlatformFormat.create({
    data: { agentId, platform, mediaFormat, overlayTemplate },
  });
}

/** Agent with ACTIVE plan, PUBLISHED listing (+3 photos, #2 is cover). */
async function createPipelineFixture(options: { maxChannels?: number } = {}) {
  const agent = await tracker.createUser("AGENT");
  const plan = await tracker.createPlan({
    maxChannels: options.maxChannels ?? 4,
  });
  await db.subscription.create({
    data: {
      agentId: agent.id,
      planId: plan.id,
      status: "ACTIVE",
      startsAt: new Date(),
      endsAt: daysFromNow(30),
    },
  });
  const wilayah = await tracker.createWilayah();
  const listing = await tracker.createListing(agent.id, wilayah, "PUBLISHED");
  await db.listingPhoto.createMany({
    data: [0, 1, 2].map((i) => ({
      listingId: listing.id,
      cloudinaryPublicId: `listings/test-${i}`,
      secureUrl: `https://res.cloudinary.test/photo-${i}.jpg`,
      width: 800,
      height: 600,
      sortOrder: i,
      isCover: i === 2,
    })),
  });
  return { agent, plan, listing, wilayah };
}

async function connectAccount(
  agentId: string,
  platform: SocialPlatform,
  overrides: { status?: "CONNECTED" | "DISCONNECTED"; connectedAt?: Date } = {},
) {
  return db.socialAccount.create({
    data: {
      agentId,
      zernioAccountId: `zacc-${platform.toLowerCase()}-${randomUUID()}`,
      platform,
      displayName: `agen-${platform.toLowerCase()}`,
      status: overrides.status ?? "CONNECTED",
      connectedAt: overrides.connectedAt ?? new Date(),
    },
  });
}

async function loadCaptionListing(listingId: string): Promise<CaptionListing> {
  const listing = await db.listing.findUniqueOrThrow({
    where: { id: listingId },
    include: { city: true, district: true, province: true },
  });
  return {
    title: listing.title,
    purpose: listing.purpose,
    rentPeriod: listing.rentPeriod,
    propertyType: listing.propertyType,
    bedrooms: listing.bedrooms,
    bathrooms: listing.bathrooms,
    landAreaM2: listing.landAreaM2,
    buildingAreaM2: listing.buildingAreaM2,
    certificate: listing.certificate,
    priceIdr: listing.priceIdr,
    priceUnit: listing.priceUnit,
    districtName: listing.district?.name ?? null,
    cityName: listing.city.name,
    provinceName: listing.province.name,
    description: listing.description,
  };
}

/**
 * Creates a job directly (bypassing the enqueue kick) with runAfter in the
 * FUTURE so no parallel worker can ever claim it — processAutopostJob is
 * called directly by id. Captions are precomputed like enqueue does.
 */
async function createJob(
  fixture: Awaited<ReturnType<typeof createPipelineFixture>>,
  accounts: { id: string; platform: SocialPlatform }[],
  overrides: { attemptCount?: number; runAfter?: Date } = {},
) {
  const captionListing = await loadCaptionListing(fixture.listing.id);
  return db.autopostJob.create({
    data: {
      listingId: fixture.listing.id,
      agentId: fixture.agent.id,
      trigger: "PUBLISH",
      attemptCount: overrides.attemptCount ?? 0,
      runAfter: overrides.runAfter ?? new Date(Date.now() + HOUR_MS),
      attempts: {
        create: accounts.map((account) => ({
          socialAccountId: account.id,
          captionText: composeCaption(captionListing, account.platform),
        })),
      },
    },
    include: { attempts: true },
  });
}

async function reloadJob(jobId: string) {
  return db.autopostJob.findUniqueOrThrow({
    where: { id: jobId },
    include: {
      attempts: { include: { socialAccount: true } },
      listing: true,
    },
  });
}

describe("enqueueAutopost", () => {
  it("creates PENDING job + per-platform captions for connected channels only", async () => {
    const fixture = await createPipelineFixture();
    await connectAccount(fixture.agent.id, "INSTAGRAM");
    await connectAccount(fixture.agent.id, "TWITTER");
    await connectAccount(fixture.agent.id, "FACEBOOK", {
      status: "DISCONNECTED",
    });

    const jobId = await enqueueAutopost({
      listingId: fixture.listing.id,
      agentId: fixture.agent.id,
      trigger: "PUBLISH",
    });

    expect(jobId).not.toBeNull();
    const job = await reloadJob(jobId!);
    expect(job.status).toBe("PENDING");
    expect(job.trigger).toBe("PUBLISH");
    expect(job.attemptCount).toBe(0);
    expect(job.maxAttempts).toBe(4);
    expect(job.attempts).toHaveLength(2);

    const byPlatform = new Map(
      job.attempts.map((attempt) => [
        attempt.socialAccount.platform,
        attempt,
      ]),
    );
    const twitter = byPlatform.get("TWITTER")!;
    const instagram = byPlatform.get("INSTAGRAM")!;
    expect(twitter.status).toBe("PENDING");
    expect(twitter.captionText.length).toBeLessThanOrEqual(280);
    expect(twitter.captionText).not.toContain("\n");
    // No link: captions carry no URL on any platform, so the slug that used
    // to appear only inside that URL is gone with it.
    expect(instagram.captionText).not.toContain("http");
    expect(instagram.captionText).not.toContain(job.listing.slug);
  });

  it("returns null silently without connected channels", async () => {
    const fixture = await createPipelineFixture();
    const jobId = await enqueueAutopost({
      listingId: fixture.listing.id,
      agentId: fixture.agent.id,
      trigger: "PUBLISH",
    });
    expect(jobId).toBeNull();
    expect(
      await db.autopostJob.count({ where: { listingId: fixture.listing.id } }),
    ).toBe(0);
  });

  it("returns null when the kill switch is off", async () => {
    const fixture = await createPipelineFixture();
    await connectAccount(fixture.agent.id, "INSTAGRAM");
    await db.appSetting.create({
      data: { key: "autopost_enabled", value: "false" },
    });

    const jobId = await enqueueAutopost({
      listingId: fixture.listing.id,
      agentId: fixture.agent.id,
      trigger: "PUBLISH",
    });
    expect(jobId).toBeNull();
  });

  it("onlyFailed keeps only channels whose latest attempt failed", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const tiktok = await connectAccount(fixture.agent.id, "TIKTOK");
    const previous = await createJob(fixture, [instagram, tiktok]);
    await db.autopostAttempt.update({
      where: {
        jobId_socialAccountId: {
          jobId: previous.id,
          socialAccountId: instagram.id,
        },
      },
      data: { status: "FAILED" },
    });
    await db.autopostAttempt.update({
      where: {
        jobId_socialAccountId: {
          jobId: previous.id,
          socialAccountId: tiktok.id,
        },
      },
      data: { status: "POSTED" },
    });

    const jobId = await enqueueAutopost({
      listingId: fixture.listing.id,
      agentId: fixture.agent.id,
      trigger: "MANUAL",
      onlyFailed: true,
    });

    const job = await reloadJob(jobId!);
    expect(job.attempts).toHaveLength(1);
    expect(job.attempts[0]!.socialAccountId).toBe(instagram.id);
  });
});

describe("processAutopostJob — happy path", () => {
  it("renders, uploads, sends ONE createPost with per-platform payloads", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const tiktok = await connectAccount(fixture.agent.id, "TIKTOK");
    const youtube = await connectAccount(fixture.agent.id, "YOUTUBE");
    const job = await createJob(fixture, [instagram, tiktok, youtube]);
    const captured = captureCreatePost("zpost-happy");

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("sent");

    // Video: rendered once (cover photo first), then uploaded.
    expect(mockedRender).toHaveBeenCalledOnce();
    const renderArg = mockedRender.mock.calls[0]![0];
    expect(renderArg.photos[0]!.url).toBe(
      "https://res.cloudinary.test/photo-2.jpg",
    );
    expect(renderArg.photos).toHaveLength(3);

    // Zernio payload.
    const body = captured.body!;
    expect(body.publishNow).toBe(true);
    expect(body.mediaItems).toEqual([
      { url: UPLOADED_VIDEO_URL, type: "video" },
    ]);
    expect(body.tiktokSettings).toEqual({
      privacy_level: "PUBLIC_TO_EVERYONE",
      allow_comment: true,
      content_preview_confirmed: true,
      express_consent_given: true,
    });
    expect(body.content).not.toContain("http");
    expect(body.platforms).toHaveLength(3);

    const platformEntries = new Map(
      body.platforms.map((entry) => [entry.platform, entry]),
    );
    const jobRows = await reloadJob(job.id);
    for (const attempt of jobRows.attempts) {
      const entry = platformEntries.get(
        attempt.socialAccount.platform.toLowerCase() as never,
      )!;
      expect(entry.accountId).toBe(attempt.socialAccount.zernioAccountId);
      expect(entry.customContent).toBe(attempt.captionText);
      expect(attempt.status).toBe("SENT");
    }
    const youtubeEntry = platformEntries.get("youtube")!;
    expect(youtubeEntry.platformSpecificData).toEqual({
      title: expect.stringMatching(/^Dijual Rumah/),
      visibility: "public",
    });
    expect(platformEntries.get("instagram")!.platformSpecificData).toBe(
      undefined,
    );

    expect(jobRows.status).toBe("SENT");
    expect(jobRows.attempts.every((a) => a.zernioPostId === "zpost-happy")).toBe(
      true,
    );
    expect(jobRows.lockedAt).toBeNull();
    // The rendered reel's Cloudinary public_id is recorded on the job (one
    // video per job, posted to every channel) so it can later be reclaimed
    // by id instead of reverse-engineered from the delivery URL.
    expect(jobRows.videoPublicId).toBe(UPLOADED_VIDEO_PUBLIC_ID);
  });

  it("passes the agent's posting config into the reel overlay", async () => {
    const fixture = await createPipelineFixture();
    const { agent, listing } = fixture;
    const instagram = await connectAccount(agent.id, "INSTAGRAM");
    await db.agentPostingConfig.create({
      data: {
        agentId: agent.id,
        isActive: true,
        watermarkText: "rumahpost.com",
        hidePrice: true,
        audioCategory: "Instrumental",
      },
    });
    // createPipelineFixture's agent has no AgentProfile yet (unlike
    // createAgentAtCap in connect.integration.test.ts) — create one so the
    // whatsappPhone below has a row to live on.
    await db.agentProfile.create({
      data: {
        userId: agent.id,
        slug: `agen-config-${randomUUID()}`,
        whatsappPhone: "081234567890",
      },
    });

    // A job with no attempts never reaches the render step (runJob fails
    // fast when `remaining` is empty) — give it one, same as createJob does
    // for every other test in this file.
    const job = await db.autopostJob.create({
      data: {
        listingId: listing.id,
        agentId: agent.id,
        trigger: "SCHEDULED",
        attempts: {
          create: [{ socialAccountId: instagram.id, captionText: "test" }],
        },
      },
    });
    captureCreatePost();

    await processAutopostJob(job.id);

    expect(vi.mocked(renderListingReel)).toHaveBeenCalledWith(
      expect.objectContaining({
        audioCategory: "Instrumental",
        overlay: expect.objectContaining({
          watermark: "rumahpost.com",
          whatsappNumber: "081234567890",
          priceText: null, // hidePrice
        }),
      }),
    );
  });

  it("prefers a manually provided listing video over rendering", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    await db.listing.update({
      where: { id: fixture.listing.id },
      data: { videoUrl: "https://videos.example/manual.mp4" },
    });
    const job = await createJob(fixture, [instagram]);
    const captured = captureCreatePost();

    await processAutopostJob(job.id);

    expect(mockedRender).not.toHaveBeenCalled();
    expect(captured.body!.mediaItems).toEqual([
      { url: "https://videos.example/manual.mp4", type: "video" },
    ]);
    // We never uploaded anything, so there is no public_id to record.
    const jobRow = await reloadJob(job.id);
    expect(jobRow.videoPublicId).toBeNull();
  });
});

describe("processAutopostJob — superseded video cleanup", () => {
  // destroyAssetById wraps cloudinary.uploader.destroy directly (no module
  // mock) — same convention as reclaim-videos.integration.test.ts.
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("destroys the superseded video when a retried job renders again", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    await db.autopostJob.update({
      where: { id: job.id },
      data: { videoPublicId: "autopost/videos/old-render" },
    });
    const destroySpy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" });
    captureCreatePost();

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("sent");

    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(destroySpy).toHaveBeenCalledWith("autopost/videos/old-render", {
      resource_type: "video",
    });
    const updated = await reloadJob(job.id);
    expect(updated.videoPublicId).toBe(UPLOADED_VIDEO_PUBLIC_ID);
  });

  it("destroys nothing on a first render (no prior video id)", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    const destroySpy = vi.spyOn(cloudinary.uploader, "destroy");
    captureCreatePost();

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("sent");

    expect(destroySpy).not.toHaveBeenCalled();
    const updated = await reloadJob(job.id);
    expect(updated.videoPublicId).toBe(UPLOADED_VIDEO_PUBLIC_ID);
  });

  it("does not destroy when the upload returns the id already stored", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    await db.autopostJob.update({
      where: { id: job.id },
      data: { videoPublicId: UPLOADED_VIDEO_PUBLIC_ID },
    });
    const destroySpy = vi.spyOn(cloudinary.uploader, "destroy");
    captureCreatePost();

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("sent");

    expect(destroySpy).not.toHaveBeenCalled();
    const updated = await reloadJob(job.id);
    expect(updated.videoPublicId).toBe(UPLOADED_VIDEO_PUBLIC_ID);
  });

  it("does not fail the job when the destroy of the superseded asset fails", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    await db.autopostJob.update({
      where: { id: job.id },
      data: { videoPublicId: "autopost/videos/old-render" },
    });
    const destroySpy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockRejectedValue(new Error("cloudinary outage"));
    captureCreatePost();

    const outcome = await processAutopostJob(job.id);

    expect(outcome).toBe("sent");
    expect(destroySpy).toHaveBeenCalledTimes(1);
    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("SENT");
    expect(updated.videoPublicId).toBe(UPLOADED_VIDEO_PUBLIC_ID);
  });
});

describe("processAutopostJob — Zernio errors", () => {
  it("issues one Zernio post per media group, each with its own post id", async () => {
    // The headline case from issue #62: video to YouTube, photos to Threads.
    const fixture = await createPipelineFixture();
    const youtube = await connectAccount(fixture.agent.id, "YOUTUBE");
    const threads = await connectAccount(fixture.agent.id, "THREADS");
    await setPlatformFormat(fixture.agent.id, "THREADS", "IMAGE");
    const job = await createJob(fixture, [youtube, threads]);
    const calls = captureAllCreatePosts();

    expect(await processAutopostJob(job.id)).toBe("sent");

    // Zernio's createPost carries ONE mediaItems array, so the two formats
    // cannot share a call.
    expect(calls).toHaveLength(2);
    const [videoCall, imageCall] = calls;
    expect(videoCall!.mediaItems).toEqual([
      { url: UPLOADED_VIDEO_URL, type: "video" },
    ]);
    expect(videoCall!.platforms.map((p) => p.platform)).toEqual(["youtube"]);

    // NONE template posts the ORIGINAL Cloudinary URLs — nothing is
    // downloaded, composited or re-uploaded.
    expect(imageCall!.mediaItems.every((m) => m.type === "image")).toBe(true);
    expect(imageCall!.mediaItems).toHaveLength(3);
    expect(mockedRenderImages).not.toHaveBeenCalled();
    expect(imageCall!.platforms.map((p) => p.platform)).toEqual(["threads"]);

    // The reel is rendered ONCE per job however many groups exist.
    expect(mockedRender).toHaveBeenCalledOnce();

    // Each attempt carries the id of the post it actually went out in.
    const updated = await reloadJob(job.id);
    const byPlatform = new Map(
      updated.attempts.map((a) => [a.socialAccount.platform, a]),
    );
    expect(byPlatform.get("YOUTUBE")!.zernioPostId).toBe("zpost-group-1");
    expect(byPlatform.get("THREADS")!.zernioPostId).toBe("zpost-group-2");
    expect(byPlatform.get("YOUTUBE")!.zernioPostId).not.toBe(
      byPlatform.get("THREADS")!.zernioPostId,
    );
  });

  it("keeps YouTube on video even when a row says IMAGE", async () => {
    // The lock is enforced at resolution, not only in the form: YouTube has
    // no image post type, so a stale or hand-edited row must not reach it.
    const fixture = await createPipelineFixture();
    const youtube = await connectAccount(fixture.agent.id, "YOUTUBE");
    await setPlatformFormat(fixture.agent.id, "YOUTUBE", "IMAGE", "MINIMAL");
    const job = await createJob(fixture, [youtube]);
    const calls = captureAllCreatePosts();

    expect(await processAutopostJob(job.id)).toBe("sent");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.mediaItems).toEqual([
      { url: UPLOADED_VIDEO_URL, type: "video" },
    ]);
  });

  it("lets one group fail without stopping the other", async () => {
    // The isolation the issue asks for: an overlay that cannot be built must
    // not cost the platforms whose media is ready.
    const fixture = await createPipelineFixture();
    const threads = await connectAccount(fixture.agent.id, "THREADS");
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    await setPlatformFormat(fixture.agent.id, "THREADS", "IMAGE", "MINIMAL");
    await setPlatformFormat(fixture.agent.id, "INSTAGRAM", "IMAGE", "NONE");
    mockedRenderImages.mockRejectedValueOnce(new Error("overlay boom"));
    const job = await createJob(fixture, [threads, instagram]);
    const calls = captureAllCreatePosts();

    expect(await processAutopostJob(job.id)).toBe("sent");

    // Only the healthy group went out.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.platforms.map((p) => p.platform)).toEqual(["instagram"]);

    const updated = await reloadJob(job.id);
    const byPlatform = new Map(
      updated.attempts.map((a) => [a.socialAccount.platform, a]),
    );
    expect(byPlatform.get("INSTAGRAM")!.status).toBe("SENT");
    expect(byPlatform.get("THREADS")!.status).toBe("FAILED");
    expect(byPlatform.get("THREADS")!.errorMessage).toBe("overlay boom");
    expect(updated.status).toBe("SENT");
  });

  it("composites and posts the copies when a template is chosen", async () => {
    const fixture = await createPipelineFixture();
    const threads = await connectAccount(fixture.agent.id, "THREADS");
    await setPlatformFormat(fixture.agent.id, "THREADS", "IMAGE", "DETAIL_PROPERTI");
    mockedRenderImages.mockResolvedValueOnce([
      { url: "https://res.cloudinary.test/overlay-1.jpg", publicId: "ov-1" },
      { url: "https://res.cloudinary.test/overlay-2.jpg", publicId: "ov-2" },
    ]);
    const job = await createJob(fixture, [threads]);
    const calls = captureAllCreatePosts();

    expect(await processAutopostJob(job.id)).toBe("sent");
    expect(mockedRenderImages).toHaveBeenCalledOnce();
    expect(mockedRenderImages.mock.calls[0]![0].template).toBe("DETAIL_PROPERTI");
    // The COMPOSITED copies are posted, never the originals.
    expect(calls[0]!.mediaItems).toEqual([
      { url: "https://res.cloudinary.test/overlay-1.jpg", type: "image" },
      { url: "https://res.cloudinary.test/overlay-2.jpg", type: "image" },
    ]);
    // Recorded so the reclamation pass can find them. Without this the
    // copies stay in Cloudinary forever.
    expect((await reloadJob(job.id)).imagePublicIds).toEqual(["ov-1", "ov-2"]);
  });

  it("reschedules on 429 without consuming an attempt", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    server.use(
      http.post(`${ZERNIO_BASE}/posts`, () =>
        HttpResponse.json(
          { message: "rate limited" },
          { status: 429, headers: { "retry-after": "120" } },
        ),
      ),
    );

    const before = Date.now();
    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("retried");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("RETRYING");
    expect(updated.attemptCount).toBe(0);
    expect(updated.runAfter.getTime()).toBeGreaterThanOrEqual(
      before + 119_000,
    );
    expect(updated.runAfter.getTime()).toBeLessThanOrEqual(
      Date.now() + 121_000,
    );
    expect(updated.attempts[0]!.status).toBe("PENDING");
  });

  it("clamps an absurd Retry-After to one hour", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    server.use(
      http.post(`${ZERNIO_BASE}/posts`, () =>
        HttpResponse.json(
          { message: "rate limited" },
          { status: 429, headers: { "retry-after": "86400" } },
        ),
      ),
    );

    const before = Date.now();
    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("retried");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("RETRYING");
    // Never parked longer than 3600 s, whatever the header says.
    expect(updated.runAfter.getTime()).toBeGreaterThanOrEqual(
      before + 3_599_000,
    );
    expect(updated.runAfter.getTime()).toBeLessThanOrEqual(
      Date.now() + 3_601_000,
    );
  });

  it("backs off 1 minute after the first hard send failure", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    server.use(
      http.post(`${ZERNIO_BASE}/posts`, () =>
        HttpResponse.json({ message: "boom" }, { status: 500 }),
      ),
    );

    const before = Date.now();
    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("retried");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("RETRYING");
    expect(updated.attemptCount).toBe(1);
    expect(updated.runAfter.getTime()).toBeGreaterThanOrEqual(
      before + 59_000,
    );
    expect(updated.runAfter.getTime()).toBeLessThanOrEqual(
      Date.now() + 61_000,
    );
    expect(updated.error).toContain("boom");
  });

  it("fails the job and its attempts once retries are exhausted", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram], { attemptCount: 3 });
    server.use(
      http.post(`${ZERNIO_BASE}/posts`, () =>
        HttpResponse.json({ message: "boom" }, { status: 500 }),
      ),
    );

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("failed");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("FAILED");
    expect(updated.attemptCount).toBe(4);
    expect(updated.completedAt).not.toBeNull();
    expect(updated.attempts[0]!.status).toBe("FAILED");
    expect(updated.attempts[0]!.errorMessage).toBe("Gagal mengirim ke Zernio");
  });
});

describe("processAutopostJob — render failure", () => {
  it("retries with backoff while attempts remain", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    mockedRender.mockRejectedValue(new Error("ffmpeg exploded"));

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("retried");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("RETRYING");
    expect(updated.attemptCount).toBe(1);
    expect(updated.attempts[0]!.status).toBe("PENDING");
  });

  it("falls back to photos on the final attempt, skipping YouTube", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const youtube = await connectAccount(fixture.agent.id, "YOUTUBE");
    const job = await createJob(fixture, [instagram, youtube], {
      attemptCount: 3,
    });
    mockedRender.mockRejectedValue(new Error("ffmpeg exploded"));
    const captured = captureCreatePost("zpost-fallback");

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("sent");

    const body = captured.body!;
    expect(body.mediaItems).toHaveLength(3);
    expect(body.mediaItems.every((item) => item.type === "image")).toBe(true);
    expect(body.mediaItems[0]!.url).toBe(
      "https://res.cloudinary.test/photo-2.jpg",
    );
    expect(body.platforms.map((entry) => entry.platform)).toEqual([
      "instagram",
    ]);

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("SENT");
    const byPlatform = new Map(
      updated.attempts.map((attempt) => [
        attempt.socialAccount.platform,
        attempt,
      ]),
    );
    expect(byPlatform.get("YOUTUBE")!.status).toBe("SKIPPED");
    expect(byPlatform.get("YOUTUBE")!.skipReason).toBe("VIDEO_RENDER_FAILED");
    expect(byPlatform.get("INSTAGRAM")!.status).toBe("SENT");
    void youtube;
  });

  it("fails a photoless job on the final attempt instead of sending empty media", async () => {
    const fixture = await createPipelineFixture();
    await db.listingPhoto.deleteMany({
      where: { listingId: fixture.listing.id },
    });
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const youtube = await connectAccount(fixture.agent.id, "YOUTUBE");
    const job = await createJob(fixture, [instagram, youtube], {
      attemptCount: 3,
    });
    // No createPost msw handler on purpose: a call to Zernio would trip
    // onUnhandledRequest: "error" and change the asserted error message.

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("failed");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("FAILED");
    expect(updated.error).toBe("Iklan tidak memiliki foto");
    const byPlatform = new Map(
      updated.attempts.map((attempt) => [
        attempt.socialAccount.platform,
        attempt,
      ]),
    );
    expect(byPlatform.get("YOUTUBE")!.status).toBe("SKIPPED");
    expect(byPlatform.get("YOUTUBE")!.skipReason).toBe("VIDEO_RENDER_FAILED");
    expect(byPlatform.get("INSTAGRAM")!.status).toBe("FAILED");
    expect(byPlatform.get("INSTAGRAM")!.errorMessage).toBe(
      "Iklan tidak memiliki foto",
    );
  });
});

describe("processAutopostJob — re-checks", () => {
  it("parks the job without consuming attempts while the kill switch is off, resumes after", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    await db.appSetting.create({
      data: { key: "autopost_enabled", value: "false" },
    });
    // No createPost msw handler on purpose: a Zernio call while the switch
    // is off would trip onUnhandledRequest: "error".

    const before = Date.now();
    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("retried");

    const parked = await reloadJob(job.id);
    expect(parked.status).toBe("PENDING"); // NOT failed, NOT retrying.
    expect(parked.attemptCount).toBe(0); // No attempt consumed.
    expect(parked.lockedAt).toBeNull();
    expect(parked.runAfter.getTime()).toBeGreaterThanOrEqual(
      before + 14 * 60_000,
    );
    expect(parked.runAfter.getTime()).toBeLessThanOrEqual(
      Date.now() + 16 * 60_000,
    );
    expect(parked.attempts[0]!.status).toBe("PENDING");
    expect(mockedRender).not.toHaveBeenCalled();

    // Admin flips the switch back on: the same job simply goes through.
    await db.appSetting.update({
      where: { key: "autopost_enabled" },
      data: { value: "true" },
    });
    captureCreatePost();
    expect(await processAutopostJob(job.id)).toBe("sent");
    expect((await reloadJob(job.id)).status).toBe("SENT");
  });

  it("fails the job cleanly when the agent was suspended after enqueue", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    await db.user.update({
      where: { id: fixture.agent.id },
      data: { suspendedAt: new Date() },
    });

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("failed");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("FAILED");
    expect(updated.error).toBe("Akun agen ditangguhkan");
    expect(updated.attempts[0]!.status).toBe("SKIPPED");
    expect(updated.attempts[0]!.skipReason).toBe("AGENT_SUSPENDED");
    expect(mockedRender).not.toHaveBeenCalled();
  });

  it("fails the job when the subscription is no longer active", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    await db.subscription.updateMany({
      where: { agentId: fixture.agent.id },
      data: { status: "EXPIRED" },
    });

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("failed");

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("FAILED");
    expect(updated.error).toBe("Langganan Anda belum aktif");
    expect(updated.attempts[0]!.status).toBe("SKIPPED");
    expect(updated.attempts[0]!.skipReason).toBe("SUBSCRIPTION_INACTIVE");
  });

  it("fails the job when the listing is no longer published", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram]);
    await db.listing.update({
      where: { id: fixture.listing.id },
      data: { status: "DRAFT" },
    });

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("failed");
    const updated = await reloadJob(job.id);
    expect(updated.attempts[0]!.skipReason).toBe("LISTING_UNPUBLISHED");
  });

  it("skips channels disconnected after enqueue and sends the rest", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const tiktok = await connectAccount(fixture.agent.id, "TIKTOK");
    const job = await createJob(fixture, [instagram, tiktok]);
    await db.socialAccount.update({
      where: { id: tiktok.id },
      data: { status: "DISCONNECTED", disconnectedAt: new Date() },
    });
    const captured = captureCreatePost();

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("sent");

    expect(captured.body!.platforms.map((entry) => entry.platform)).toEqual([
      "instagram",
    ]);
    // No TikTok in the batch anymore — no tiktokSettings either.
    expect(captured.body!.tiktokSettings).toBeUndefined();
    const updated = await reloadJob(job.id);
    const byPlatform = new Map(
      updated.attempts.map((attempt) => [
        attempt.socialAccount.platform,
        attempt,
      ]),
    );
    expect(byPlatform.get("TIKTOK")!.status).toBe("SKIPPED");
    expect(byPlatform.get("TIKTOK")!.skipReason).toBe("CHANNEL_DISCONNECTED");
    expect(byPlatform.get("INSTAGRAM")!.status).toBe("SENT");
  });

  it("skips the newest channels beyond a shrunken plan quota", async () => {
    const fixture = await createPipelineFixture({ maxChannels: 1 });
    const older = await connectAccount(fixture.agent.id, "INSTAGRAM", {
      connectedAt: new Date(Date.now() - HOUR_MS),
    });
    const newer = await connectAccount(fixture.agent.id, "TIKTOK");
    const job = await createJob(fixture, [older, newer]);
    const captured = captureCreatePost();

    const outcome = await processAutopostJob(job.id);
    expect(outcome).toBe("sent");

    expect(captured.body!.platforms.map((entry) => entry.platform)).toEqual([
      "instagram",
    ]);
    const updated = await reloadJob(job.id);
    const byPlatform = new Map(
      updated.attempts.map((attempt) => [
        attempt.socialAccount.platform,
        attempt,
      ]),
    );
    expect(byPlatform.get("TIKTOK")!.status).toBe("SKIPPED");
    expect(byPlatform.get("TIKTOK")!.skipReason).toBe("CHANNEL_QUOTA");
  });
});

describe("processDueAutopostJobs (worker claim)", () => {
  it("claims only due, unlocked jobs and processes them", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const due = await createJob(fixture, [instagram], {
      runAfter: new Date(Date.now() - 1000),
    });
    const future = await createJob(fixture, [instagram], {
      runAfter: new Date(Date.now() + HOUR_MS),
    });
    const locked = await createJob(fixture, [instagram], {
      runAfter: new Date(Date.now() - 1000),
    });
    await db.autopostJob.update({
      where: { id: locked.id },
      data: { lockedAt: new Date() },
    });
    captureCreatePost();

    const counts = await processDueAutopostJobs();

    expect(counts.claimed).toBeGreaterThanOrEqual(1);
    expect((await reloadJob(due.id)).status).toBe("SENT");
    expect((await reloadJob(future.id)).status).toBe("PENDING");
    expect((await reloadJob(locked.id)).status).toBe("PENDING");
    expect(
      (await reloadJob(locked.id)).attempts.every((a) => a.zernioPostId === null),
    ).toBe(true);
  });

  it("recovers a stale RENDERING job (crashed worker) and processes it", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram], {
      runAfter: new Date(Date.now() - 1000),
    });
    // A worker died mid-render 11 minutes ago.
    await db.autopostJob.update({
      where: { id: job.id },
      data: {
        status: "RENDERING",
        lockedAt: new Date(Date.now() - 11 * 60 * 1000),
      },
    });
    captureCreatePost();

    const counts = await processDueAutopostJobs();
    expect(counts.claimed).toBeGreaterThanOrEqual(1);

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("SENT");
    // The crashed run consumed one attempt.
    expect(updated.attemptCount).toBe(1);
    expect(updated.attempts[0]!.status).toBe("SENT");
  });

  it("does not touch a RENDERING job whose lock is still fresh", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram], {
      runAfter: new Date(Date.now() - 1000),
    });
    await db.autopostJob.update({
      where: { id: job.id },
      data: { status: "RENDERING", lockedAt: new Date() },
    });

    await processDueAutopostJobs();

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("RENDERING");
    expect(updated.attemptCount).toBe(0);
  });

  it("fails a stale SENDING job that already exhausted its attempts", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram], { attemptCount: 3 });
    await db.autopostJob.update({
      where: { id: job.id },
      data: {
        status: "SENDING",
        lockedAt: new Date(Date.now() - 11 * 60 * 1000),
      },
    });

    await processDueAutopostJobs();

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("FAILED");
    expect(updated.attemptCount).toBe(4);
    expect(updated.error).toBe("Worker terhenti saat memproses");
    expect(updated.completedAt).not.toBeNull();
    expect(updated.attempts[0]!.status).toBe("FAILED");
  });

  it("does not claim jobs with exhausted attempts", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const exhausted = await createJob(fixture, [instagram], {
      runAfter: new Date(Date.now() - 1000),
      attemptCount: 4,
    });

    await processDueAutopostJobs();

    expect((await reloadJob(exhausted.id)).status).toBe("PENDING");
  });
});

describe("processAutopostJob — lock fence (double-post race)", () => {
  it("abandons the job when its lock was recovered mid-render, instead of double-posting", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const job = await createJob(fixture, [instagram], {
      runAfter: new Date(Date.now() - 1000),
    });

    // Simulate worker 1 having already claimed this job the way
    // claimNextDueJob does: a real, non-null lockedAt token. processAutopostJob
    // will read this as its fence when it loads the job below.
    const claimedAt = new Date();
    await db.autopostJob.update({
      where: { id: job.id },
      data: { lockedAt: claimedAt },
    });

    // Track every createPost call across BOTH workers (this is not
    // vi.mock'd — Zernio calls go through msw — so count HTTP hits).
    const posts: ZernioCreatePostInput[] = [];
    let postCounter = 0;
    server.use(
      http.post(`${ZERNIO_BASE}/posts`, async ({ request }) => {
        posts.push((await request.json()) as ZernioCreatePostInput);
        postCounter += 1;
        return HttpResponse.json(
          {
            post: { _id: `zpost-race-${postCounter}`, status: "publishing" },
            message: "Post published successfully",
          },
          { status: 201 },
        );
      }),
    );

    // renderListingReel blocks on its FIRST call (worker 1, held in flight
    // for the whole test) and resolves immediately on any later call
    // (worker 2 must be able to finish and send while worker 1 is stuck).
    let releaseFirstRender!: () => void;
    let resolveStarted!: () => void;
    const firstRenderStarted = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    mockedRender.mockImplementation(async () => {
      if (mockedRender.mock.calls.length === 1) {
        resolveStarted();
        return new Promise<void>((resolve) => {
          releaseFirstRender = resolve;
        });
      }
      return undefined;
    });

    // Worker 1: starts processing this job, gets stuck rendering.
    const worker1 = processAutopostJob(job.id);
    await firstRenderStarted;

    // Worker 1's lock is now (simulated) 11 minutes stale — recover it
    // exactly the way the cron worker would: back-date lockedAt past
    // STALE_LOCK_MS and go through processDueAutopostJobs, which calls
    // recoverStaleLockedJobs (flips to RETRYING, lockedAt: null) and then
    // claimNextDueJob (a second worker reclaims it, stamping a NEW
    // lockedAt) in the same pass.
    await db.autopostJob.update({
      where: { id: job.id },
      data: { lockedAt: new Date(Date.now() - 11 * 60 * 1000) },
    });
    const counts = await processDueAutopostJobs();
    expect(counts.claimed).toBeGreaterThanOrEqual(1);

    // Worker 2 (the reclaim) must have finished and sent before worker 1
    // wakes up from its still-blocked render.
    expect(posts).toHaveLength(1);
    const afterWorker2 = await reloadJob(job.id);
    expect(afterWorker2.status).toBe("SENT");
    const worker2PostId = afterWorker2.attempts[0]!.zernioPostId;

    // Release worker 1's render. Its fence token (claimedAt, captured when
    // IT loaded the job) no longer matches the row's current lockedAt —
    // recovery nulled it, then worker 2's claim/SENT changed it again. It
    // must abandon rather than post a second time.
    releaseFirstRender();
    const outcome = await worker1;

    expect(outcome).toBe("abandoned");
    // THE assertion: still only worker 2's post went out.
    expect(posts).toHaveLength(1);

    const final = await reloadJob(job.id);
    expect(final.status).toBe("SENT"); // worker 1 must not stomp this.
    expect(final.attempts[0]!.zernioPostId).toBe(worker2PostId); // not overwritten.
  });
});

describe("reconcileStaleJobs", () => {
  async function createSentJob(
    fixture: Awaited<ReturnType<typeof createPipelineFixture>>,
    account: { id: string; platform: SocialPlatform },
    ageMs: number,
  ) {
    const job = await createJob(fixture, [account]);
    const postId = `zpost-stale-${randomUUID()}`;
    await db.autopostJob.update({
      where: { id: job.id },
      data: {
        status: "SENT",
        createdAt: new Date(Date.now() - ageMs),
      },
    });
    // The post id lives on the attempts: one job issues one Zernio post per
    // media group.
    await db.autopostAttempt.updateMany({
      where: { jobId: job.id },
      data: { status: "SENT", zernioPostId: postId },
    });
    return { jobId: job.id, postId };
  }

  it("maps a polled 'published' status onto the job and SENT attempts", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const tiktok = await connectAccount(fixture.agent.id, "TIKTOK");
    const job = await createJob(fixture, [instagram, tiktok]);
    const postId = `zpost-stale-${randomUUID()}`;
    await db.autopostJob.update({
      where: { id: job.id },
      data: {
        status: "SENT",
        createdAt: new Date(Date.now() - 3 * HOUR_MS),
      },
    });
    await db.autopostAttempt.updateMany({
      where: { jobId: job.id },
      data: { zernioPostId: postId },
    });
    // Webhook already resolved instagram: reconcile must keep it untouched.
    await db.autopostAttempt.update({
      where: {
        jobId_socialAccountId: { jobId: job.id, socialAccountId: instagram.id },
      },
      data: {
        status: "POSTED",
        platformPostUrl: "https://instagram.com/p/webhook",
        postedAt: new Date(Date.now() - HOUR_MS),
      },
    });
    await db.autopostAttempt.update({
      where: {
        jobId_socialAccountId: { jobId: job.id, socialAccountId: tiktok.id },
      },
      data: { status: "SENT" },
    });
    server.use(
      http.get(`${ZERNIO_BASE}/posts/${postId}`, () =>
        HttpResponse.json({
          post: {
            _id: postId,
            status: "published",
            platforms: [
              {
                platform: "instagram",
                accountId: {
                  _id: instagram.zernioAccountId,
                  platform: "instagram",
                  username: "agen-ig",
                  isActive: true,
                },
                status: "published",
                platformPostUrl: "https://instagram.com/p/polled",
              },
              {
                platform: "tiktok",
                accountId: {
                  _id: tiktok.zernioAccountId,
                  platform: "tiktok",
                  username: "agen-tt",
                  isActive: true,
                },
                status: "published",
                platformPostUrl: "https://tiktok.com/@agen/video/polled",
              },
            ],
          },
        }),
      ),
    );

    const { reconciled } = await reconcileStaleJobs();
    expect(reconciled).toBeGreaterThanOrEqual(1);

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("COMPLETED");
    expect(updated.completedAt).not.toBeNull();
    const byPlatform = new Map(
      updated.attempts.map((attempt) => [
        attempt.socialAccount.platform,
        attempt,
      ]),
    );
    expect(byPlatform.get("TIKTOK")!.status).toBe("POSTED");
    expect(byPlatform.get("INSTAGRAM")!.platformPostUrl).toBe(
      "https://instagram.com/p/webhook",
    );
  });

  it("settles leftover SENT attempts from polled results on a PARTIAL close", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const tiktok = await connectAccount(fixture.agent.id, "TIKTOK");
    const twitter = await connectAccount(fixture.agent.id, "TWITTER");
    const job = await createJob(fixture, [instagram, tiktok, twitter]);
    const postId = `zpost-stale-${randomUUID()}`;
    await db.autopostJob.update({
      where: { id: job.id },
      data: {
        status: "SENT",
        createdAt: new Date(Date.now() - 3 * HOUR_MS),
      },
    });
    await db.autopostAttempt.updateMany({
      where: { jobId: job.id },
      data: { zernioPostId: postId },
    });
    await db.autopostAttempt.updateMany({
      where: { jobId: job.id },
      data: { status: "SENT" },
    });
    // The webhook already resolved instagram — reconcile must not touch it.
    await db.autopostAttempt.update({
      where: {
        jobId_socialAccountId: { jobId: job.id, socialAccountId: instagram.id },
      },
      data: {
        status: "POSTED",
        platformPostUrl: "https://instagram.com/p/webhook",
        postedAt: new Date(Date.now() - HOUR_MS),
      },
    });
    server.use(
      http.get(`${ZERNIO_BASE}/posts/${postId}`, () =>
        // Real shape: { post: { …, platforms: […] } } where accountId is a
        // POPULATED SocialAccount object (or, defensively, a string).
        HttpResponse.json({
          post: {
            _id: postId,
            status: "partial",
            platforms: [
              {
                platform: "tiktok",
                accountId: {
                  _id: tiktok.zernioAccountId,
                  platform: "tiktok",
                  username: "agen-tt",
                  isActive: true,
                },
                status: "published",
                publishedAt: "2026-07-01T10:00:05Z",
                platformPostId: "742",
                platformPostUrl: "https://tiktok.com/@agen/video/1",
              },
              {
                platform: "twitter",
                accountId: twitter.zernioAccountId,
                status: "failed",
                errorMessage: "upstream error",
                errorCategory: "platform_error",
                errorSource: "platform",
              },
            ],
          },
        }),
      ),
    );

    const { reconciled } = await reconcileStaleJobs();
    expect(reconciled).toBeGreaterThanOrEqual(1);

    const updated = await reloadJob(job.id);
    expect(updated.status).toBe("PARTIAL");
    expect(updated.completedAt).not.toBeNull();
    const byPlatform = new Map(
      updated.attempts.map((attempt) => [
        attempt.socialAccount.platform,
        attempt,
      ]),
    );
    // No attempt may stay "Terkirim" on a closed job.
    expect(byPlatform.get("TIKTOK")!.status).toBe("POSTED");
    expect(byPlatform.get("TIKTOK")!.platformPostUrl).toBe(
      "https://tiktok.com/@agen/video/1",
    );
    expect(byPlatform.get("TWITTER")!.status).toBe("FAILED");
    expect(byPlatform.get("TWITTER")!.errorMessage).toBe(
      "Status tidak diketahui — cek di Zernio",
    );
    expect(byPlatform.get("INSTAGRAM")!.status).toBe("POSTED");
    expect(byPlatform.get("INSTAGRAM")!.platformPostUrl).toBe(
      "https://instagram.com/p/webhook",
    );
  });

  it("marks a >24h unknown-status job as failed-unknown", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const { jobId, postId } = await createSentJob(
      fixture,
      instagram,
      25 * HOUR_MS,
    );
    server.use(
      http.get(`${ZERNIO_BASE}/posts/${postId}`, () =>
        HttpResponse.json({ post: { _id: postId, status: "publishing" } }),
      ),
    );

    await reconcileStaleJobs();

    const updated = await reloadJob(jobId);
    expect(updated.status).toBe("FAILED");
    expect(updated.error).toBe("Status tidak diketahui — cek di Zernio");
    expect(updated.attempts[0]!.status).toBe("FAILED");
    expect(updated.attempts[0]!.errorMessage).toBe(
      "Status tidak diketahui — cek di Zernio",
    );
  });

  it("leaves a 3h job untouched when Zernio is unreachable", async () => {
    const fixture = await createPipelineFixture();
    const instagram = await connectAccount(fixture.agent.id, "INSTAGRAM");
    const { jobId, postId } = await createSentJob(
      fixture,
      instagram,
      3 * HOUR_MS,
    );
    server.use(
      http.get(`${ZERNIO_BASE}/posts/${postId}`, () => HttpResponse.error()),
    );

    await reconcileStaleJobs();

    const updated = await reloadJob(jobId);
    expect(updated.status).toBe("SENT");
    expect(updated.attempts[0]!.status).toBe("SENT");
  });
});
