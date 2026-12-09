import { z } from "zod";

import type { SocialPlatform } from "@prisma/client";

import { db } from "@/lib/db";
import { isVideoOnly } from "@/lib/social/media-format";

// Persists an agent's per-platform media choices.
//
// Plain module (not "use server") for the same reason as
// src/lib/posting/config.ts: every export of a "use server" file is a
// reachable POST endpoint, and this takes an unauthenticated `agentId`. The
// only sanctioned caller is the session-authenticated action in
// src/actions/platform-format.ts.

export const MEDIA_FORMATS = ["VIDEO", "IMAGE"] as const;
export const OVERLAY_TEMPLATES = [
  "NONE",
  "MINIMAL",
  "BARIS_BAWAH",
  "DETAIL_PROPERTI",
] as const;

const platformFormatSchema = z.object({
  platform: z.enum([
    "INSTAGRAM",
    "FACEBOOK",
    "TIKTOK",
    "TWITTER",
    "THREADS",
    "YOUTUBE",
  ]),
  mediaFormat: z.enum(MEDIA_FORMATS),
  overlayTemplate: z.enum(OVERLAY_TEMPLATES),
});

export const platformFormatsSchema = z.object({
  formats: z.array(platformFormatSchema).max(6),
});

export type PlatformFormatInput = z.infer<typeof platformFormatsSchema>;
export type PlatformFormatResult = { ok: true } | { ok: false; error: string };

/**
 * Writes one row per platform the agent configured.
 *
 * Video-only platforms are coerced rather than rejected: the form disables
 * the image choice, so a request carrying one is either stale or forged, and
 * silently storing the only valid value is kinder than an error the agent
 * cannot act on. `effectiveFormat` coerces again at send time, so a row that
 * predates this rule cannot leak through either.
 */
export async function savePlatformFormatsFor(
  agentId: string,
  input: PlatformFormatInput,
): Promise<PlatformFormatResult> {
  const parsed = platformFormatsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Pengaturan format tidak valid." };
  }

  // Only for channels the agent actually has — a stale form must not create
  // rows for platforms they have since disconnected.
  const connected = await db.socialAccount.findMany({
    where: { agentId, status: "CONNECTED" },
    select: { platform: true },
  });
  const allowed = new Set<SocialPlatform>(connected.map((row) => row.platform));

  for (const format of parsed.data.formats) {
    if (!allowed.has(format.platform)) continue;
    const mediaFormat = isVideoOnly(format.platform) ? "VIDEO" : format.mediaFormat;
    // A template on a video row is meaningless and would only confuse the
    // form when the agent switches back to images.
    const overlayTemplate =
      mediaFormat === "IMAGE" ? format.overlayTemplate : "NONE";

    await db.agentPlatformFormat.upsert({
      where: { agentId_platform: { agentId, platform: format.platform } },
      create: { agentId, platform: format.platform, mediaFormat, overlayTemplate },
      update: { mediaFormat, overlayTemplate },
    });
  }

  return { ok: true };
}
