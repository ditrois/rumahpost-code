import { readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { logger } from "@/lib/logger";

// renderListingReel (render-reel.ts) downloads media and encodes segments
// into a `mkdtemp`-created directory, cleaned up in a `finally`. That finally
// never runs if the worker process is killed mid-render — deploy, OOM,
// SIGKILL — leaking a `listing-reel-*` or `listing-video-*` directory full of
// downloaded photos and encoded segments under os.tmpdir() forever on a
// long-lived worker. This sweep is the reaper: called on every worker tick
// (src/app/api/jobs/process/route.ts) to remove any such directory old
// enough that it cannot possibly still be an in-flight render.
//
// Prefix-matched ONLY against these two names, and directory-only — os.tmpdir()
// is shared with whatever else runs on the host, and a bug here deleting an
// unrelated process's files would be far worse than the leak it fixes.
const REEL_TMP_PREFIXES = ["listing-reel-", "listing-video-"];

/**
 * How old a matching directory must be before the reaper considers it
 * abandoned rather than mid-render.
 *
 * Bounding the render's own worst case (render-reel.ts): downloads are
 * capped at 30s each but run in parallel (~30s), then up to ~20 segments
 * (the practical ceiling per the photo/clip limits — MAX_SEGMENTS=200 is
 * only a pathological backstop) sequentially at SEGMENT_TIMEOUT_MS=60s
 * each (1200s), + CONCAT_TIMEOUT_MS=60s, + BGM_NORMALIZE_TIMEOUT_MS=30s,
 * + FINAL_TIMEOUT_MS=300s. That totals ~1620s (~27 minutes) as a hard
 * ceiling even if every ffmpeg pass ran flat out to its timeout.
 *
 * 2 hours is roughly 4.4x that ceiling — comfortably longer than any real
 * render, including scheduling jitter/GC pauses on a busy worker, while
 * still bounding how long a leaked directory can survive on a long-lived
 * process before this sweep reclaims it.
 */
const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

export interface SweepResult {
  swept: number;
}

/**
 * Removes `listing-reel-*` / `listing-video-*` directories under `tmpRoot`
 * whose mtime is older than `STALE_AFTER_MS`. A directory's mtime advances
 * whenever an entry is added or removed inside it, so it tracks "last time
 * this render touched its own temp dir" — exactly what distinguishes a
 * finished-or-abandoned directory from one an in-flight render is still
 * writing into.
 *
 * Must never throw: this runs on every worker tick and a sweep failure must
 * not stop job processing. Every failure (readdir, stat, rm) is caught and
 * logged; whatever could not be inspected/removed is just left for the next
 * tick.
 */
export async function sweepStaleRenderTempDirs(
  now: Date = new Date(),
  tmpRoot: string = os.tmpdir(),
): Promise<SweepResult> {
  let entries: string[];
  try {
    entries = await readdir(tmpRoot);
  } catch (error) {
    logger.warn("video.tmp_reaper.readdir_failed", { tmpRoot, error });
    return { swept: 0 };
  }

  let swept = 0;
  for (const entry of entries) {
    if (!REEL_TMP_PREFIXES.some((prefix) => entry.startsWith(prefix))) {
      continue;
    }

    const fullPath = path.join(tmpRoot, entry);
    try {
      const info = await stat(fullPath);
      if (!info.isDirectory()) continue;
      if (now.getTime() - info.mtimeMs < STALE_AFTER_MS) continue;

      await rm(fullPath, { recursive: true, force: true });
      swept += 1;
    } catch (error) {
      logger.warn("video.tmp_reaper.entry_failed", { fullPath, error });
    }
  }

  return { swept };
}
