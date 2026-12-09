import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type {
  AutopostAttempt,
  AutopostJob,
  AutopostTrigger,
  City,
  District,
  Listing,
  ListingPhoto,
  Province,
  SocialAccount,
  SocialPlatform,
} from "@prisma/client";
import { after } from "next/server";

import { getActivePlan } from "@/lib/billing";
import { destroyAssetById } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { formatRupiahShort, listingPriceSuffix } from "@/lib/format";
import { logger } from "@/lib/logger";
import { siteUrl } from "@/lib/site";
import {
  composeCaption,
  tiktokSettings,
  youtubeTitle,
  type CaptionListing,
} from "@/lib/social/caption";
import {
  groupByMedia,
  isVideoOnly,
  type MediaGroup,
  type PlatformFormat,
} from "@/lib/social/media-format";
import { renderListingImages } from "@/lib/social/listing-images";
import {
  createPost,
  getPost,
  toZernioPlatform,
  ZernioRateLimitError,
  type ZernioCreatePostInput,
  type ZernioPostResult,
} from "@/lib/social/zernio";
import {
  requireActiveSubscription,
  SubscriptionRequiredError,
} from "@/lib/subscription";
import { renderListingReel } from "@/lib/video/render-reel";
import { uploadListingVideo } from "@/lib/video/upload";

// The autopost pipeline. The AutopostJob table IS the background-job queue:
// enqueueAutopost inserts a PENDING row, and the worker route
// (/api/jobs/process, fired by the Vercel 1-minute cron plus a best-effort
// kick right after enqueue) claims due rows and runs processAutopostJob.
// This keeps the MVP deployable on Vercel alone — no Trigger.dev or queue
// SaaS; a later swap only has to re-house processAutopostJob().

const KILL_SWITCH_KEY = "autopost_enabled";
const WORKER_PATH = "/api/jobs/process";
const CLAIM_BATCH = 3;
/** A claim older than this is considered a crashed worker — reclaimable. */
const STALE_LOCK_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** SENT jobs older than this get their status polled from Zernio. */
const RECONCILE_AFTER_MS = 2 * HOUR_MS;
/** SENT jobs still unresolved after this are marked failed-unknown. */
const GIVE_UP_AFTER_MS = 24 * HOUR_MS;
const RECONCILE_BATCH = 10;
/** Photos per image post — the tightest carousel cap across platforms. */
const MAX_POST_IMAGES = 10;

const SEND_FAILED_MESSAGE = "Gagal mengirim ke Zernio";
const UNKNOWN_STATUS_MESSAGE = "Status tidak diketahui — cek di Zernio";
const NO_PHOTOS_MESSAGE = "Iklan tidak memiliki foto";
const AGENT_SUSPENDED_MESSAGE = "Akun agen ditangguhkan";
/** How long a job is parked when the admin kill switch is off. */
const KILL_SWITCH_PARK_MS = 15 * 60_000;
/**
 * Cap on how long a Zernio 429 may push runAfter: a bogus/hostile
 * Retry-After header must not park the job for days.
 */
const MAX_RATE_LIMIT_WAIT_SECONDS = 3600;

/** Minimum gap between two autopost jobs of one listing (reshare limit). */
export const RESHARE_COOLDOWN_MS = 24 * HOUR_MS;

export const BACKOFF_MINUTES = [1, 5, 25] as const;

/**
 * Delay before the next run, keyed by the attempt count AFTER the failed
 * run (1 → 1m, 2 → 5m, 3+ → 25m). Pure; unit-tested.
 */
export function backoffMs(attemptCount: number): number {
  const index =
    Math.min(Math.max(attemptCount, 1), BACKOFF_MINUTES.length) - 1;
  return BACKOFF_MINUTES[index]! * 60_000;
}

type ListingForCaption = Listing & {
  city: City;
  district: District | null;
  province: Province;
};

type LoadedAttempt = AutopostAttempt & { socialAccount: SocialAccount };

type LoadedJob = AutopostJob & {
  listing: ListingForCaption & { photos: ListingPhoto[] };
  attempts: LoadedAttempt[];
};

