import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import ffmpegPath from "ffmpeg-static";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isPlayableAudio, probeDuration } from "@/lib/video/probe";

// Spawns the real ffmpeg/ffprobe binaries. Fixtures are synthesised rather
// than committed so no binary blobs enter the repo.
const execFileAsync = promisify(execFile);

let tmpDir: string;
let tonePath: string;
let garbagePath: string;

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "probe-test-"));
  tonePath = path.join(tmpDir, "tone.mp3");
  garbagePath = path.join(tmpDir, "garbage.mp3");

  await execFileAsync(ffmpegPath!, [
    "-f", "lavfi",
    "-i", "sine=frequency=440:duration=5",
    "-c:a", "libmp3lame",
    "-y", tonePath,
  ]);
  const { writeFile } = await import("node:fs/promises");
  await writeFile(garbagePath, "this is not an mp3");
}, 60_000);

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("probeDuration", () => {
  it("returns the duration of a real audio file", async () => {
    const seconds = await probeDuration(tonePath);
    expect(seconds).toBeGreaterThan(4.5);
    expect(seconds).toBeLessThan(5.5);
  }, 30_000);

  it("throws for a file ffprobe cannot parse", async () => {
    await expect(probeDuration(garbagePath)).rejects.toThrow();
  }, 30_000);
});

describe("isPlayableAudio", () => {
  it("is true for a decodable audio file", async () => {
    expect(await isPlayableAudio(tonePath)).toBe(true);
  }, 30_000);

  it("is false for garbage instead of throwing", async () => {
    expect(await isPlayableAudio(garbagePath)).toBe(false);
  }, 30_000);
});
