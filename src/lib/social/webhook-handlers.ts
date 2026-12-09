import { createHmac, timingSafeEqual } from "node:crypto";

import type { AutopostJobStatus, PrismaClient } from "@prisma/client";
import { z } from "zod";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

// Inbound Zernio webhook processing. Handlers take the prisma client as an
// argument (integration-testable) and must stay FAST: single-digit DB
// queries, no external calls — the route has to ACK within Zernio's 5 s.

/**
 * Constant-time check of `X-Zernio-Signature` = HMAC-SHA256 hex of the RAW
 * request body with the shared webhook secret.
 */
export function verifyZernioSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string,
): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");
  const provided = Buffer.from(signature, "utf8");
  const wanted = Buffer.from(expected, "utf8");
  if (provided.length !== wanted.length) return false;
  return timingSafeEqual(provided, wanted);
}

// Only id/event are load-bearing for storage; the rest is read defensively.
// Per the spec, post events nest their data under `post` ({ id, event,
// post: { id, …, platforms: […] }, timestamp }) and account events under
// `account`; the legacy assumption was data spread at the top level
// ({ postId, results, accountId, … }) — both shapes are accepted.
export const zernioWebhookEventSchema = z.looseObject({
  id: z.string().min(1),
  event: z.string().min(1),
});

export type ZernioWebhookEvent = z.infer<typeof zernioWebhookEventSchema>;

/** One per-channel outcome, normalized from either payload shape. */
interface PostResult {
  accountId: string;
  success?: boolean;
  status?: string;
  postUrl?: string;
  error?: string;
}

const POST_EVENT_TO_JOB_STATUS: Record<string, AutopostJobStatus> = {
  "post.published": "COMPLETED",
  "post.failed": "FAILED",
  "post.partial": "PARTIAL",
};

/**
 * Dispatches a freshly-stored webhook event. Unknown event types are a no-op
 * (the raw payload stays in webhook_events for later inspection).
 */
export async function handleWebhookEvent(
  db: PrismaClient,
  event: ZernioWebhookEvent,
): Promise<void> {
  if (event.event === "account.disconnected") {
    return handleAccountDisconnected(db, event);
  }
  if (event.event in POST_EVENT_TO_JOB_STATUS) {
    return handlePostResult(db, event);
  }
}

/** Zernio-side disconnect (revoked token, deleted page, …) → soft flip. */
async function handleAccountDisconnected(
  db: PrismaClient,
  event: ZernioWebhookEvent,
): Promise<void> {
  // Spec shape nests the id: { account: { accountId, … } }; the legacy
  // assumption was a top-level accountId — accept both.
  const accountId = event.accountId ?? asRecord(event.account)?.accountId;
  if (typeof accountId !== "string" || accountId.length === 0) return;
  // Guard on CONNECTED so replays never overwrite the original timestamp.
  await db.socialAccount.updateMany({
    where: { zernioAccountId: accountId, status: "CONNECTED" },
    data: { status: "DISCONNECTED", disconnectedAt: new Date() },
  });
}

/**
 * post.published | post.failed | post.partial → update the matching
 * AutopostJob and its per-channel attempts. The job may not exist yet in
 * P5a (posting ships in P5b) — tolerated silently.
 */
async function handlePostResult(
  db: PrismaClient,
  event: ZernioWebhookEvent,
): Promise<void> {
  const postId = extractPostId(event);
  if (!postId) return;

  // Attempts, not the job, own the post id: a job issues one Zernio post per
  // media group (video vs each overlay template), so one event describes only
  // part of the job.
  const attempts = await db.autopostAttempt.findMany({
    where: { zernioPostId: postId },
    select: {
      id: true,
      jobId: true,
      socialAccount: { select: { zernioAccountId: true } },
    },
  });
  if (attempts.length === 0) return;
  const jobId = attempts[0]!.jobId;

  const results = extractResults(event);
  if (results.length > 0) {
    const attemptByZernioAccountId = new Map(
      attempts.map((attempt) => [attempt.socialAccount.zernioAccountId, attempt]),
    );

    for (const result of results) {
      const attempt = attemptByZernioAccountId.get(result.accountId);
      if (!attempt) continue;
      if (isSuccessResult(result, event.event)) {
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
          data: {
            status: "FAILED",
            errorMessage: result.error ?? "Gagal diposting oleh Zernio",
          },
        });
      }
    }
  } else if (event.event === "post.failed") {
    // No per-channel detail: the whole post failed, so every attempt in it
    // did. Without this the attempts would sit in SENT forever and the job
    // could never settle.
    await db.autopostAttempt.updateMany({
      where: { id: { in: attempts.map((attempt) => attempt.id) } },
      data: { status: "FAILED", errorMessage: extractJobError(event) },
    });
  }

  await settleJob(db, jobId, event);
}

