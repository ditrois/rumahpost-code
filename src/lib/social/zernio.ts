import type { SocialPlatform } from "@prisma/client";

// Thin typed client for the Zernio social-posting API. This is the ONLY file
// that talks to Zernio — keep it vendor-shaped (their field names, their
// platform strings) so the rest of the app stays vendor-swappable.
//
// No retries here by design: callers own the retry policy (e.g. honoring
// ZernioRateLimitError.retryAfterSeconds from a background job).

const DEFAULT_BASE_URL = "https://zernio.com/api/v1";

/** Zernio's lowercase platform enum strings. */
export type ZernioPlatform =
  | "instagram"
  | "facebook"
  | "tiktok"
  | "twitter"
  | "threads"
  | "youtube";

const PLATFORM_TO_ZERNIO: Record<SocialPlatform, ZernioPlatform> = {
  INSTAGRAM: "instagram",
  FACEBOOK: "facebook",
  TIKTOK: "tiktok",
  TWITTER: "twitter",
  THREADS: "threads",
  YOUTUBE: "youtube",
};

const ZERNIO_TO_PLATFORM = new Map<string, SocialPlatform>(
  (
    Object.entries(PLATFORM_TO_ZERNIO) as [SocialPlatform, ZernioPlatform][]
  ).map(([ours, theirs]) => [theirs, ours]),
);

export function toZernioPlatform(platform: SocialPlatform): ZernioPlatform {
  return PLATFORM_TO_ZERNIO[platform];
}

/** Null for platform strings we do not support — callers must skip those. */
export function fromZernioPlatform(value: string): SocialPlatform | null {
  return ZERNIO_TO_PLATFORM.get(value) ?? null;
}

/** Any non-2xx Zernio response (except 429, see ZernioRateLimitError). */
export class ZernioApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly body: unknown;

  constructor(input: {
    status: number;
    message: string;
    code?: string;
    body?: unknown;
  }) {
    super(input.message);
    this.name = "ZernioApiError";
    this.status = input.status;
    this.code = input.code;
    this.body = input.body ?? null;
  }
}

/** 429 from Zernio (60 req/min free tier). Callers wait retryAfterSeconds. */
export class ZernioRateLimitError extends ZernioApiError {
  readonly retryAfterSeconds: number;

  constructor(input: { retryAfterSeconds: number; body?: unknown }) {
    super({
      status: 429,
      message: `Zernio rate limit exceeded, retry after ${input.retryAfterSeconds}s`,
      code: "rate_limited",
      body: input.body,
    });
    this.name = "ZernioRateLimitError";
    this.retryAfterSeconds = input.retryAfterSeconds;
  }
}

