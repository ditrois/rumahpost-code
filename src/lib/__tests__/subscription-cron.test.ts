import { describe, it, expect } from "vitest";

import { daysLeft, isWithinReminderWindow } from "@/lib/subscription-cron";

const DAY_MS = 24 * 60 * 60 * 1000;
const now = new Date("2026-07-03T10:00:00.000Z");

describe("isWithinReminderWindow()", () => {
  it("is false well before the window opens", () => {
    const endsAt = new Date(now.getTime() + 8 * DAY_MS);
    expect(isWithinReminderWindow(now, endsAt, 7)).toBe(false);
  });

  it("is true exactly when the window opens (H-7)", () => {
    const endsAt = new Date(now.getTime() + 7 * DAY_MS);
    expect(isWithinReminderWindow(now, endsAt, 7)).toBe(true);
  });

  it("is true inside the window", () => {
    const endsAt = new Date(now.getTime() + 3 * DAY_MS);
    expect(isWithinReminderWindow(now, endsAt, 7)).toBe(true);
  });

  it("is false once endsAt has passed", () => {
    const endsAt = new Date(now.getTime() - 1);
    expect(isWithinReminderWindow(now, endsAt, 7)).toBe(false);
  });

  it("is false at endsAt itself (expiry, not reminder)", () => {
    expect(isWithinReminderWindow(now, new Date(now), 7)).toBe(false);
  });
});

describe("daysLeft()", () => {
  it("rounds partial days up", () => {
    const endsAt = new Date(now.getTime() + 6 * DAY_MS + 60_000);
    expect(daysLeft(now, endsAt)).toBe(7);
  });

  it("returns exact whole days", () => {
    const endsAt = new Date(now.getTime() + 1 * DAY_MS);
    expect(daysLeft(now, endsAt)).toBe(1);
  });

  it("never goes negative", () => {
    const endsAt = new Date(now.getTime() - 5 * DAY_MS);
    expect(daysLeft(now, endsAt)).toBe(0);
  });
});
