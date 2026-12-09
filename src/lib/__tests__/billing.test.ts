import { describe, it, expect } from "vitest";

import { computeActivation, generateUniqueCode } from "@/lib/billing";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("computeActivation()", () => {
  const now = new Date("2026-07-03T10:00:00.000Z");

  it("starts now when there is no current subscription", () => {
    const { startsAt, endsAt } = computeActivation(now, null, 30);
    expect(startsAt).toEqual(now);
    expect(endsAt).toEqual(new Date(now.getTime() + 30 * DAY_MS));
  });

  it("extends from the current end when an active subscription ends in the future (renewal never overlaps)", () => {
    const currentEndsAt = new Date(now.getTime() + 10 * DAY_MS);
    const { startsAt, endsAt } = computeActivation(now, currentEndsAt, 30);
    expect(startsAt).toEqual(currentEndsAt);
    expect(endsAt).toEqual(new Date(currentEndsAt.getTime() + 30 * DAY_MS));
  });

  it("starts now when the previous subscription already ended in the past", () => {
    const currentEndsAt = new Date(now.getTime() - 5 * DAY_MS);
    const { startsAt, endsAt } = computeActivation(now, currentEndsAt, 30);
    expect(startsAt).toEqual(now);
    expect(endsAt).toEqual(new Date(now.getTime() + 30 * DAY_MS));
  });

  it("starts now when the current subscription ends exactly now", () => {
    const { startsAt, endsAt } = computeActivation(now, new Date(now), 30);
    expect(startsAt).toEqual(now);
    expect(endsAt).toEqual(new Date(now.getTime() + 30 * DAY_MS));
  });
});

describe("generateUniqueCode()", () => {
  it("always returns an integer between 1 and 999", () => {
    for (let i = 0; i < 5000; i += 1) {
      const code = generateUniqueCode();
      expect(Number.isInteger(code)).toBe(true);
      expect(code).toBeGreaterThanOrEqual(1);
      expect(code).toBeLessThanOrEqual(999);
    }
  });

  it("covers a wide range of values (crypto-random, not constant)", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i += 1) seen.add(generateUniqueCode());
    expect(seen.size).toBeGreaterThan(500);
  });
});
