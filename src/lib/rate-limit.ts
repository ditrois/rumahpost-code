/**
 * Fixed-window rate limiter keyed on (bucket, key), backed by an in-memory
 * Map.
 *
 * LIMITATION: state lives in this Node process only. On serverless /
 * multi-instance deploys each instance counts separately, so the effective
 * ceiling is `limit × instances` — acceptable as an MVP abuse brake for
 * auth endpoints and webhooks. For a hard cross-instance guarantee, swap
 * the Map for Upstash Redis (`@upstash/ratelimit` fixed window; the
 * UPSTASH_REDIS_REST_* env vars are already reserved in .env.example)
 * keeping this call signature.
 *
 * Escape hatch: RATE_LIMIT_DISABLED=1 turns enforcement off — used by the
 * e2e suite, which fires many logins/registrations from one IP.
 */

export class RateLimitError extends Error {
  constructor() {
    super("Terlalu banyak percobaan. Coba lagi nanti.");
    this.name = "RateLimitError";
  }
}

export interface RateLimitOptions {
  /** Max calls allowed per window. */
  limit: number;
  /** Fixed window length in milliseconds. */
  windowMs: number;
}

interface WindowState {
  resetAt: number;
  count: number;
}

const windows = new Map<string, WindowState>();

// Memory bound: when the map grows past this, expired windows are swept
// before inserting. Live entries are never evicted early.
const SWEEP_THRESHOLD = 10_000;

function sweepExpired(now: number): void {
  for (const [key, state] of windows) {
    if (now >= state.resetAt) windows.delete(key);
  }
}

/**
 * Counts one call for (bucket, key) and throws RateLimitError once the
 * fixed window holds more than `limit` calls.
 */
export function enforceRateLimit(
  bucket: string,
  key: string,
  { limit, windowMs }: RateLimitOptions,
): void {
  if (process.env.RATE_LIMIT_DISABLED === "1") return;

  const now = Date.now();
  const mapKey = `${bucket}:${key}`;
  const state = windows.get(mapKey);

  if (!state || now >= state.resetAt) {
    if (windows.size >= SWEEP_THRESHOLD) sweepExpired(now);
    windows.set(mapKey, { resetAt: now + windowMs, count: 1 });
    return;
  }

  state.count += 1;
  if (state.count > limit) throw new RateLimitError();
}

/**
 * Client IP for rate-limit keys: the first hop of x-forwarded-for (the
 * client address as recorded by the platform edge, e.g. Vercel). Falls
 * back to "unknown" for direct connections without the header — those all
 * share one key, which only matters in local dev (see RATE_LIMIT_DISABLED).
 */
export function clientIpFrom(headers: Headers): string {
  const firstHop = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return firstHop || "unknown";
}
