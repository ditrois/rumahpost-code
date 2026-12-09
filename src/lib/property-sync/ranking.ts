// Decides which of a user's eligible properties fill their plan's active
// listing quota.
//
// Property decides ELIGIBILITY (its permission rules say what a user may
// access); RumahPost decides SELECTION (only it knows maxActiveListings).
// See docs/superpowers/specs/2026-08-08-property-sync-contract.md.
//
// Pure: no database, no clock. The whole point is that the same input always
// produces the same selection, so a daily re-sync of unchanged properties
// never reshuffles what is live.

/** Priority strings exactly as ditrois/property emits them. */
export const PRIORITY_HIGH = "High Priority";
export const PRIORITY_PAID_ENDORSE = "Paid Endorse";
export const PRIORITY_MEDIUM = "Medium Priority";
export const PRIORITY_LOW = "Low Priority";

/**
 * Lower sorts first. An unknown or absent priority ranks last rather than
 * being rejected — a new priority added in property must not silently drop
 * properties out of the selection here.
 */
const PRIORITY_RANK: Record<string, number> = {
  [PRIORITY_HIGH]: 0,
  [PRIORITY_PAID_ENDORSE]: 1,
  [PRIORITY_MEDIUM]: 2,
  [PRIORITY_LOW]: 3,
};
const NO_PRIORITY_RANK = 4;

export function priorityRank(priority: string | null): number {
  if (!priority) return NO_PRIORITY_RANK;
  return PRIORITY_RANK[priority] ?? NO_PRIORITY_RANK;
}

/** Only these consume a slot; everything else is archived. */
export const SELECTABLE_STATUS = "Published";

export interface RankableProperty {
  sourcePropertyId: string;
  status: string;
  priority: string | null;
  /** ISO strings from the payload; null sorts last. */
  verifiedAt: string | null;
  updatedAt: string | null;
}

export interface Selection<T> {
  /** Within quota, in rank order. */
  selected: T[];
  /** Eligible but over quota, or not Published. */
  archived: T[];
}

function time(value: string | null): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Orders properties best-first.
 *
 * Every tie-breaker is total, ending at `sourcePropertyId`, so the order is
 * fully determined by the data — never by array order or Map iteration. That
 * is what stops a re-sync from displacing a live listing for no reason.
 */
export function compareProperties(
  a: RankableProperty,
  b: RankableProperty,
): number {
  const byPriority = priorityRank(a.priority) - priorityRank(b.priority);
  if (byPriority !== 0) return byPriority;

  const byVerified = time(b.verifiedAt) - time(a.verifiedAt);
  if (byVerified !== 0) return byVerified;

  const byUpdated = time(b.updatedAt) - time(a.updatedAt);
  if (byUpdated !== 0) return byUpdated;

  return a.sourcePropertyId.localeCompare(b.sourcePropertyId);
}

/**
 * Splits the eligible set into what stays live and what gets archived.
 *
 * Non-Published properties are archived without competing for a slot: a Sold
 * listing must not hold a slot open just because it outranks a live one.
 *
 * `maxActiveListings` below 1 selects nothing — an expired or missing plan
 * archives everything rather than defaulting to some allowance.
 */
export function selectWithinQuota<T extends RankableProperty>(
  properties: T[],
  maxActiveListings: number,
): Selection<T> {
  const selectable: T[] = [];
  const archived: T[] = [];

  for (const property of properties) {
    if (property.status === SELECTABLE_STATUS) selectable.push(property);
    else archived.push(property);
  }

  selectable.sort(compareProperties);
  const limit = Math.max(0, maxActiveListings);

  return {
    selected: selectable.slice(0, limit),
    archived: [...archived, ...selectable.slice(limit)],
  };
}
