// Pure media planner for the 60-second reel. Ported from ditrois's
// PropertyVideoBuilder::buildMediaPlan.
//
// The plan is a flat list of segments totalling exactly TARGET_SECONDS.
// Distinct media is looped when there is not enough of it, and the order is
// shuffled on every build so a listing posted three times a week does not
// produce three identical videos.

export const TARGET_SECONDS = 60;
export const PHOTO_SECONDS = 3;
/**
 * Distinct photos downloaded per build. ditrois uses 5; RumahPost listings
 * carry more, and looping 5 across 60 s repeats each roughly four times.
 */
export const MAX_PHOTOS = 8;
export const MAX_CLIPS = 2;
export const MAX_CLIP_SECONDS = 8;
/**
 * Cap on how far into the source a clip's random start window may reach, in
 * seconds. See #33: clip trimming uses output-side `-ss` (required — see the
 * startAt comment below), which decodes and discards every frame before the
 * seek point at `-threads 1`. Uncapped, a 20-minute source can need ~19
 * minutes of discard decode to emit an 8s segment, blowing
 * SEGMENT_TIMEOUT_MS (60s, render-reel.ts) and failing the whole render.
 *
 * Derivation, not a magic number:
 * - Assumption: discard-phase decode at `-threads 1` is no slower than real
 *   time (1 wall-clock second per source second). This is deliberately
 *   pessimistic — a decode-only pass with no filters/encode is normally much
 *   faster — but it matches the failure mode reported in #33 (a 20-minute
 *   source tracking ~19 minutes of decode), so it is the safe floor to
 *   budget against rather than an optimistic estimate.
 * - Safety factor: reserve only half of SEGMENT_TIMEOUT_MS for the discard
 *   phase (30s), leaving the other half as margin for decoding/encoding the
 *   kept segment (at most MAX_CLIP_SECONDS of output) plus ffmpeg
 *   process/container startup overhead — effectively a 2x safety margin on
 *   top of the already-pessimistic 1x throughput assumption.
 * - Cap: 30s of budget / 1x assumed rate = 30 seconds of source may be
 *   discarded before the segment timeout is at risk.
 */
export const MAX_CLIP_START_SECONDS = 30;

/** Guards against a pathological loop if durations ever go non-positive. */
const MAX_SEGMENTS = 200;
/** Shorter than this and the segment is a visual blip — drop it. */
const MIN_SEGMENT_SECONDS = 0.1;

export interface Segment {
  type: "image" | "video";
  path: string;
  duration: number;
  /** Video only: offset into the source clip (output-side seek). */
  startAt?: number;
}

export interface ClipSource {
  path: string;
  /** Probed duration of the source file, in seconds. */
  duration: number;
}

/**
 * Fisher-Yates with an injected random source so tests stay deterministic.
 * `j` is clamped because a test double may legitimately return exactly 1,
 * which Math.random never does — unclamped that indexes past the end and
 * silently corrupts the array with undefined.
 */
function shuffle<T>(items: T[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}

/**
 * Builds the segment list for one reel. Clips come first in the base set,
 * each trimmed to at most MAX_CLIP_SECONDS from a random window inside the
 * source; photos each get PHOTO_SECONDS. The base set is shuffled, then
 * looped until TARGET_SECONDS is reached, truncating the last segment.
 */
export function buildMediaPlan(
  photos: string[],
  clips: ClipSource[],
  random: () => number = Math.random,
): Segment[] {
  const base: Segment[] = [];

  for (const clip of clips.slice(0, MAX_CLIPS)) {
    // No lower floor: flooring to 1 s would emit a 1 s segment from a 0.5 s
    // source, so the trim window would run past the end of the clip and the
    // reel would come out short.
    const duration = Math.min(MAX_CLIP_SECONDS, clip.duration);
    // Random window inside the source so a repeatedly-posted clip does not
    // always show its opening seconds — but capped by MAX_CLIP_START_SECONDS
    // so the output-side seek can't decode-and-discard its way past the
    // segment timeout (see the constant's comment for the derivation).
    const maxStart = Math.max(
      0,
      Math.min(clip.duration - duration, MAX_CLIP_START_SECONDS),
    );
    base.push({
      type: "video",
      path: clip.path,
      duration,
      startAt: maxStart > 0 ? random() * maxStart : 0,
    });
  }

  for (const photo of photos.slice(0, MAX_PHOTOS)) {
    base.push({ type: "image", path: photo, duration: PHOTO_SECONDS });
  }

  if (base.length === 0) return [];
  shuffle(base, random);

  const plan: Segment[] = [];
  let total = 0;
  for (let i = 0; total < TARGET_SECONDS && i < MAX_SEGMENTS; i++) {
    const item = base[i % base.length]!;
    const duration = Math.min(item.duration, TARGET_SECONDS - total);
    if (duration < MIN_SEGMENT_SECONDS) break;
    plan.push({ ...item, duration });
    total += duration;
  }
  return plan;
}
