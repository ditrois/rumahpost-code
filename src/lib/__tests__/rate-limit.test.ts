import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clientIpFrom, enforceRateLimit, RateLimitError } from "@/lib/rate-limit";

// Each test uses its own bucket name — the limiter state is module-global,
// so unique buckets give per-test isolation without a reset hook.
let bucketId = 0;
function freshBucket() {
  bucketId += 1;
  return `test-bucket-${bucketId}`;
}

describe("enforceRateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-03T10:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("allows calls up to the limit and throws on the next one", () => {
    const bucket = freshBucket();
    for (let i = 0; i < 5; i++) {
      expect(() =>
        enforceRateLimit(bucket, "key", { limit: 5, windowMs: 60_000 }),
      ).not.toThrow();
    }
    expect(() =>
      enforceRateLimit(bucket, "key", { limit: 5, windowMs: 60_000 }),
    ).toThrow(RateLimitError);
  });

  it("throws the Indonesian rate-limit message", () => {
    const bucket = freshBucket();
    enforceRateLimit(bucket, "key", { limit: 1, windowMs: 60_000 });
    expect(() =>
      enforceRateLimit(bucket, "key", { limit: 1, windowMs: 60_000 }),
    ).toThrow("Terlalu banyak percobaan. Coba lagi nanti.");
  });

  it("resets the count when the window rolls over", () => {
    const bucket = freshBucket();
    const options = { limit: 2, windowMs: 60_000 };
    enforceRateLimit(bucket, "key", options);
    enforceRateLimit(bucket, "key", options);
    expect(() => enforceRateLimit(bucket, "key", options)).toThrow(
      RateLimitError,
    );

    // Still inside the same fixed window: blocked.
    vi.advanceTimersByTime(59_000);
    expect(() => enforceRateLimit(bucket, "key", options)).toThrow(
      RateLimitError,
    );

    // Window elapsed: a fresh window starts counting from zero.
    vi.advanceTimersByTime(1_000);
    expect(() => enforceRateLimit(bucket, "key", options)).not.toThrow();
    expect(() => enforceRateLimit(bucket, "key", options)).not.toThrow();
    expect(() => enforceRateLimit(bucket, "key", options)).toThrow(
      RateLimitError,
    );
  });

  it("counts keys independently within a bucket", () => {
    const bucket = freshBucket();
    const options = { limit: 1, windowMs: 60_000 };
    enforceRateLimit(bucket, "alice", options);
    expect(() => enforceRateLimit(bucket, "alice", options)).toThrow(
      RateLimitError,
    );
    // A different key is unaffected by alice's exhausted window.
    expect(() => enforceRateLimit(bucket, "bob", options)).not.toThrow();
  });

  it("counts the same key independently across buckets", () => {
    const bucketA = freshBucket();
    const bucketB = freshBucket();
    const options = { limit: 1, windowMs: 60_000 };
    enforceRateLimit(bucketA, "key", options);
    expect(() => enforceRateLimit(bucketA, "key", options)).toThrow(
      RateLimitError,
    );
    expect(() => enforceRateLimit(bucketB, "key", options)).not.toThrow();
  });

  it("is a no-op when RATE_LIMIT_DISABLED=1 (e2e/dev escape hatch)", () => {
    vi.stubEnv("RATE_LIMIT_DISABLED", "1");
    const bucket = freshBucket();
    for (let i = 0; i < 10; i++) {
      expect(() =>
        enforceRateLimit(bucket, "key", { limit: 1, windowMs: 60_000 }),
      ).not.toThrow();
    }
  });
});

describe("clientIpFrom", () => {
  it("returns the first hop of x-forwarded-for", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2",
    });
    expect(clientIpFrom(headers)).toBe("203.0.113.7");
  });

  it("trims whitespace around the first hop", () => {
    const headers = new Headers({ "x-forwarded-for": "  203.0.113.7 ,10.0.0.1" });
    expect(clientIpFrom(headers)).toBe("203.0.113.7");
  });

  it("falls back to 'unknown' when the header is missing or empty", () => {
    expect(clientIpFrom(new Headers())).toBe("unknown");
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "" }))).toBe(
      "unknown",
    );
  });
});