/**
 * Closes the job once NO attempt is still awaiting a result.
 *
 * A job can span several Zernio posts, so an event for one of them must not
 * complete the job while another is still in flight — that would report
 * success before the other post had even been accepted. The job's final
 * status is derived from its attempts rather than from the event: FAILED
 * only when nothing posted at all.
 */
async function settleJob(
  db: PrismaClient,
  jobId: string,
  event: ZernioWebhookEvent,
): Promise<void> {
  const pending = await db.autopostAttempt.count({
    where: { jobId, status: { in: ["PENDING", "SENT"] } },
  });
  if (pending > 0) return;

  // Derived from the attempts rather than from the event: with several
  // posts per job, one event's "published" says nothing about whether a
  // sibling post failed.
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
      ...(posted === 0 ? { error: extractJobError(event) } : {}),
    },
  });
}

function extractPostId(event: ZernioWebhookEvent): string | null {
  // Legacy shape: a top-level postId. Spec shape: nested { post: { id } }.
  if (typeof event.postId === "string" && event.postId.length > 0) {
    return event.postId;
  }
  const post = asRecord(event.post);
  if (post) {
    const id = post._id ?? post.id;
    if (typeof id === "string" && id.length > 0) return id;
  }
  return null;
}

/** `accountId` may be a plain string or a populated object with `_id`/`id`. */
function extractAccountId(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  const record = asRecord(value);
  const id = record?._id ?? record?.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

/**
 * Reads the per-channel outcomes from either shape: the spec's
 * `post.platforms[]` ({ platform, status, accountId, publishedUrl, error })
 * or the legacy top-level `results[]` ({ accountId, success, postUrl|url,
 * error }). Entries without a usable accountId are dropped.
 */
function extractResults(event: ZernioWebhookEvent): PostResult[] {
  const platforms = asRecord(event.post)?.platforms;
  const list = Array.isArray(event.results)
    ? event.results
    : Array.isArray(platforms)
      ? platforms
      : [];
  const results: PostResult[] = [];
  for (const entry of list) {
    const record = asRecord(entry);
    const accountId = extractAccountId(record?.accountId);
    if (!accountId) continue;
    const postUrl =
      record?.publishedUrl ??
      record?.platformPostUrl ??
      record?.postUrl ??
      record?.url;
    const error = record?.error ?? record?.errorMessage;
    results.push({
      accountId,
      ...(typeof record?.success === "boolean"
        ? { success: record.success }
        : {}),
      ...(typeof record?.status === "string" ? { status: record.status } : {}),
      ...(typeof postUrl === "string" ? { postUrl } : {}),
      ...(typeof error === "string" ? { error } : {}),
    });
  }
  return results;
}

function isSuccessResult(result: PostResult, eventType: string): boolean {
  if (typeof result.success === "boolean") return result.success;
  if (result.error) return false;
  if (result.status) {
    return ["published", "posted", "success"].includes(
      result.status.toLowerCase(),
    );
  }
  return eventType === "post.published";
}

function extractJobError(event: ZernioWebhookEvent): string {
  if (typeof event.error === "string" && event.error.length > 0) {
    return event.error;
  }
  const firstError = extractResults(event).find((result) => result.error);
  return firstError?.error ?? "Zernio melaporkan kegagalan posting";
}
