import { describe, expect, it } from "vitest";

import {
  buildMediaPlan,
  MAX_CLIP_SECONDS,
  MAX_CLIP_START_SECONDS,
  PHOTO_SECONDS,
  TARGET_SECONDS,
} from "@/lib/video/media-plan";

// `random` is injected so shuffling and clip start-windows are
// deterministic here; production passes Math.random. Note () => 0 still
// permutes (Fisher-Yates swaps every index toward 0) — it is a fixed
// random source, not a no-op.
const constantRandom = () => 0;

describe("buildMediaPlan", () => {
  it("returns an empty plan when there is no media", () => {
    expect(buildMediaPlan([], [], constantRandom)).toEqual([]);
  });

  it("fills exactly TARGET_SECONDS from photos alone", () => {
    const plan = buildMediaPlan(["a.jpg", "b.jpg", "c.jpg"], [], constantRandom);
    const total = plan.reduce((sum, s) => sum + s.duration, 0);
    expect(total).toBeCloseTo(TARGET_SECONDS, 5);
  });

  it("gives each photo PHOTO_SECONDS and loops them to fill", () => {
    const plan = buildMediaPlan(["a.jpg", "b.jpg"], [], constantRandom);
    expect(plan.length).toBe(TARGET_SECONDS / PHOTO_SECONDS);
    expect(plan.every((s) => s.type === "image")).toBe(true);
    expect(plan[0]!.duration).toBe(PHOTO_SECONDS);
    // Only two distinct photos exist, so they alternate.
    expect(new Set(plan.map((s) => s.path))).toEqual(new Set(["a.jpg", "b.jpg"]));
  });

  it("caps a long clip at MAX_CLIP_SECONDS", () => {
    const plan = buildMediaPlan([], [{ path: "v.mp4", duration: 30 }], constantRandom);
    expect(plan[0]!.duration).toBe(MAX_CLIP_SECONDS);
  });

  it("keeps a short clip at its own length", () => {
    const plan = buildMediaPlan([], [{ path: "v.mp4", duration: 4 }], constantRandom);
    expect(plan[0]!.duration).toBe(4);
  });

  it("picks a clip start window inside the source bounds", () => {
    // random() = 1 selects the latest permissible start.
    const plan = buildMediaPlan([], [{ path: "v.mp4", duration: 30 }], () => 1);
    const startAt = plan[0]!.startAt!;
    expect(startAt).toBeGreaterThanOrEqual(0);
    expect(startAt).toBeLessThanOrEqual(30 - MAX_CLIP_SECONDS);
  });

  it("never lets a clip's trim window run past the end of the source", () => {
    const plan = buildMediaPlan([], [{ path: "v.mp4", duration: 10 }], () => 1);
    const segment = plan[0]!;
    expect(segment.startAt! + segment.duration).toBeLessThanOrEqual(10);
  });

  it("caps startAt for a long source so output-side -ss can't blow the segment timeout", () => {
    // A 20-minute source is the exact pathological case from #33: uncapped,
    // random() = 1 would pick startAt near 1192s, needing ~20 minutes of
    // discard decode against a 60s segment timeout.
    const plan = buildMediaPlan(
      [],
      [{ path: "v.mp4", duration: 1200 }],
      () => 1,
    );
    const segment = plan[0]!;
    expect(segment.startAt).toBe(MAX_CLIP_START_SECONDS);
    expect(segment.startAt! + segment.duration).toBeLessThanOrEqual(1200);
  });

  it("still spans the full permissible range when the source is short enough for the cap not to bind", () => {
    // permissible range is [0, 27]: comfortably under MAX_CLIP_START_SECONDS,
    // so the cap must not shrink it — the clip should still be able to show
    // something other than its opening seconds on repeat posts.
    const shortEnough = 35;
    const permissibleMax = shortEnough - MAX_CLIP_SECONDS;
    expect(permissibleMax).toBeLessThan(MAX_CLIP_START_SECONDS);

    const atMax = buildMediaPlan(
      [],
      [{ path: "v.mp4", duration: shortEnough }],
      () => 1,
    );
    expect(atMax[0]!.startAt).toBeCloseTo(permissibleMax, 5);

    const atMin = buildMediaPlan(
      [],
      [{ path: "v.mp4", duration: shortEnough }],
      () => 0,
    );
    expect(atMin[0]!.startAt).toBe(0);
  });

  it("truncates the final segment so the total never exceeds the target", () => {
    // One 8s clip only: 60 / 8 = 7.5, so the last segment MUST be clamped to
    // the 4s remainder. A base set that divides 60 evenly would pass even
    // with the clamp deleted, so it must not divide evenly.
    const plan = buildMediaPlan([], [{ path: "v.mp4", duration: 8 }], constantRandom);
    const total = plan.reduce((sum, s) => sum + s.duration, 0);
    expect(total).toBeCloseTo(TARGET_SECONDS, 5);
    expect(plan).toHaveLength(8);
    expect(plan.at(-1)!.duration).toBeCloseTo(4, 5);
  });

  it("never emits a segment longer than its source clip", () => {
    // A sub-second clip must not be padded up to a 1s segment.
    const plan = buildMediaPlan([], [{ path: "v.mp4", duration: 0.5 }], constantRandom);
    for (const segment of plan) {
      expect(segment.duration).toBeLessThanOrEqual(0.5);
      expect((segment.startAt ?? 0) + segment.duration).toBeLessThanOrEqual(0.5);
    }
  });

  it("varies the order when the random source varies", () => {
    const photos = ["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"];
    const ordered = buildMediaPlan(photos, [], constantRandom).map((s) => s.path);
    const shuffled = buildMediaPlan(photos, [], () => 0.99).map((s) => s.path);
    expect(shuffled).not.toEqual(ordered);
  });
});
