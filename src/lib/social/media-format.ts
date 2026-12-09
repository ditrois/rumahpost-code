import type {
  ImageOverlayTemplate,
  MediaFormat,
  SocialPlatform,
} from "@prisma/client";

// Resolves what media each connected channel should receive, and groups
// channels that can share one Zernio post.
//
// Zernio's createPost carries ONE mediaItems array for every platform in the
// call (per-platform `customContent` covers text only), so a job that sends
// video to YouTube and images to Threads has to issue two posts. Everything
// here is pure — the database read lives in autopost.ts — so the grouping
// rules can be tested without a job, a channel or a network.

export interface PlatformFormat {
  mediaFormat: MediaFormat;
  overlayTemplate: ImageOverlayTemplate;
}

/**
 * What a platform gets when the agent has never chosen.
 *
 * Deliberately the value of an ABSENT row rather than a backfilled one: it
 * is what keeps every account that existed before this feature posting
 * exactly as it did, and no migration can get it subtly wrong.
 */
export const DEFAULT_FORMAT: PlatformFormat = {
  mediaFormat: "VIDEO",
  overlayTemplate: "NONE",
};

/** Platforms with no image post type at all. */
export const VIDEO_ONLY_PLATFORMS: readonly SocialPlatform[] = ["YOUTUBE"];

export function isVideoOnly(platform: SocialPlatform): boolean {
  return VIDEO_ONLY_PLATFORMS.includes(platform);
}

/**
 * The format actually used for a platform, after platform capability wins
 * over stored preference.
 *
 * YouTube is coerced to VIDEO here rather than only being disabled in the
 * form: a row written before the platform was locked, or edited directly in
 * the database, must not be able to produce an image post that YouTube
 * rejects at delivery.
 */
export function effectiveFormat(
  platform: SocialPlatform,
  stored: PlatformFormat | undefined,
): PlatformFormat {
  const format = stored ?? DEFAULT_FORMAT;
  if (isVideoOnly(platform)) return { mediaFormat: "VIDEO", overlayTemplate: "NONE" };
  if (format.mediaFormat === "VIDEO") {
    // A template is meaningless without images; normalising it here keeps
    // the grouping key from splitting one video group into several.
    return { mediaFormat: "VIDEO", overlayTemplate: "NONE" };
  }
  return format;
}

/** Stable identity for "these channels can share one Zernio post". */
export function mediaGroupKey(format: PlatformFormat): string {
  return format.mediaFormat === "VIDEO"
    ? "VIDEO"
    : `IMAGE:${format.overlayTemplate}`;
}

export interface MediaGroup<T> {
  key: string;
  format: PlatformFormat;
  members: T[];
}

/**
 * Splits channels into the smallest set of groups that can each be sent as a
 * single Zernio post.
 *
 * Two platforms wanting different overlay templates need different image
 * URLs, so they cannot share a post — the key carries the template for that
 * reason. Video carries no template (see effectiveFormat), so there is at
 * most one video group however many channels take it, and the reel is
 * rendered once per job rather than once per channel.
 *
 * Groups come back in a stable order — video first, then templates
 * alphabetically — so a job's posts are issued deterministically and tests
 * do not depend on Map iteration.
 */
export function groupByMedia<T>(
  members: T[],
  platformOf: (member: T) => SocialPlatform,
  storedOf: (platform: SocialPlatform) => PlatformFormat | undefined,
): MediaGroup<T>[] {
  const groups = new Map<string, MediaGroup<T>>();

  for (const member of members) {
    const platform = platformOf(member);
    const format = effectiveFormat(platform, storedOf(platform));
    const key = mediaGroupKey(format);
    const existing = groups.get(key);
    if (existing) existing.members.push(member);
    else groups.set(key, { key, format, members: [member] });
  }

  return [...groups.values()].sort((a, b) => {
    if (a.key === b.key) return 0;
    if (a.key === "VIDEO") return -1;
    if (b.key === "VIDEO") return 1;
    return a.key.localeCompare(b.key);
  });
}
