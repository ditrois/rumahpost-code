import { describe, expect, it } from "vitest";

import { backoffMs } from "@/lib/social/autopost";

describe("backoffMs", () => {
  it("follows the 1m / 5m / 25m schedule keyed by the attempt count", () => {
    expect(backoffMs(1)).toBe(60_000);
    expect(backoffMs(2)).toBe(5 * 60_000);
    expect(backoffMs(3)).toBe(25 * 60_000);
  });

  it("clamps out-of-range attempt counts to the schedule bounds", () => {
    expect(backoffMs(0)).toBe(60_000);
    expect(backoffMs(4)).toBe(25 * 60_000);
    expect(backoffMs(99)).toBe(25 * 60_000);
  });
});
