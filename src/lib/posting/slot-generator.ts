// Randomised daily posting slots, ported from ditrois's BufferSlotGenerator.
//
// Slots are quantised to the same 5-minute grid the claim tick runs on, so a
// slot can never fall between two ticks and be missed.

export const WINDOW_START_HOUR = 7; // 07:00 agent-local
export const WINDOW_END_HOUR = 22; // last possible slot is 21:55
export const QUANTUM_MINUTES = 5; // matches the claim tick
export const MIN_GAP_MINUTES = 45;

const WINDOW_MINUTES = (WINDOW_END_HOUR - WINDOW_START_HOUR) * 60;
const TOTAL_QUANTA = Math.floor(WINDOW_MINUTES / QUANTUM_MINUTES);
const MIN_GAP_QUANTA = Math.ceil(MIN_GAP_MINUTES / QUANTUM_MINUTES);

/**
 * Densest valid packing: with a minimum gap of K quanta, the most picks that
 * fit in N positions is floor((N - 1) / K) + 1.
 */
export function maxSlotsPerDay(): number {
  return Math.floor((TOTAL_QUANTA - 1) / MIN_GAP_QUANTA) + 1;
}

/** Raw offset lookup, no DST guard — see `offsetMinutes` for why one exists. */
function resolveOffsetMinutes(instant: Date, timezone: string): number {
  // "shortOffset" yields e.g. "GMT+7" / "GMT+5:30" / "GMT".
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "shortOffset",
  }).format(instant);
  const match = /GMT([+-]\d{1,2})(?::(\d{2}))?/.exec(formatted);
  if (!match) return 0;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  return hours * 60 + Math.sign(hours || 1) * minutes;
}

/**
 * Whether `timezone` ever observes DST, cached per zone name.
 *
 * Compares the offset in January and July of a fixed reference year — real
 * DST rules flip the offset between the two hemispheres' summer/winter, so
 * any zone that observes DST at all will differ between these two months.
 * The reference year is arbitrary (DST *whether-or-not* is stable for a
 * given IANA zone across ordinary years); this only needs to catch "this is
 * a DST zone at all", not track historical rule changes.
 *
 * CAVEAT if this is ever reused beyond Indonesia: sampling two fixed months
 * misses zones whose DST window is movable and can sit outside both samples
 * — Africa/Casablanca pins its DST pause to Ramadan, so both probes can land
 * on the same side and it would be misclassified as DST-free. Harmless today
 * because config.ts's AGENT_TIMEZONES only admits the three DST-free
 * Indonesian zones.
 */
const dstCheckCache = new Map<string, boolean>();
function observesDst(timezone: string): boolean {
  const cached = dstCheckCache.get(timezone);
  if (cached !== undefined) return cached;
  const REFERENCE_YEAR = 2024;
  const january = resolveOffsetMinutes(
    new Date(Date.UTC(REFERENCE_YEAR, 0, 15)),
    timezone,
  );
  const july = resolveOffsetMinutes(
    new Date(Date.UTC(REFERENCE_YEAR, 6, 15)),
    timezone,
  );
  const result = january !== july;
  dstCheckCache.set(timezone, result);
  return result;
}

/**
 * The UTC offset of `timezone` at `instant`, in minutes.
 *
 * INVARIANT: `timezone` must never observe DST. This resolves the offset
 * ONCE, with no second pass to re-check after a tentative UTC instant is
 * computed — correct only for zones with a fixed offset year-round. Today
 * the only thing keeping a DST zone out is the zod enum in config.ts
 * (`AGENT_TIMEZONES`), which lives far from this function; if that enum is
 * ever widened, slot placement would silently mis-place slots by the DST
 * delta on transition days without this guard. Asserted HERE, where the
 * one-pass math actually lives, rather than trusted to hold from a distance.
 */
function offsetMinutes(instant: Date, timezone: string): number {
  if (observesDst(timezone)) {
    throw new Error(
      `slot-generator: timezone "${timezone}" observes DST. offsetMinutes ` +
        "resolves a zone's offset once with no second pass, which is only " +
        "correct for DST-free zones — using it here would silently " +
        "mis-place slots on a transition day. Only DST-free zones (today: " +
        "Indonesia's three) are supported; widening config.ts's timezone " +
        "enum to include a DST-observing zone requires fixing this function " +
        "first.",
    );
  }
  return resolveOffsetMinutes(instant, timezone);
}

