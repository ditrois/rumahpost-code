import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import ffmpegPath from "ffmpeg-static";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { resolveBgmPath } from "@/lib/video/bgm";
import { isPlayableAudio } from "@/lib/video/probe";

// Hits the local Postgres; candidate tracks are served via msw (the
// codebase's existing pattern) so no network access is required.
const execFileAsync = promisify(execFile);
const AUDIO_HOST = "https://audio.fixture.test";

let tmpDir: string;
let goodMp3: Buffer;

const server = setupServer(
  http.get(`${AUDIO_HOST}/good.mp3`, () =>
    HttpResponse.arrayBuffer(goodMp3.buffer as ArrayBuffer, {
      headers: { "content-type": "audio/mpeg" },
    }),
  ),
  http.get(`${AUDIO_HOST}/broken.mp3`, () =>
    HttpResponse.text("not actually an mp3", {
      headers: { "content-type": "audio/mpeg" },
    }),
  ),
  // A candidate whose HTTP request fails outright — distinct from
  // broken.mp3, which succeeds at the network layer but fails ffprobe
  // decoding. downloadToFile throws on a non-ok response, so this exercises
  // resolveBgmPath's other catch path (video.bgm.download_failed).
  http.get(`${AUDIO_HOST}/missing.mp3`, () => new HttpResponse(null, { status: 500 })),
);

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "bgm-test-"));
  const tonePath = path.join(tmpDir, "tone.mp3");
  await execFileAsync(ffmpegPath!, [
    "-f", "lavfi",
    "-i", "sine=frequency=440:duration=3",
    "-c:a", "libmp3lame",
    "-y", tonePath,
  ]);
  goodMp3 = await readFile(tonePath);
  server.listen({ onUnhandledRequest: "error" });
}, 60_000);

afterAll(async () => {
  server.close();
  await rm(tmpDir, { recursive: true, force: true });
});

afterEach(async () => {
  await db.audio.deleteMany({});
});

describe("resolveBgmPath", () => {
  it("falls back to the bundled track when the library is empty", async () => {
    const resolved = await resolveBgmPath(tmpDir, null);
    expect(resolved).toContain("fallback-bgm.mp3");
  });

  it("downloads an active track from the library", async () => {
    await db.audio.create({
      data: { name: "Tone", category: "Instrumental", fileUrl: `${AUDIO_HOST}/good.mp3`, isActive: true },
    });
    const resolved = await resolveBgmPath(tmpDir, null);
    expect(resolved).not.toContain("fallback-bgm.mp3");
    expect(await isPlayableAudio(resolved)).toBe(true);
  });

  it("ignores inactive tracks", async () => {
    await db.audio.create({
      data: { name: "Off", category: "Instrumental", fileUrl: `${AUDIO_HOST}/good.mp3`, isActive: false },
    });
    expect(await resolveBgmPath(tmpDir, null)).toContain("fallback-bgm.mp3");
  });

  it("only picks tracks in the requested category", async () => {
    await db.audio.create({
      data: { name: "Tone", category: "Instrumental", fileUrl: `${AUDIO_HOST}/good.mp3`, isActive: true },
    });
    expect(await resolveBgmPath(tmpDir, "Akustik")).toContain("fallback-bgm.mp3");
    expect(await resolveBgmPath(tmpDir, "Instrumental")).not.toContain("fallback-bgm.mp3");
  });

  it("falls back when the only track is not decodable", async () => {
    await db.audio.create({
      data: { name: "Broken", category: "Instrumental", fileUrl: `${AUDIO_HOST}/broken.mp3`, isActive: true },
    });
    expect(await resolveBgmPath(tmpDir, null)).toContain("fallback-bgm.mp3");
  });

  it("falls back when the only track's download fails outright (not just undecodable bytes)", async () => {
    // Distinct from the "not decodable" case above: this fails at the HTTP
    // layer (downloadToFile throws), never reaching isPlayableAudio at all.
    await db.audio.create({
      data: { name: "Down", category: "Instrumental", fileUrl: `${AUDIO_HOST}/missing.mp3`, isActive: true },
    });
    expect(await resolveBgmPath(tmpDir, null)).toContain("fallback-bgm.mp3");
  });

  it("tries the next candidate when an earlier one's download fails", async () => {
    // Pin the shuffle so the failing candidate is tried first — otherwise
    // this test would only sometimes exercise the retry path.
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      await db.audio.create({
        data: { name: "Down", category: "Instrumental", fileUrl: `${AUDIO_HOST}/missing.mp3`, isActive: true },
      });
      await db.audio.create({
        data: { name: "Tone", category: "Instrumental", fileUrl: `${AUDIO_HOST}/good.mp3`, isActive: true },
      });
      const resolved = await resolveBgmPath(tmpDir, null);
      expect(resolved).not.toContain("fallback-bgm.mp3");
      expect(await isPlayableAudio(resolved)).toBe(true);
    } finally {
      randomSpy.mockRestore();
    }
  });
});
