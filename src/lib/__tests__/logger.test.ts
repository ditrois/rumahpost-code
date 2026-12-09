import { afterEach, describe, expect, it, vi } from "vitest";

import { logger } from "@/lib/logger";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("logger", () => {
  it("writes one JSON line with level/event/time", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    logger.info("cron.run", { expired: 2 });

    expect(log).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(log.mock.calls[0][0] as string);
    expect(parsed).toMatchObject({ level: "info", event: "cron.run", expired: 2 });
    expect(new Date(parsed.time).getTime()).not.toBeNaN();
  });

  it("routes error level to console.error and serializes Error values", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    logger.error("job.failed", { jobId: "j1", error: new Error("boom") });

    expect(error).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(error.mock.calls[0][0] as string);
    expect(parsed.jobId).toBe("j1");
    expect(parsed.error).toMatchObject({ name: "Error", message: "boom" });
    expect(parsed.error.stack).toContain("boom");
  });

  it("keeps reserved fields when the context tries to clobber them", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    logger.warn("real.event", { event: "fake", level: "fake" });

    const parsed = JSON.parse(log.mock.calls[0][0] as string);
    expect(parsed.event).toBe("real.event");
    expect(parsed.level).toBe("warn");
  });

  it("stringifies BigInt context values instead of throwing", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    logger.info("listing.priced", { priceIdr: BigInt(1_500_000_000) });

    const parsed = JSON.parse(log.mock.calls[0][0] as string);
    expect(parsed.priceIdr).toBe("1500000000");
  });
});
