import { execFile } from "node:child_process";
import { copyFile, mkdtemp, rename, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import ffmpegPath from "ffmpeg-static";

import { resolveBgmPath } from "@/lib/video/bgm";
import { downloadToFile } from "@/lib/video/download";
import {
  buildMediaPlan,
  MAX_CLIPS,
  MAX_PHOTOS,
  TARGET_SECONDS,
  type ClipSource,
  type Segment,
} from "@/lib/video/media-plan";
import { renderOverlayPng, type OverlayInput } from "@/lib/video/overlay";
import { probeDuration } from "@/lib/video/probe";

// The 60-second listing reel, ported from ditrois's PropertyVideoBuilder.
//
// Three ffmpeg passes:
//   1. Encode each planned segment to a normalised 720x1280 silent clip.
//   2. Concat them with the demuxer using -c copy (no re-encode — free).
//   3. Composite the overlay PNG and layer in looped background music.
//
// The filtergraph carries NO text: the Linux ffmpeg-static build has no
// libfreetype, so drawtext does not exist there. Text arrives as a
// pre-rendered PNG from overlay.ts.

const execFileAsync = promisify(execFile);

export const VIDEO_WIDTH = 720;
export const VIDEO_HEIGHT = 1280;
export const FPS = 24;

const VIDEO_BITRATE = "3000k";
const VIDEO_MAX_RATE = "4000k";
const VIDEO_BUFFER_SIZE = "8000k";

const SEGMENT_TIMEOUT_MS = 60_000;
const CONCAT_TIMEOUT_MS = 60_000;
const BGM_NORMALIZE_TIMEOUT_MS = 30_000;
const FINAL_TIMEOUT_MS = 5 * 60_000;

// Written as ONE template literal on purpose — do not split it with `+`.
// Concatenating two interpolated template literals miscompiles: the bundler
// dropped the first one's trailing chunk, and this shipped to production as
//   scale=720:1280crop=720:1280,setsar=1,fps=24
// (":force_original_aspect_ratio=increase," silently gone), so every render
// died with "Error applying option '1280crop' to filter 'scale'". The source
// read correctly the whole time; only the built output was wrong.
const SCALE_FILTER = `scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:force_original_aspect_ratio=increase,crop=${VIDEO_WIDTH}:${VIDEO_HEIGHT},setsar=1,fps=${FPS}`;

const ENCODE_OPTIONS = [
  "-c:v", "libx264",
  "-preset", "ultrafast",
  "-b:v", VIDEO_BITRATE,
  "-maxrate", VIDEO_MAX_RATE,
  "-bufsize", VIDEO_BUFFER_SIZE,
  "-pix_fmt", "yuv420p",
  "-r", String(FPS),
];

/**
 * Pass 1 argv for one segment. Images are looped stills cut by -t. Clips use
 * OUTPUT-side seek (-ss AFTER -i): input-side seek is faster but preserves
 * the source's timestamps, which gives concat an inconsistent timeline and
 * makes the pass-3 overlay show only for the first segment's duration.
 */
export function buildSegmentCommand(
  segment: Segment,
  outputPath: string,
): string[] {
  const input =
    segment.type === "image"
      ? ["-loop", "1", "-t", String(segment.duration), "-i", segment.path]
      : [
          "-i", segment.path,
          "-ss", String(segment.startAt ?? 0),
          "-t", String(segment.duration),
        ];

  return [
    ...input,
    "-vf", SCALE_FILTER,
    ...ENCODE_OPTIONS,
    "-an",
    "-threads", "1",
    "-y",
    outputPath,
  ];
}

/** Pass 2 argv: stream-copy concat over a listfile. No re-encode. */
export function buildConcatCommand(
  listFile: string,
  outputPath: string,
): string[] {
  return [
    "-f", "concat",
    "-safe", "0",
    "-i", listFile,
    "-c", "copy",
    "-y",
    outputPath,
  ];
}

/**
 * Pass 3 argv: overlay the text PNG, then layer looped BGM underneath.
 *
 * `-loop 1 -framerate` on the PNG input makes it emit a continuous frame
 * stream. Without it the overlay filter's eof_action=repeat does not
 * reliably hold a single-frame PNG across the whole reel.
 *
 * NO `-shortest`. The overlay filtergraph runs the video output ahead of
 * the audio encoder, so `-shortest` finalises the muxer the instant video
 * hits `-t <duration>` and discards whatever audio the encoder had queued
 * but not yet muxed — measured at ~8.4s lost off a 60s reel, i.e. every
 * shipped reel went silent for its last ~14% of runtime. Bounding the audio
 * branch INSIDE the filtergraph (`atrim`) makes the muxer's shortest-stream
 * behaviour irrelevant instead: both mapped streams already end at
 * `duration` before -shortest would ever have to intervene.
 *
 * `-stream_loop -1` stays on the BGM input for a source track shorter than
 * `duration`; `bgmPath` is expected to already be normalised (see
 * `normalizeBgm`) so the loop only needs to cover this pass's own decode.
 */
export function buildOverlayAndAudioCommand(
  silentVideo: string,
  overlayPng: string,
  bgmPath: string,
  duration: number,
  outputPath: string,
): string[] {
  return [
    "-i", silentVideo,
    "-loop", "1", "-framerate", String(FPS), "-i", overlayPng,
    "-stream_loop", "-1", "-i", bgmPath,
    "-filter_complex",
    `[0:v][1:v]overlay=0:0[outv];[2:a]atrim=0:${duration},asetpts=PTS-STARTPTS[outa]`,
    "-map", "[outv]",
    "-map", "[outa]",
    ...ENCODE_OPTIONS,
    "-c:a", "aac",
    "-b:a", "128k",
    "-t", String(duration),
    "-threads", "1",
    "-movflags", "+faststart",
    "-y",
    outputPath,
  ];
}

/**
 * Pass "0b" argv: normalises the BGM source to exactly `duration` seconds in
 * a cheap audio-only encode, run BEFORE pass 3.
 *
 * This is what lets pass 3 drop `-shortest` without reintroducing the
 * opposite failure: an un-normalised, possibly-shorter-than-60s BGM file fed
 * straight into pass 3's `-stream_loop -1` + `atrim` would need the loop
 * itself to terminate, and `-stream_loop -1` never does — it hung for
 * 6m40s (killed) against a 10s source track in testing, versus ~9s normally,
 * which would blow FINAL_TIMEOUT_MS on every render using a music-library
 * track shorter than the reel. Doing the loop/trim here instead, as its own
 * bounded pass, keeps that unbounded loop out of the expensive filtergraph
 * entirely. Measured at ~1s even looping a 10s source up to 60s.
 */
export function buildNormalizeBgmCommand(
  bgmPath: string,
  duration: number,
  outputPath: string,
): string[] {
  return [
    "-v", "error",
    "-stream_loop", "-1",
    "-i", bgmPath,
    "-t", String(duration),
    "-c:a", "libmp3lame",
    "-b:a", "128k",
    "-y",
    outputPath,
  ];
}

/**
 * Runs `buildNormalizeBgmCommand` and returns the normalised file's path,
 * written into `tmpDir` alongside the render's other intermediates.
 */
export async function normalizeBgm(
  bgmPath: string,
  duration: number,
  tmpDir: string,
): Promise<string> {
  const outputPath = path.join(tmpDir, "bgm-normalized.mp3");
  await runFfmpeg(
    buildNormalizeBgmCommand(bgmPath, duration, outputPath),
    BGM_NORMALIZE_TIMEOUT_MS,
  );
  return outputPath;
}

async function runFfmpeg(args: string[], timeout: number): Promise<void> {
  if (!ffmpegPath) throw new Error("ffmpeg-static binary not found");
  try {
    await execFileAsync(ffmpegPath, args, {
      maxBuffer: 16 * 1024 * 1024,
      timeout,
    });
  } catch (error) {
    const stderr =
      error && typeof error === "object" && "stderr" in error
        ? String((error as { stderr: unknown }).stderr).slice(-2000)
        : "";
    throw new Error(`ffmpeg failed: ${stderr || String(error)}`);
  }
}

export interface RenderReelInput {
  photos: { url: string }[];
  /** Optional source clips. Nothing supplies these yet (see spec). */
  clips?: { url: string }[];
  overlay: OverlayInput;
  audioCategory: string | null;
  outPath: string;
}

/**
 * Renders the 60-second listing reel (H.264 + AAC) to `outPath`. Downloads
 * media into a temp dir removed on success and failure alike.
 */
export async function renderListingReel(
  input: RenderReelInput,
): Promise<void> {
  const photos = input.photos.slice(0, MAX_PHOTOS);
  const clips = (input.clips ?? []).slice(0, MAX_CLIPS);
  if (photos.length === 0 && clips.length === 0) {
    throw new Error("At least one photo or clip is required to render a reel");
  }

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "listing-reel-"));
  try {
    const photoFiles = photos.map((_, i) => path.join(tmpDir, `photo-${i}.jpg`));
    const clipFiles = clips.map((_, i) => path.join(tmpDir, `clip-${i}.mp4`));
    await Promise.all([
      ...photos.map((photo, i) => downloadToFile(photo.url, photoFiles[i]!)),
      ...clips.map((clip, i) => downloadToFile(clip.url, clipFiles[i]!)),
    ]);

    const clipSources: ClipSource[] = [];
    for (const file of clipFiles) {
      clipSources.push({ path: file, duration: await probeDuration(file) });
    }

    const plan = buildMediaPlan(photoFiles, clipSources);
    if (plan.length === 0) throw new Error("Media plan is empty");

    const overlayPng = path.join(tmpDir, "overlay.png");
    await writeFile(overlayPng, renderOverlayPng(input.overlay));
    const bgmPath = await resolveBgmPath(tmpDir, input.audioCategory);

    // Pass 1 — sequential, not parallel: each encode already saturates its
    // single thread and the worker runs several renders concurrently.
    const segmentFiles: string[] = [];
    for (const [index, segment] of plan.entries()) {
      const segmentFile = path.join(tmpDir, `segment-${index}.mp4`);
      await runFfmpeg(
        buildSegmentCommand(segment, segmentFile),
        SEGMENT_TIMEOUT_MS,
      );
      segmentFiles.push(segmentFile);
    }

    // Pass 2
    const listFile = path.join(tmpDir, "concat.txt");
    await writeFile(
      listFile,
      segmentFiles.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join("\n"),
    );
    const silentVideo = path.join(tmpDir, "silent.mp4");
    await runFfmpeg(buildConcatCommand(listFile, silentVideo), CONCAT_TIMEOUT_MS);

    // Pass 3 — render to the temp dir, then move into place only on
    // success. Writing straight to outPath means a failed or timed-out pass
    // leaves a CORRUPT MP4 at the destination: +faststart relocates the moov
    // atom in a final muxing step, so a killed render reliably produces an
    // unplayable file that nonetheless exists. A caller that retries and
    // uploads would ship it.
    const duration = plan.reduce((sum, segment) => sum + segment.duration, 0);
    const targetDuration = Math.min(duration, TARGET_SECONDS);
    // Normalise BGM to exactly targetDuration BEFORE pass 3 — see
    // buildNormalizeBgmCommand for why this has to be a separate pass rather
    // than looping/trimming inside pass 3's own filtergraph.
    const normalizedBgmPath = await normalizeBgm(bgmPath, targetDuration, tmpDir);
    const finalTmp = path.join(tmpDir, "final.mp4");
    await runFfmpeg(
      buildOverlayAndAudioCommand(
        silentVideo,
        overlayPng,
        normalizedBgmPath,
        targetDuration,
        finalTmp,
      ),
      FINAL_TIMEOUT_MS,
    );
    try {
      await rename(finalTmp, input.outPath);
    } catch (renameError) {
      // EXDEV: the temp dir and outPath can be on different filesystems.
      // Copy to a sibling of the destination first, then rename WITHIN that
      // filesystem — a bare copyFile is not atomic and would reintroduce the
      // truncated-file-at-outPath state this whole block exists to prevent.
      // pid-suffixed so two concurrent renders to one outPath cannot collide.
      const staged = `${input.outPath}.${process.pid}.part`;
      try {
        await copyFile(finalTmp, staged);
        await rename(staged, input.outPath);
      } catch (copyError) {
        await unlink(staged).catch(() => undefined);
        // Surface both: not every rename failure is EXDEV, and swallowing the
        // first one hides EACCES/ENOENT behind whatever copyFile reports.
        throw new Error(
          `Could not move the rendered reel into place ` +
            `(rename: ${String(renameError)}; copy: ${String(copyError)})`,
        );
      }
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}