/** A connected channel inside a Zernio profile, shape-normalized. */
export interface ZernioAccount {
  accountId: string;
  /** Zernio platform string — map with fromZernioPlatform(). */
  platform: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface ZernioCreatePostInput {
  content: string;
  platforms: {
    platform: ZernioPlatform;
    accountId: string;
    customContent?: string;
    platformSpecificData?: Record<string, unknown>;
  }[];
  mediaItems: { url: string; type: "image" | "video" }[];
  publishNow: boolean;
  tiktokSettings?: Record<string, unknown>;
}

// Read at call time so tests and the e2e mock can override per-process.
function baseUrl(): string {
  return process.env.ZERNIO_API_BASE_URL ?? DEFAULT_BASE_URL;
}

function parseRetryAfter(header: string | null): number {
  const seconds = Number.parseInt(header ?? "", 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 60;
}

async function zernioFetch(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const response = await fetch(`${baseUrl()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${process.env.ZERNIO_API_KEY ?? ""}`,
      ...(init.body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (response.status === 429) {
    throw new ZernioRateLimitError({
      retryAfterSeconds: parseRetryAfter(response.headers.get("retry-after")),
      body,
    });
  }
  if (!response.ok) {
    const record = asRecord(body);
    // Error bodies use `message` on some endpoints and `error` on others
    // (e.g. POST /posts validation) — accept both.
    const message = record?.message ?? record?.error;
    throw new ZernioApiError({
      status: response.status,
      message:
        typeof message === "string"
          ? message
          : `Zernio request failed with status ${response.status}`,
      code: typeof record?.code === "string" ? record.code : undefined,
      body,
    });
  }
  return body;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Zernio responses are inconsistent about `_id` vs `id` — accept both. */
function extractId(value: unknown): string | null {
  const record = asRecord(value);
  const id = record?._id ?? record?.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function requireId(value: unknown, context: string): string {
  const id = extractId(value);
  if (!id) {
    throw new Error(`Zernio ${context} response is missing an _id/id`);
  }
  return id;
}

/**
 * Zernio wraps mutation/read responses in a named envelope, e.g.
 * `{ message, profile: {…} }` or `{ post: {…} }`. Returns the nested object
 * when present, otherwise the body itself (defensive: older captures showed
 * the resource at the top level).
 */
function unwrapEnvelope(
  body: unknown,
  key: string,
): Record<string, unknown> | null {
  const record = asRecord(body);
  return asRecord(record?.[key]) ?? record;
}

/** Creates the agent's Zernio profile (one per agent, holds their channels). */
export async function createProfile(
  name: string,
): Promise<{ profileId: string }> {
  const body = await zernioFetch("/profiles", {
    method: "POST",
    body: { name },
  });
  // Real response: 201 { message, profile: { _id, … } } — id nested.
  return { profileId: requireId(unwrapEnvelope(body, "profile"), "profile") };
}

/**
 * OAuth kick-off: returns the URL the agent's browser must visit to authorize
 * the platform. Zernio redirects back to `redirectUrl` with
 * `?profileId=…&accountId=…` on success.
 */
export async function getConnectUrl(input: {
  platform: SocialPlatform;
  profileId: string;
  redirectUrl: string;
}): Promise<{ authUrl: string }> {
  const query = new URLSearchParams({
    profileId: input.profileId,
    redirect_url: input.redirectUrl,
  });
  const body = await zernioFetch(
    `/connect/${toZernioPlatform(input.platform)}?${query}`,
  );
  const authUrl = asRecord(body)?.authUrl;
  if (typeof authUrl !== "string" || authUrl.length === 0) {
    throw new Error("Zernio connect response is missing an authUrl");
  }
  return { authUrl };
}

/** Lists connected accounts in a profile, dropping malformed entries. */
export async function listAccounts(
  profileId: string,
): Promise<ZernioAccount[]> {
  const query = new URLSearchParams({ profileId });
  const body = await zernioFetch(`/accounts?${query}`);

  const record = asRecord(body);
  const list = Array.isArray(body)
    ? body
    : Array.isArray(record?.accounts)
      ? record.accounts
      : Array.isArray(record?.data)
        ? record.data
        : [];

  const accounts: ZernioAccount[] = [];
  for (const entry of list) {
    const accountId = extractId(entry);
    const account = asRecord(entry);
    if (!accountId || !account) continue;
    const displayName = account.displayName ?? account.username;
    // The spec calls the avatar `profilePicture`; accept the legacy
    // `avatarUrl` name too.
    const avatarUrl = account.profilePicture ?? account.avatarUrl;
    accounts.push({
      accountId,
      platform: typeof account.platform === "string" ? account.platform : "",
      displayName: typeof displayName === "string" ? displayName : "",
      avatarUrl: typeof avatarUrl === "string" ? avatarUrl : null,
    });
  }
  return accounts;
}

/** Disconnects a channel (stops Zernio's per-account billing). */
export async function disconnectAccount(accountId: string): Promise<void> {
  await zernioFetch(`/accounts/${encodeURIComponent(accountId)}`, {
    method: "DELETE",
  });
}

/** Publishes a post across channels. P5b consumes this. */
export async function createPost(
  input: ZernioCreatePostInput,
): Promise<{ postId: string }> {
  const body = await zernioFetch("/posts", { method: "POST", body: input });
  // Real response: 201 { message, post: { _id, … } } — id nested.
  return { postId: requireId(unwrapEnvelope(body, "post"), "post") };
}

/** Per-platform outcome inside a polled post, shape-normalized. */
export interface ZernioPostResult {
  accountId: string;
  success?: boolean;
  status?: string;
  postUrl?: string;
  error?: string;
}

/**
 * The per-platform entries carry `accountId` either as a plain string or as
 * a POPULATED SocialAccount object (its `_id` is the account id) — accept
 * both.
 */
function extractAccountId(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  return extractId(value);
}

/**
 * Defensive parse of the post's per-platform outcomes. The real API returns
 * them as `platforms[]` ({ platform, accountId, status, platformPostUrl,
 * errorMessage, … }); the legacy mock shape used `results[]` ({ accountId,
 * success, postUrl|url, error }). Zernio may also omit the array entirely
 * (older posts, processing states) — callers must tolerate [].
 */
function extractPostResults(post: Record<string, unknown> | null): ZernioPostResult[] {
  const list = Array.isArray(post?.platforms)
    ? post.platforms
    : Array.isArray(post?.results)
      ? post.results
      : [];
  const results: ZernioPostResult[] = [];
  for (const entry of list) {
    const record = asRecord(entry);
    const accountId = extractAccountId(record?.accountId);
    if (!accountId) continue;
    const postUrl = record?.platformPostUrl ?? record?.postUrl ?? record?.url;
    const error = record?.errorMessage ?? record?.error;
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

/** Fetches a post's current state (status polling fallback for P5b). */
export async function getPost(
  postId: string,
): Promise<{ postId: string; status?: string; results: ZernioPostResult[] }> {
  const body = await zernioFetch(`/posts/${encodeURIComponent(postId)}`);
  // Real response: 200 { post: { _id, status, platforms: […] } }.
  const post = unwrapEnvelope(body, "post");
  const status = post?.status;
  return {
    postId: requireId(post, "post"),
    ...(typeof status === "string" ? { status } : {}),
    results: extractPostResults(post),
  };
}
