import { describe, expect, it } from "vitest";

import {
  dayWindowUtc,
  maxSlotsPerDay,
  MIN_GAP_MINUTES,
  pickSlotsForDay,
  QUANTUM_MINUTES,
  seededRandom,
  WINDOW_END_HOUR,
  WINDOW_START_HOUR,
} from "@/lib/posting/slot-generator";

const JAKARTA = "Asia/Jakarta";
const DATE = new Date("2026-08-05T00:00:00.000Z");

/** Hour-of-day in the given timezone, as a float (e.g. 7.5 for 07:30). */
function localHour(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")!.value);
  const minute = Number(parts.find((p) => p.type === "minute")!.value);
  return hour + minute / 60;
}

describe("pickSlotsForDay", () => {
  it("returns nothing for a non-positive count", () => {
    expect(pickSlotsForDay(0, DATE, JAKARTA)).toEqual([]);
    expect(pickSlotsForDay(-3, DATE, JAKARTA)).toEqual([]);
  });

  it("returns exactly the requested number of slots", () => {
    expect(pickSlotsForDay(3, DATE, JAKARTA)).toHaveLength(3);
  });

  it("puts every slot inside the local posting window", () => {
    for (const slot of pickSlotsForDay(5, DATE, JAKARTA)) {
      const hour = localHour(slot, JAKARTA);
      expect(hour).toBeGreaterThanOrEqual(WINDOW_START_HOUR);
      expect(hour).toBeLessThan(WINDOW_END_HOUR);
    }
  });

  it("aligns every slot to the 5-minute grid", () => {
    for (const slot of pickSlotsForDay(6, DATE, JAKARTA)) {
      expect(slot.getUTCMinutes() % QUANTUM_MINUTES).toBe(0);
      expect(slot.getUTCSeconds()).toBe(0);
      expect(slot.getUTCMilliseconds()).toBe(0);
    }
  });

  it("returns slots in ascending order", () => {
    const slots = pickSlotsForDay(6, DATE, JAKARTA);
    const times = slots.map((s) => s.getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it("keeps at least MIN_GAP_MINUTES between consecutive slots", () => {
    const slots = pickSlotsForDay(8, DATE, JAKARTA);
    for (let i = 1; i < slots.length; i++) {
      const gapMinutes = (slots[i]!.getTime() - slots[i - 1]!.getTime()) / 60_000;
      expect(gapMinutes).toBeGreaterThanOrEqual(MIN_GAP_MINUTES);
    }
  });

  it("clamps a count larger than the window can hold", () => {
    // Sampling WITH replacement is what makes this work: without it the
    // reduced range is too small to draw this many distinct values.
    const slots = pickSlotsForDay(500, DATE, JAKARTA);
    expect(slots).toHaveLength(maxSlotsPerDay());
    for (let i = 1; i < slots.length; i++) {
      const gapMinutes = (slots[i]!.getTime() - slots[i - 1]!.getTime()) / 60_000;
      expect(gapMinutes).toBeGreaterThanOrEqual(MIN_GAP_MINUTES);
    }
  });

  it("keeps slots inside the window when random() returns exactly 1", () => {
    // Math.random never returns 1, but a test double can; unclamped that
    // indexes past the reduced range and pushes the last slot out of the
    // 07:00-22:00 window.
    const slots = pickSlotsForDay(maxSlotsPerDay(), DATE, JAKARTA, () => 1);
    expect(slots).toHaveLength(maxSlotsPerDay());
    for (const slot of slots) {
      const hour = localHour(slot, JAKARTA);
      expect(hour).toBeGreaterThanOrEqual(WINDOW_START_HOUR);
      expect(hour).toBeLessThan(WINDOW_END_HOUR);
    }
  });

  it("rejects a timezone that observes DST instead of silently mis-placing slots", () => {
    // offsetMinutes resolves a zone's UTC offset once, with no second pass —
    // correct only for zones without DST. Nothing but the zod enum in
    // config.ts currently keeps a DST zone out, and that enum lives far from
    // this math. Widening it must not silently mis-place slots on a
    // transition day, so the generator itself has to refuse.
    expect(() => pickSlotsForDay(1, DATE, "America/New_York")).toThrow(/DST/i);
    expect(() => dayWindowUtc(DATE, "Europe/London")).toThrow(/DST/i);
  });

  it("keeps working for the DST-free zones the scheduler actually uses", () => {
    // Every zone AGENT_TIMEZONES (config.ts) currently allows must keep
    // working — this guard must reject DST zones without collaterally
    // rejecting Indonesia's three.
    for (const zone of ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"]) {
      expect(() => pickSlotsForDay(1, DATE, zone)).not.toThrow();
    }
  });

  it("honours the agent's timezone", () => {
    // Same local wall-clock window, different absolute instants.
    const jakarta = pickSlotsForDay(1, DATE, "Asia/Jakarta", () => 0);
    const jayapura = pickSlotsForDay(1, DATE, "Asia/Jayapura", () => 0);
    expect(jakarta[0]!.getTime()).not.toBe(jayapura[0]!.getTime());
    expect(localHour(jakarta[0]!, "Asia/Jakarta")).toBe(WINDOW_START_HOUR);
    expect(localHour(jayapura[0]!, "Asia/Jayapura")).toBe(WINDOW_START_HOUR);
  });
});

describe("seededRandom", () => {
  it("produces identical sequences for the same seed", () => {
    const a = seededRandom("agent-1:2026-08-05T00:00:00.000Z");
    const b = seededRandom("agent-1:2026-08-05T00:00:00.000Z");
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).toEqual(seqB);
  });

  it("produces different sequences for different seeds", () => {
    const a = seededRandom("agent-1:2026-08-05T00:00:00.000Z");
    const b = seededRandom("agent-2:2026-08-05T00:00:00.000Z");
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).not.toEqual(seqB);

    const c = seededRandom("agent-1:2026-08-06T00:00:00.000Z");
    const seqC = Array.from({ length: 10 }, () => c());
    expect(seqA).not.toEqual(seqC);
  });

  it("makes pickSlotsForDay deterministic across two independent calls", () => {
    const seedA = seededRandom("agent-1:2026-08-05T00:00:00.000Z");
    const seedB = seededRandom("agent-1:2026-08-05T00:00:00.000Z");
    const slotsA = pickSlotsForDay(3, DATE, JAKARTA, seedA);
    const slotsB = pickSlotsForDay(3, DATE, JAKARTA, seedB);
    expect(slotsA.map((d) => d.getTime())).toEqual(slotsB.map((d) => d.getTime()));
  });
});