/**
 * The UTC instant at which `timezone`'s wall clock reads the given local
 * date at WINDOW_START_HOUR:00.
 */
function windowStartUtc(localDate: Date, timezone: string): Date {
  const year = localDate.getUTCFullYear();
  const month = localDate.getUTCMonth();
  const day = localDate.getUTCDate();
  const naive = Date.UTC(year, month, day, WINDOW_START_HOUR, 0, 0, 0);
  // Resolve the offset at the naive instant, then correct. One pass is
  // enough for whole- and half-hour zones, which is all of Indonesia.
  return new Date(naive - offsetMinutes(new Date(naive), timezone) * 60_000);
}

/**
 * The UTC half-open interval that a given local day's slots fall in.
 *
 * Shared with generate-slots' idempotency pre-check ON PURPOSE: when the
 * check used a hand-fudged ±24h/+48h band it overlapped the PREVIOUS day's
 * slots, so every second day was wrongly treated as already-generated and
 * agents got slots every other day. Deriving both from one function makes
 * that class of drift impossible.
 */
/**
 * The agent's local CALENDAR day as a UTC interval.
 *
 * Distinct from dayWindowUtc, which is the 07:00-22:00 posting window. The
 * once-per-listing-per-day rule has to cover the whole day: a manual reshare
 * at 23:00 still means that listing went out today, and a scheduled post the
 * next morning must not treat it as fresh.
 */
export function localDayUtc(
  localDate: Date,
  timezone: string,
): { start: Date; end: Date } {
  const naive = Date.UTC(
    localDate.getUTCFullYear(),
    localDate.getUTCMonth(),
    localDate.getUTCDate(),
    0,
    0,
    0,
    0,
  );
  const start = new Date(naive - offsetMinutes(new Date(naive), timezone) * 60_000);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60_000) };
}

export function dayWindowUtc(
  localDate: Date,
  timezone: string,
): { start: Date; end: Date } {
  const start = windowStartUtc(localDate, timezone);
  return {
    start,
    end: new Date(start.getTime() + WINDOW_MINUTES * 60_000),
  };
}

/**
 * Deterministic PRNG (mulberry32) seeded from a string.
 *
 * Slot times must be reproducible for a given (agent, day): two overlapping
 * cron invocations otherwise pick DIFFERENT timestamps, so the
 * `@@unique([agentId, scheduledAt])` index cannot dedupe them and the day's
 * slots double. Seeding makes both runs propose the same set, which
 * `skipDuplicates` then collapses to a no-op.
 */
export function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Picks `count` slot instants for one local day.
 *
 * `localDate` is a DAY KEY, not "now": pass the agent's local calendar day
 * anchored at UTC midnight. Passing a live timestamp would derive the wrong
 * calendar day near UTC boundaries.
 *
 * Uses the standard "N picks from a range with minimum gap K" transform:
 * sample N positions from a REDUCED range, sort, then add the cumulative gap
 * back so consecutive picks land at least K apart.
 *
 * Sampling is deliberately WITH replacement. Without replacement the draw
 * fails at the density cap — asking for the maximum number of slots leaves a
 * reduced range far smaller than the number of distinct values needed.
 * Repeats in the reduced space map to exactly-min-gap-apart positions after
 * the transform, which is precisely the densest legal packing.
 */
export function pickSlotsForDay(
  count: number,
  localDate: Date,
  timezone: string,
  random: () => number = Math.random,
): Date[] {
  const wanted = Math.min(Math.max(count, 0), maxSlotsPerDay());
  if (wanted === 0) return [];

  const reducedRange = Math.max(1, TOTAL_QUANTA - (wanted - 1) * MIN_GAP_QUANTA);
  const picked: number[] = [];
  for (let i = 0; i < wanted; i++) {
    // Clamped because a test double may return exactly 1, which Math.random
    // never does — unclamped that yields `reducedRange`, pushing the last
    // quantum past the end of the window. Same guard as media-plan's shuffle.
    picked.push(Math.min(reducedRange - 1, Math.floor(random() * reducedRange)));
  }
  picked.sort((a, b) => a - b);

  const startUtc = windowStartUtc(localDate, timezone).getTime();
  return picked.map((position, index) => {
    const quantum = position + index * MIN_GAP_QUANTA;
    return new Date(startUtc + quantum * QUANTUM_MINUTES * 60_000);
  });
}
