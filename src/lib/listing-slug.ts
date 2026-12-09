import { randomInt } from "node:crypto";

import { slugify } from "@/lib/format";

const SUFFIX_LENGTH = 6;
const SUFFIX_SPACE = 36 ** SUFFIX_LENGTH;
const SUFFIX_PATTERN = /(?:^|-)([0-9a-z]{6})$/;

/**
 * Builds a unique listing slug: `${slugify(title)}-${suffix}` with a random
 * 6-char base36 suffix (crypto randomness). Detail pages resolve listings by
 * the trailing suffix, so later title edits do not break existing URLs.
 */
export function buildListingSlug(title: string): string {
  const base = slugify(title);
  const suffix = randomInt(SUFFIX_SPACE)
    .toString(36)
    .padStart(SUFFIX_LENGTH, "0");
  return base ? `${base}-${suffix}` : suffix;
}

/**
 * Extracts the trailing 6-char base36 suffix from a listing slug, or null
 * when the slug does not end in one.
 */
export function extractSlugSuffix(slug: string): string | null {
  return SUFFIX_PATTERN.exec(slug)?.[1] ?? null;
}
