import { stat } from "node:fs/promises";
import path from "node:path";

import { db } from "@/lib/db";
import { downloadToFile } from "@/lib/video/download";
import { logger } from "@/lib/logger";
import { isPlayableAudio } from "@/lib/video/probe";

// Picks the background music for one reel.
//
// Every candidate is validated with ffprobe BEFORE the render starts.
// ditrois learned this the expensive way: operator-uploaded MP3s that ffmpeg
// cannot parse ("Failed to find two consecutive MPEG audio frames") crashed
// the final pass AFTER ~90 s of segment encoding had already been spent.

/** How many library tracks to try before giving up and using the fallback. */
const MAX_CANDIDATES = 3;

function fallbackBgmPath(): string {
  return path.join(process.cwd(), "assets", "audio", "fallback-bgm.mp3");
}

/**
 * Every library candidate is validated with ffprobe before being handed to
 * ffmpeg. The bundled fallback was NOT — it was returned as a bare path,
 * unchecked even for existence. Since the `audios` table is empty in
 * production today, the fallback is the track 100% of renders actually use,
 * so an unvalidated fallback is effectively no validation at all. A missing
 * or corrupt fallback must fail loudly and specifically here, not surface
 * three ffmpeg passes later as an opaque `ffmpeg failed:`.
 */
async function validatedFallbackBgmPath(): Promise<string> {
  const fallback = fallbackBgmPath();
  try {
    await stat(fallback);
  } catch {
    throw new Error(`Fallback BGM file is missing at ${fallback}`);
  }
  if (!(await isPlayableAudio(fallback))) {
    throw new Error(`Fallback BGM file at ${fallback} is not a playable audio file`);
  }
  return fallback;
}

/**
 * Returns a LOCAL path to a validated music file. Picks a random active
 * track (optionally filtered by category), downloading into `tempDir`.
 * Falls back to the bundled track when the library is empty or every
 * candidate fails validation — a missing soundtrack must never fail a post.
 */
export async function resolveBgmPath(
  tempDir: string,
  category: string | null,
): Promise<string> {
  const candidates = await db.audio.findMany({
    where: { isActive: true, ...(category ? { category } : {}) },
    select: { id: true, fileUrl: true },
  });

  // Shuffle in JS rather than ORDER BY RANDOM(): the library is small, and
  // this keeps the query portable.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }

  for (const candidate of candidates.slice(0, MAX_CANDIDATES)) {
    const destination = path.join(tempDir, `bgm-${candidate.id}.mp3`);
    try {
      await downloadToFile(candidate.fileUrl, destination);
      if (await isPlayableAudio(destination)) return destination;
      logger.error("video.bgm.unplayable", { audioId: candidate.id });
    } catch (error) {
      logger.error("video.bgm.download_failed", { audioId: candidate.id, error });
    }
  }

  return validatedFallbackBgmPath();
}
