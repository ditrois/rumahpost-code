import type { SocialPlatform } from "@prisma/client";

// Pure per-platform display metadata and posting limits. Type-only Prisma
// import so client components can use this module too.

/**
 * Hard caption length limit per platform. composeCaption() guarantees its
 * output fits (Twitter/X counts every URL as 23 chars, but staying under the
 * raw 280 is stricter and keeps the rule simple).
 */
export const CAPTION_LIMITS: Record<SocialPlatform, number> = {
  TWITTER: 280,
  THREADS: 500,
  INSTAGRAM: 2200,
  TIKTOK: 2200,
  FACEBOOK: 5000,
  YOUTUBE: 5000,
};

export const PLATFORM_META: Record<
  SocialPlatform,
  { label: string; abbr: string; iconClass: string }
> = {
  INSTAGRAM: {
    label: "Instagram",
    abbr: "IG",
    iconClass: "bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600",
  },
  FACEBOOK: { label: "Facebook", abbr: "FB", iconClass: "bg-blue-600" },
  TIKTOK: { label: "TikTok", abbr: "TT", iconClass: "bg-neutral-950" },
  TWITTER: { label: "X (Twitter)", abbr: "X", iconClass: "bg-neutral-800" },
  THREADS: { label: "Threads", abbr: "TH", iconClass: "bg-neutral-700" },
  YOUTUBE: { label: "YouTube", abbr: "YT", iconClass: "bg-red-600" },
};

export const PLATFORM_ORDER: SocialPlatform[] = [
  "INSTAGRAM",
  "FACEBOOK",
  "TIKTOK",
  "TWITTER",
  "THREADS",
  "YOUTUBE",
];
