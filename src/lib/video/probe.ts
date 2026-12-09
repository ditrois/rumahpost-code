import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { path as ffprobePath } from "ffprobe-static";

// ffprobe wrappers. Kept separate from the renderer so both the BGM
// validator and the clip-duration lookup share one spawn helper.

const execFileAsync = promisify(execFile);

/** Media duration in seconds. Throws when the file is unreadable. */
export async function probeDuration(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync(ffprobePath, [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  const seconds = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`ffprobe returned no usable duration for ${filePath}`);
  }
  return seconds;
}

/**
 * True when ffprobe finds a decodable audio stream. Never throws — callers
 * use this to REJECT a track and move on, so a broken file must not itself
 * be an error path.
 */
export async function isPlayableAudio(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(ffprobePath, [
      "-v", "error",
      "-select_streams", "a:0",
      "-show_entries", "stream=codec_type",
      "-of", "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    return stdout.trim() === "audio";
  } catch {
    return false;
  }
}