function toCaptionListing(listing: ListingForCaption): CaptionListing {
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
 * Best-effort worker kick so happy-path posts go out in seconds instead of
 * waiting for the next cron minute. `after()` keeps the serverless function
 * alive until the fetch resolves; outside a request scope (tests, scripts)
 * it throws and we fall back to a floating fetch. Failures are irrelevant —
 * the cron picks the job up anyway.
 */
function kickWorker(): void {
  const kick = () =>
    fetch(siteUrl(WORKER_PATH), {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.JOBS_SECRET ?? ""}` },
    }).then(
      () => undefined,
      () => undefined,
    );
  try {
    after(kick);
  } catch {
    void kick();
  }
}

export interface EnqueueAutopostInput {
  listingId: string;
  agentId: string;
  trigger: AutopostTrigger;
  /** Reshare option: only channels whose latest attempt for this listing FAILED. */
  onlyFailed?: boolean;
}

/**
 * Creates a PENDING AutopostJob with one PENDING attempt per CONNECTED
 * channel (captions precomputed per platform), then kicks the worker.
 * Returns the job id, or null when there is nothing to do (no channels,
 * kill switch off, listing not published). NEVER throws: publishing must
 * not fail because autopost could not be scheduled.
 */
export async function enqueueAutopost(
  input: EnqueueAutopostInput,
): Promise<string | null> {
  try {
    return await enqueueAutopostInner(input);
  } catch (error) {
    logger.error("autopost.enqueue.failed", {
      listingId: input.listingId,
      agentId: input.agentId,
      trigger: input.trigger,
      error,
    });
    return null;
  }
}

async function enqueueAutopostInner(
  input: EnqueueAutopostInput,
): Promise<string | null> {
  // Kill switch: admin-set AppSetting; a missing row means enabled.
  const killSwitch = await db.appSetting.findUnique({
    where: { key: KILL_SWITCH_KEY },
  });
  if (killSwitch?.value === "false") return null;

  let accounts = await db.socialAccount.findMany({
    where: { agentId: input.agentId, status: "CONNECTED" },
    orderBy: { connectedAt: "asc" },
    select: { id: true, platform: true },
  });
  if (input.onlyFailed) {
    accounts = await filterToLatestFailed(input.listingId, accounts);
  }
  if (accounts.length === 0) return null;

  const listing = await db.listing.findUnique({
    where: { id: input.listingId },
    include: { city: true, district: true, province: true },
  });
  if (!listing || listing.status !== "PUBLISHED") return null;

  const captionListing = toCaptionListing(listing);
  const job = await db.autopostJob.create({
    data: {
      listingId: input.listingId,
      agentId: input.agentId,
      trigger: input.trigger,
      attempts: {
        create: accounts.map((account) => ({
          socialAccountId: account.id,
          captionText: composeCaption(captionListing, account.platform),
        })),
      },
    },
    select: { id: true },
  });

  kickWorker();
  return job.id;
}

/** Keeps only accounts whose LATEST attempt for this listing FAILED. */
async function filterToLatestFailed<T extends { id: string }>(
  listingId: string,
  accounts: T[],
): Promise<T[]> {
  const attempts = await db.autopostAttempt.findMany({
    where: {
      socialAccountId: { in: accounts.map((account) => account.id) },
      job: { listingId },
    },
    orderBy: { job: { createdAt: "desc" } },
    select: { socialAccountId: true, status: true },
  });
  const latestStatus = new Map<string, string>();
  for (const attempt of attempts) {
    if (!latestStatus.has(attempt.socialAccountId)) {
      latestStatus.set(attempt.socialAccountId, attempt.status);
    }
  }
  return accounts.filter((account) => latestStatus.get(account.id) === "FAILED");
}

// --- Worker ---------------------------------------------------------------

export interface WorkerCounts {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  abandoned: number;
}

function dueJobWhere(now: Date) {
  return {
    status: { in: ["PENDING", "RETRYING"] as ("PENDING" | "RETRYING")[] },
    runAfter: { lte: now },
    attemptCount: { lt: db.autopostJob.fields.maxAttempts },
    OR: [
      { lockedAt: null },
      { lockedAt: { lt: new Date(now.getTime() - STALE_LOCK_MS) } },
    ],
  };
}

/**
 * Atomic claim: updateMany re-checks the due condition, so of two workers
 * racing on the same row exactly one sees count === 1.
 */
async function claimNextDueJob(now: Date): Promise<string | null> {
  const candidates = await db.autopostJob.findMany({
    where: dueJobWhere(now),
    orderBy: { runAfter: "asc" },
    take: CLAIM_BATCH,
    select: { id: true },
  });
  for (const candidate of candidates) {
    const claimed = await db.autopostJob.updateMany({
      where: { id: candidate.id, ...dueJobWhere(now) },
      data: { lockedAt: new Date() },
    });
    if (claimed.count === 1) return candidate.id;
  }
  return null;
}

const STALE_WORKER_MESSAGE = "Worker terhenti saat memproses";

/**
 * Recovers jobs a crashed worker left mid-flight: RENDERING/SENDING rows
 * whose lock is older than STALE_LOCK_MS go back to RETRYING with
 * attemptCount+1 (immediately due), or straight to FAILED when that was
 * their last attempt.
 *
 * A stale lock no longer risks a double post by itself: nulling lockedAt
 * here lets a second worker reclaim the job and stamp a NEW lockedAt, and
 * the first worker's captured lockedAt (its fence — see runJob's
 * conditional SENDING write) will then no longer match the row, so it
 * abandons instead of sending. That fence is what makes it safe to reclaim
 * a job whose "crash" was actually just a slow render still in progress.
 *
 * What the fence does NOT cover: a genuine crash between a successful
 * createPost and the SENT write is still a real double-post window, because
 * nothing records "sending started" durably — the conditional write only
 * fences against a DIFFERENT worker's claim, not against this same worker
 * dying after Zernio already accepted the post. Closing that needs an
 * outbox-style durable marker; out of scope for the MVP.
 */
async function recoverStaleLockedJobs(now: Date): Promise<void> {
  const staleBefore = new Date(now.getTime() - STALE_LOCK_MS);
  const staleWhere = {
    status: { in: ["RENDERING", "SENDING"] as ("RENDERING" | "SENDING")[] },
    lockedAt: { lt: staleBefore },
  };
  const stale = await db.autopostJob.findMany({
    where: staleWhere,
    select: { id: true, attemptCount: true, maxAttempts: true },
  });

  for (const job of stale) {
    const exhausted = job.attemptCount + 1 >= job.maxAttempts;
    // Conditional updateMany: of two workers racing on the same stale row
    // exactly one sees count === 1 (the winner nulls lockedAt).
    const recovered = await db.autopostJob.updateMany({
      where: { id: job.id, ...staleWhere },
      data: exhausted
        ? {
            status: "FAILED",
            attemptCount: { increment: 1 },
            error: STALE_WORKER_MESSAGE,
            completedAt: now,
            lockedAt: null,
          }
        : {
            status: "RETRYING",
            attemptCount: { increment: 1 },
            runAfter: now,
            lockedAt: null,
            error: STALE_WORKER_MESSAGE,
          },
    });
    if (recovered.count === 1 && exhausted) {
      await db.autopostAttempt.updateMany({
        where: { jobId: job.id, status: { in: ["PENDING", "SENT"] } },
        data: { status: "FAILED", errorMessage: SEND_FAILED_MESSAGE },
      });
    }
  }
}

/** Claims and processes up to CLAIM_BATCH due jobs, sequentially. */
export async function processDueAutopostJobs(): Promise<WorkerCounts> {
  await recoverStaleLockedJobs(new Date());
  const counts: WorkerCounts = {
    claimed: 0,
    sent: 0,
    retried: 0,
    failed: 0,
    abandoned: 0,
  };
  for (let i = 0; i < CLAIM_BATCH; i++) {
    const jobId = await claimNextDueJob(new Date());
    if (!jobId) break;
    counts.claimed += 1;
    const outcome = await processAutopostJob(jobId);
    counts[outcome] += 1;
  }
  return counts;
}

export type JobOutcome = "sent" | "retried" | "failed" | "abandoned";

/**
 * Runs one autopost job end to end: re-checks (listing published,
 * subscription, channels, plan quota) → video (reuse, render+upload, or
 * photo fallback on the final attempt) → one Zernio createPost for all
 * remaining channels. Transient errors schedule a backoff retry; a Zernio
 * 429 reschedules without consuming an attempt. If this job's lock was
 * recovered and reclaimed by another worker while this run was still
 * rendering/uploading, it returns "abandoned" without calling createPost or
 * touching the job (see the lockedAt fence in runJob).
 */
export async function processAutopostJob(jobId: string): Promise<JobOutcome> {
  const job = (await db.autopostJob.findUnique({
    where: { id: jobId },
    include: {
      listing: {
        include: {
          city: true,
          district: true,
          province: true,
          photos: { orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }] },
        },
      },
      attempts: {
        where: { status: "PENDING" },
        include: { socialAccount: true },
      },
    },
  })) as LoadedJob | null;
  if (!job) {
    logger.error("autopost.process.job_not_found", { jobId });
    return "failed";
  }

  try {
    return await runJob(job);
  } catch (error) {
    if (error instanceof ZernioRateLimitError) {
      // Not our fault and not a real failure: wait as instructed (clamped
      // to an hour) without consuming one of the job's attempts.
      const waitSeconds = Math.min(
        error.retryAfterSeconds,
        MAX_RATE_LIMIT_WAIT_SECONDS,
      );
      await db.autopostJob.update({
        where: { id: job.id },
        data: {
          status: "RETRYING",
          runAfter: new Date(Date.now() + waitSeconds * 1000),
          lockedAt: null,
        },
      });
      return "retried";
    }
    return scheduleRetryOrFail(job, error);
  }
}

async function runJob(job: LoadedJob): Promise<JobOutcome> {
  // 0. Kill switch re-check (it was already checked at enqueue, but the
  // admin may have flipped it while jobs were queued). Park the job WITHOUT
  // consuming an attempt so flipping the switch back on simply resumes it.
  const killSwitch = await db.appSetting.findUnique({
    where: { key: KILL_SWITCH_KEY },
  });
  if (killSwitch?.value === "false") {
    await db.autopostJob.update({
      where: { id: job.id },
      data: {
        runAfter: new Date(Date.now() + KILL_SWITCH_PARK_MS),
        lockedAt: null,
      },
    });
    logger.info("autopost.process.parked_kill_switch", { jobId: job.id });
    return "retried";
  }

  // 1. Conditions may have changed between enqueue and processing.
  if (job.listing.status !== "PUBLISHED") {
    return failJob(job.id, "Iklan tidak lagi berstatus terbit", {
      skipPending: "LISTING_UNPUBLISHED",
    });
  }
  const agent = await db.user.findUnique({
    where: { id: job.agentId },
    select: { suspendedAt: true },
  });
  if (!agent || agent.suspendedAt) {
    return failJob(job.id, AGENT_SUSPENDED_MESSAGE, {
      skipPending: "AGENT_SUSPENDED",
    });
  }
  try {
    await requireActiveSubscription(job.agentId);
  } catch (error) {
    if (error instanceof SubscriptionRequiredError) {
      return failJob(job.id, error.message, {
        skipPending: "SUBSCRIPTION_INACTIVE",
      });
    }
    throw error;
  }

  let remaining = job.attempts.filter(
    (attempt) => attempt.socialAccount.status === "CONNECTED",
  );
  const disconnected = job.attempts.filter(
    (attempt) => attempt.socialAccount.status !== "CONNECTED",
  );
  await skipAttempts(disconnected, "CHANNEL_DISCONNECTED");

  // Plan may have shrunk (downgrade/renewal on a smaller plan): keep the
  // oldest-connected channels within the cap, skip the excess.
  const plan = await getActivePlan(job.agentId);
  if (plan && remaining.length > plan.maxChannels) {
    const ordered = [...remaining].sort(
      (a, b) =>
        a.socialAccount.connectedAt.getTime() -
        b.socialAccount.connectedAt.getTime(),
    );
    await skipAttempts(ordered.slice(plan.maxChannels), "CHANNEL_QUOTA");
    remaining = ordered.slice(0, plan.maxChannels);
  }

  if (remaining.length === 0) {
    return failJob(job.id, "Semua channel dilewati — tidak ada yang dikirim");
  }

  // 2. Resolve what each channel should receive and split into the smallest
  // set of groups that can share one Zernio post. Zernio's createPost carries
  // ONE mediaItems array for every platform in the call, so a job sending
  // video to YouTube and images to Threads must issue two posts.
  const storedFormats = await loadPlatformFormats(job.agentId);
  const groups = groupByMedia(
    remaining,
    (attempt) => attempt.socialAccount.platform,
    (platform) => storedFormats.get(platform),
  );

  // 3. Build EVERY group's media before sending any of it. Building first
  // means a failure can still retry the whole job; if we sent as we built, a
  // later failure would re-send the groups that already went out.
  const built: { group: (typeof groups)[number]; media: BuiltMedia }[] = [];
  const buildFailures: { group: (typeof groups)[number]; error: unknown }[] = [];

  for (const group of groups) {
    try {
      built.push({ group, media: await buildGroupMedia(job, group.format) });
    } catch (error) {
      const salvage = await salvageVideoGroup(job, group, error);
      if (salvage?.media) {
        built.push({ group: salvage.group, media: salvage.media });
        continue;
      }
      logger.error("autopost.process.media_build_failed", {
        jobId: job.id,
        group: group.key,
        error,
      });
      // salvage.group has already had its video-only channels skipped, so
      // only the channels that could still have posted are failed here.
      buildFailures.push({ group: salvage?.group ?? group, error });
    }
  }

  if (built.length === 0) {
    // Nothing to send at all. Retry the whole job while attempts remain —
    // no group was sent, so a retry cannot double-post.
    const error = buildFailures[0]?.error ?? new Error("Tidak ada media untuk dikirim");
    if (job.attemptCount + 1 < job.maxAttempts) {
      return scheduleRetryOrFail(job, error);
    }
    await failAttempts(
      buildFailures.flatMap((failure) => failure.group.members),
      mediaErrorMessage(error),
    );
    return failJob(job.id, mediaErrorMessage(error));
  }

  // At least one group built. Send those NOW and fail the rest rather than
  // retrying: a retry would re-send the groups that are about to go out.
  // This is the isolation the issue asks for — one platform's overlay
  // failing must not stop the platforms whose media is ready.
  for (const failure of buildFailures) {
    await failAttempts(failure.group.members, mediaErrorMessage(failure.error));
  }

  // 4. Claim the send. Conditional on the lockedAt this job was loaded with
  // (job.lockedAt, captured back in processAutopostJob):
  // recoverStaleLockedJobs always nulls lockedAt before a reclaim stamps a
  // NEW one, so if the row's lockedAt no longer matches what we read,
  // recovery (a false-positive "crashed worker" on a slow render) plus a
  // reclaim happened while we were rendering/uploading. Another worker now
  // owns this job — abandon rather than double-post. Same
  // conditional-updateMany idiom as claimNextDueJob/recoverStaleLockedJobs.
  const sendingClaim = await db.autopostJob.updateMany({
    where: { id: job.id, lockedAt: job.lockedAt },
    data: { status: "SENDING" },
  });
  if (sendingClaim.count === 0) {
    logger.error("autopost.process.lock_lost", { jobId: job.id });
    return "abandoned";
  }

  // 5. One createPost per group. A group that fails to send fails only its
  // own attempts; the others still go out.
  const captionListing = toCaptionListing(job.listing);
  let sentGroups = 0;
  let lastSendError: unknown = null;

  for (const { group, media } of built) {
    const hasTiktok = group.members.some(
      (attempt) => attempt.socialAccount.platform === "TIKTOK",
    );
    try {
      const { postId } = await createPost({
        content: composeCaption(captionListing, "FACEBOOK"),
        platforms: group.members.map((attempt) => ({
          platform: toZernioPlatform(attempt.socialAccount.platform),
          accountId: attempt.socialAccount.zernioAccountId,
          customContent: attempt.captionText,
          ...(attempt.socialAccount.platform === "YOUTUBE"
            ? {
                platformSpecificData: {
                  title: youtubeTitle(captionListing),
                  visibility: "public",
                },
              }
            : {}),
        })),
        mediaItems: media.items,
        publishNow: true,
        ...(hasTiktok ? { tiktokSettings: tiktokSettings() } : {}),
      });

      // The post id lives on the ATTEMPT: one job now spans several posts,
      // and both the webhook and the reconciler resolve work through it.
      await db.autopostAttempt.updateMany({
        where: { id: { in: group.members.map((attempt) => attempt.id) } },
        data: { status: "SENT", zernioPostId: postId },
      });
      sentGroups += 1;
    } catch (error) {
      // A rate limit is not a failure: park the whole job and retry without
      // consuming an attempt (processAutopostJob catches this). Only safe
      // while nothing has been sent — once a group is out, retrying the job
      // would post it a second time, so the rest fail instead.
      if (error instanceof ZernioRateLimitError && sentGroups === 0) throw error;
      lastSendError = error;
      logger.error("autopost.process.group_send_failed", {
        jobId: job.id,
        group: group.key,
        error,
      });
      await failAttempts(group.members, SEND_FAILED_MESSAGE);
    }
  }

  if (sentGroups === 0) {
    return scheduleRetryOrFail(job, lastSendError ?? new Error("Pengiriman gagal"));
  }

  await db.autopostJob.update({
    where: { id: job.id },
    data: { status: "SENT", lockedAt: null, error: null },
  });
  // From here the P5a webhooks (post.published/failed/partial, keyed by the
  // attempts' zernioPostId) flip the attempts to POSTED/FAILED and finish
  // the job.
  return "sent";
}

/** Reads the agent's per-platform choices; absent rows mean the default. */
async function loadPlatformFormats(
  agentId: string,
): Promise<Map<SocialPlatform, PlatformFormat>> {
  const rows = await db.agentPlatformFormat.findMany({
    where: { agentId },
    select: { platform: true, mediaFormat: true, overlayTemplate: true },
  });
  return new Map(
    rows.map((row) => [
      row.platform,
      { mediaFormat: row.mediaFormat, overlayTemplate: row.overlayTemplate },
    ]),
  );
}

interface BuiltMedia {
  items: ZernioCreatePostInput["mediaItems"];
}

/** Media for one group. Throws so the caller can isolate the failure. */
async function buildGroupMedia(
  job: LoadedJob,
  format: PlatformFormat,
): Promise<BuiltMedia> {
  if (format.mediaFormat === "VIDEO") {
    return { items: [{ url: await ensureListingVideo(job), type: "video" }] };
  }

  if (job.listing.photos.length === 0) {
    throw new Error(NO_PHOTOS_MESSAGE);
  }
  const photos = job.listing.photos.slice(0, MAX_POST_IMAGES);

  if (format.overlayTemplate === "NONE") {
    // The original Cloudinary URLs, posted as they are. Nothing is
    // downloaded, composited or re-uploaded, so an overlay-free image post
    // cannot possibly modify the agent's photos.
    return {
      items: photos.map((photo) => ({ url: photo.secureUrl, type: "image" as const })),
    };
  }

  const rendered = await renderListingImages({
    photoUrls: photos.map((photo) => photo.secureUrl),
    template: format.overlayTemplate,
    agentId: job.agentId,
    listing: job.listing,
  });

  // Recorded BEFORE the post goes out, and appended rather than replaced: a
  // retry renders a fresh set, and overwriting would strand the previous
  // one exactly as it was stranded before this existed.
  await db.autopostJob.update({
    where: { id: job.id },
    data: {
      imagePublicIds: {
        push: rendered.map((image) => image.publicId),
      },
    },
  });

  return {
    items: rendered.map((image) => ({ url: image.url, type: "image" as const })),
  };
}

/**
 * Last-ditch degradation for a video group whose render failed: post the
 * photos instead of nothing.
 *
 * Only on the FINAL attempt — earlier failures still retry the whole job
 * with backoff, because a render failure is usually transient and the reel
 * is what the agent asked for. Video-only channels (YouTube) cannot take an
 * image post and are skipped with a reason rather than dragged along.
 *
 * Returns null when it does not apply. When it applies but there are no
 * photos to fall back to, it still returns the REDUCED group (video-only
 * channels already skipped) with no media, so the caller fails only the
 * channels that could plausibly have posted.
 */
async function salvageVideoGroup(
  job: LoadedJob,
  group: MediaGroup<LoadedAttempt>,
  error: unknown,
): Promise<{
  group: MediaGroup<LoadedAttempt>;
  media: BuiltMedia | null;
} | null> {
  if (group.format.mediaFormat !== "VIDEO") return null;
  if (job.attemptCount + 1 < job.maxAttempts) return null;

  // The render failed, so a video-only channel has nothing to post either
  // way — skip it with a reason rather than reporting it as a failure.
  const videoOnly = group.members.filter((attempt) =>
    isVideoOnly(attempt.socialAccount.platform),
  );
  const rest = group.members.filter(
    (attempt) => !isVideoOnly(attempt.socialAccount.platform),
  );
  await skipAttempts(videoOnly, "VIDEO_RENDER_FAILED");
  const reduced = { ...group, members: rest };

  if (rest.length === 0 || job.listing.photos.length === 0) {
    return { group: reduced, media: null };
  }

  logger.error("autopost.process.render_failed_photo_fallback", {
    jobId: job.id,
    error,
  });
  return {
    group: reduced,
    media: {
      items: job.listing.photos
        .slice(0, MAX_POST_IMAGES)
        .map((photo) => ({ url: photo.secureUrl, type: "image" as const })),
    },
  };
}

function mediaErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Marks attempts FAILED with a reason, leaving other groups untouched. */
async function failAttempts(
  attempts: { id: string }[],
  message: string,
): Promise<void> {
  if (attempts.length === 0) return;
  await db.autopostAttempt.updateMany({
    where: { id: { in: attempts.map((attempt) => attempt.id) } },
    data: { status: "FAILED", errorMessage: message.slice(0, 500) },
  });
}

/**
 * Returns the video URL for this post. An agent-supplied `videoUrl` still
 * wins; otherwise a fresh reel is rendered EVERY time.
 *
 * There is deliberately no cache: the reel's overlay is per-agent and its
 * media order is shuffled per build, so reuse would post identical footage
 * on every repost. The previous generatedVideoUrl/videoRenderedAt reuse was
 * removed with this change.
 */
async function ensureListingVideo(job: LoadedJob): Promise<string> {
  const { listing } = job;
  if (listing.videoUrl) return listing.videoUrl;
  if (listing.photos.length === 0) {
    throw new Error(NO_PHOTOS_MESSAGE);
  }

  await db.autopostJob.update({
    where: { id: job.id },
    data: { status: "RENDERING" },
  });

  return renderAndUploadReel(job);
}

/**
 * Renders (or, under the E2E stub, fakes) a reel, uploads it, and persists
 * its Cloudinary `public_id` on the job before returning the delivery URL.
 * The job — not the per-channel AutopostAttempt — owns this id: one video is
 * rendered per job and posted to every remaining channel. Recording it here
 * is what makes a future reclamation job possible without falling back to
 * `publicIdFromDeliveryUrl`'s best-effort URL reversal (see
 * `src/lib/cloudinary.ts`) — this id is exact, captured at upload time.
 */
async function renderAndUploadReel(job: LoadedJob): Promise<string> {
  const { url, publicId } = await renderAndUpload(job);
  const superseded = job.videoPublicId;

  // Record the new id FIRST: if the destroy below fails we would rather leak
  // one asset than lose the id of the one we just uploaded.
  await db.autopostJob.update({
    where: { id: job.id },
    data: { videoPublicId: publicId },
  });

  // A retried job renders again, and the row holds only ONE id — so without
  // this the superseded asset becomes unreachable to the reclamation pass,
  // which only ever sees the current id. With backoff [1,5,25] a job can
  // render several times, orphaning a ~23MB video each round.
  if (superseded && superseded !== publicId) {
    try {
      await destroyAssetById(superseded, "video");
    } catch (error) {
      logger.error("autopost.render.superseded_video_destroy_failed", {
        jobId: job.id,
        publicId: superseded,
        error,
      });
    }
  }

  return url;
}

async function renderAndUpload(job: LoadedJob) {
  // E2E stub (mirrors upload.ts): never spawn ffmpeg in Playwright runs.
  if (process.env.E2E_FAKE_RENDER === "1") {
    return uploadListingVideo("");
  }

  const { listing } = job;
  const [config, profile] = await Promise.all([
    db.agentPostingConfig.findUnique({ where: { agentId: job.agentId } }),
    db.agentProfile.findUnique({
      where: { userId: job.agentId },
      select: { whatsappPhone: true },
    }),
  ]);

  const priceText = config?.hidePrice
    ? null
    : `${formatRupiahShort(listing.priceIdr)}${listingPriceSuffix(
        listing.priceUnit,
        listing.purpose,
        listing.rentPeriod,
      )}`;

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "listing-video-"));
  try {
    const outPath = path.join(tmpDir, "reel.mp4");
    await renderListingReel({
      photos: listing.photos.map((photo) => ({ url: photo.secureUrl })),
      overlay: {
        title: listing.title,
        priceText,
        whatsappNumber: profile?.whatsappPhone ?? null,
        watermark: config?.watermarkText ?? null,
      },
      audioCategory: config?.audioCategory ?? null,
      outPath,
    });
    return await uploadListingVideo(outPath);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

async function skipAttempts(
  attempts: { id: string }[],
  skipReason: string,
): Promise<void> {
  if (attempts.length === 0) return;
  await db.autopostAttempt.updateMany({
    where: { id: { in: attempts.map((attempt) => attempt.id) } },
    data: { status: "SKIPPED", skipReason },
  });
}

async function failJob(
  jobId: string,
  reason: string,
  options: { skipPending?: string } = {},
): Promise<"failed"> {
  await db.autopostJob.update({
    where: { id: jobId },
    data: {
      status: "FAILED",
      error: reason,
      completedAt: new Date(),
      lockedAt: null,
    },
  });
  if (options.skipPending) {
    await db.autopostAttempt.updateMany({
      where: { jobId, status: "PENDING" },
      data: { status: "SKIPPED", skipReason: options.skipPending },
    });
  }
  return "failed";
}

const ERROR_HEAD = 150;
const ERROR_TAIL = 350;

/**
 * Keeps both ends of a long error message rather than the first 500 chars.
 *
 * ffmpeg prints a ~1.5 KB build banner before anything useful, so a
 * head-only truncation stored the banner and discarded the actual failure —
 * every render error read identically as "ffmpeg failed: ffmpeg version
 * 7.0.2-static ... configuration: --enable-gpl ...", and diagnosing one
 * meant going to the worker logs. The head still identifies the kind of
 * error; the tail is where the actionable line lives.
 */
function truncateForStorage(message: string): string {
  if (message.length <= ERROR_HEAD + ERROR_TAIL) return message;
  return `${message.slice(0, ERROR_HEAD)} […] ${message.slice(-ERROR_TAIL)}`;
}

async function scheduleRetryOrFail(
  job: Pick<AutopostJob, "id" | "attemptCount" | "maxAttempts">,
  error: unknown,
): Promise<JobOutcome> {
  const attemptCount = job.attemptCount + 1;
  const message = truncateForStorage(
    error instanceof Error ? error.message : String(error),
  );
  logger.error("autopost.process.attempt_failed", {
    jobId: job.id,
    attemptCount,
    maxAttempts: job.maxAttempts,
    error,
  });

  if (attemptCount < job.maxAttempts) {
    await db.autopostJob.update({
      where: { id: job.id },
      data: {
        status: "RETRYING",
        attemptCount,
        runAfter: new Date(Date.now() + backoffMs(attemptCount)),
        lockedAt: null,
        error: message,
      },
    });
    return "retried";
  }

  await db.autopostJob.update({
    where: { id: job.id },
    data: {
      status: "FAILED",
      attemptCount,
      error: message,
      completedAt: new Date(),
      lockedAt: null,
    },
  });
  await db.autopostAttempt.updateMany({
    where: { jobId: job.id, status: { in: ["PENDING", "SENT"] } },
    data: { status: "FAILED", errorMessage: SEND_FAILED_MESSAGE },
  });
  return "failed";
}

// --- Reconciliation ---------------------------------------------------------

/**
 * Safety net for lost webhooks: polls Zernio for jobs stuck in SENT for
 * over 2 hours and maps the polled status onto the job/attempts (webhook
 * results — POSTED attempts — are never overwritten). Jobs still unknown
 * after 24 hours are closed as failed-unknown. Uses createdAt as the "sent
 * at" proxy: a job reaches SENT within ~31 minutes of creation worst-case
 * (1m + 5m + 25m backoff), well inside the 2 h window.
 */
export async function reconcileStaleJobs(
  now: Date = new Date(),
): Promise<{ reconciled: number }> {
  const jobs = await db.autopostJob.findMany({
    where: {
      status: "SENT",
      createdAt: { lt: new Date(now.getTime() - RECONCILE_AFTER_MS) },
      // A job spans one Zernio post per media group, so the ids live on the
      // attempts. Only jobs with something actually sent can be polled.
      attempts: { some: { status: "SENT", zernioPostId: { not: null } } },
    },
    orderBy: { createdAt: "asc" },
    take: RECONCILE_BATCH,
    select: {
      id: true,
      createdAt: true,
      attempts: {
        where: { status: "SENT", zernioPostId: { not: null } },
        select: { zernioPostId: true },
      },
    },
  });

  let reconciled = 0;
  for (const job of jobs) {
    const postIds = [
      ...new Set(job.attempts.map((attempt) => attempt.zernioPostId!)),
    ];
    let settledAny = false;
    let unknownPosts = 0;

    for (const postId of postIds) {
      let status: string | undefined;
      let results: ZernioPostResult[] = [];
      try {
        const polled = await getPost(postId);
        status = polled.status?.toLowerCase();
        results = polled.results;
      } catch (error) {
        logger.error("autopost.reconcile.get_post_failed", {
          jobId: job.id,
          postId,
          error,
        });
      }

      if (status === "published") {
        await db.autopostAttempt.updateMany({
          where: { jobId: job.id, zernioPostId: postId, status: "SENT" },
          data: { status: "POSTED", postedAt: new Date() },
        });
        settledAny = true;
      } else if (status === "failed") {
        await db.autopostAttempt.updateMany({
          where: { jobId: job.id, zernioPostId: postId, status: "SENT" },
          data: {
            status: "FAILED",
            errorMessage: "Gagal diposting oleh Zernio",
          },
        });
        settledAny = true;
      } else if (status === "partial") {
        // A closed post must not leave attempts stuck in SENT ("Terkirim")
        // forever: settle each leftover from the polled per-platform results
        // (POSTED when its result says published, FAILED-unknown otherwise).
        // Webhook-set POSTED/FAILED rows are never touched.
        await settleSentAttempts(job.id, postId, results);
        settledAny = true;
      } else if (job.createdAt.getTime() < now.getTime() - GIVE_UP_AFTER_MS) {
        await db.autopostAttempt.updateMany({
          where: { jobId: job.id, zernioPostId: postId, status: "SENT" },
          data: { status: "FAILED", errorMessage: UNKNOWN_STATUS_MESSAGE },
        });
        settledAny = true;
      } else {
        unknownPosts += 1;
      }
    }

    // The job closes only once every one of its posts has reported —
    // otherwise a two-post job would be marked complete off the first
    // answer, while the second was still in flight.
    if (settledAny && unknownPosts === 0) {
      await closeReconciledJob(job.id);
      reconciled += 1;
    }
  }
  return { reconciled };
}

/**
 * Derives a reconciled job's final status from its attempts: COMPLETED when
 * anything posted, PARTIAL when some did and some did not, FAILED when
 * nothing did.
 */
async function closeReconciledJob(jobId: string): Promise<void> {
  const [posted, failed] = await Promise.all([
    db.autopostAttempt.count({ where: { jobId, status: "POSTED" } }),
    db.autopostAttempt.count({ where: { jobId, status: "FAILED" } }),
  ]);
  const status =
    posted > 0 ? (failed > 0 ? "PARTIAL" : "COMPLETED") : "FAILED";
  await db.autopostJob.update({
    where: { id: jobId },
    data: {
      status,
      completedAt: new Date(),
      ...(posted === 0 ? { error: UNKNOWN_STATUS_MESSAGE } : {}),
    },
  });
}

/** True when a polled per-platform result reports a successful publish. */
function isPublishedResult(result: ZernioPostResult): boolean {
  if (typeof result.success === "boolean") return result.success;
  if (result.error) return false;
  return ["published", "posted", "success"].includes(
    result.status?.toLowerCase() ?? "",
  );
}

/**
 * Settles the leftover SENT attempts of a job that reconcile just closed:
 * POSTED when the polled per-platform result (matched by zernioAccountId)
 * says published, otherwise FAILED "Status tidak diketahui — cek di Zernio"
 * (also when polling returned no per-account detail at all).
 */
async function settleSentAttempts(
  jobId: string,
  zernioPostId: string,
  results: ZernioPostResult[],
): Promise<void> {
  const sent = await db.autopostAttempt.findMany({
    where: { jobId, zernioPostId, status: "SENT" },
    select: {
      id: true,
      socialAccount: { select: { zernioAccountId: true } },
    },
  });
  const resultByAccountId = new Map(
    results.map((result) => [result.accountId, result]),
  );

  for (const attempt of sent) {
    const result = resultByAccountId.get(attempt.socialAccount.zernioAccountId);
    if (result && isPublishedResult(result)) {
      await db.autopostAttempt.update({
        where: { id: attempt.id },
        data: {
          status: "POSTED",
          platformPostUrl: result.postUrl ?? null,
          postedAt: new Date(),
        },
      });
    } else {
      await db.autopostAttempt.update({
        where: { id: attempt.id },
        data: { status: "FAILED", errorMessage: UNKNOWN_STATUS_MESSAGE },
      });
    }
  }
}
