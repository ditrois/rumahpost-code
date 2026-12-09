import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { createCanvas, loadImage } from "@napi-rs/canvas";
import ffmpegPath from "ffmpeg-static";
import { path as ffprobePath } from "ffprobe-static";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { renderListingReel } from "@/lib/video/render-reel";

// GOLDEN TEST: spawns the real ffmpeg-static binary and probes the produced
// MP4. Photo downloads are served from the committed fixture JPEGs via msw
// — the same pattern the retired render-slideshow golden test used — so the
// download → plan → 3-pass encode path runs for real without network and
// WITHOUT relaxing the https-only check in downloadMedia.
// BGM comes from the bundled fallback: the Audio table is empty here.
const execFileAsync = promisify(execFile);
const FIXTURES_DIR = path.join(__dirname, "fixtures");
const PHOTO_HOST = "https://photos.fixture.test";
const FIXTURES = ["photo-red.jpg", "photo-green.jpg", "photo-blue.jpg"];

const server = setupServer(
  http.get(`${PHOTO_HOST}/:name`, async ({ params }) => {
    const name = String(params.name);
    // Unknown names 404 on purpose: the failed-render test relies on a clean
    // HTTP failure rather than a handler that throws.
    if (!FIXTURES.includes(name)) return new HttpResponse(null, { status: 404 });
    const body = await readFile(path.join(FIXTURES_DIR, name));
    return HttpResponse.arrayBuffer(body.buffer as ArrayBuffer, {
      headers: { "content-type": "image/jpeg" },
    });
  }),
);

let tmpDir: string;

beforeAll(async () => {
  server.listen({ onUnhandledRequest: "error" });
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "reel-golden-"));
});

afterAll(async () => {
  server.close();
  await rm(tmpDir, { recursive: true, force: true });
});

interface Probed {
  format: { duration: string };
  streams: {
    codec_type: string;
    codec_name?: string;
    pix_fmt?: string;
    width?: number;
    height?: number;
    duration?: string;
  }[];
}

async function probe(file: string): Promise<Probed> {
  const { stdout } = await execFileAsync(ffprobePath, [
    "-v", "error",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    file,
  ]);
  return JSON.parse(stdout) as Probed;
}

/** Grabs a single frame at `atSeconds` as a PNG. */
async function extractFrame(
  video: string,
  atSeconds: number,
  outPath: string,
): Promise<void> {
  await execFileAsync(ffmpegPath!, [
    "-ss", String(atSeconds),
    "-i", video,
    "-frames:v", "1",
    "-y", outPath,
  ]);
}

/**
 * True when the given vertical band [topRatio, topRatio + heightRatio) of
 * frame height contains BOTH near-white and near-black pixels — i.e. the
 * overlay's white text with its black outline.
 *
 * The fixtures are flat single-colour photos (pure red/green/blue), so
 * neither near-white nor near-black can occur naturally. This is what
 * distinguishes "overlay present" from "overlay missing", which the
 * duration/dimension assertions cannot see.
 */
async function bandHasOverlayInk(
  framePath: string,
  topRatio: number,
  heightRatio: number,
): Promise<boolean> {
  const image = await loadImage(framePath);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);

  const bandTop = Math.floor(image.height * topRatio);
  const bandHeight = Math.floor(image.height * heightRatio);
  const { data } = ctx.getImageData(0, bandTop, image.width, bandHeight);

  let white = 0;
  let black = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    if (r > 230 && g > 230 && b > 230) white++;
    else if (r < 25 && g < 25 && b < 25) black++;
  }
  return white > 50 && black > 50;
}

// The lower-third text block's bottom sits at 82% of frame height (see
// BLOCK_BOTTOM_Y in overlay.ts) and, for this test's fixed overlay input
// (a one-line title, one-line price, one-line WhatsApp number), the block
// spans roughly 68%-82% of frame height. 64%-86% samples with margin on
// both sides without reaching into the scrim's fully-transparent fringe.
// This replaced a 40%-60% "centre band" sample that the redesign (issue
// #29) moved the text away from — see the "still discriminates" test below,
// which proves the old band would now go green while proving nothing.
const LOWER_THIRD_BAND_TOP_RATIO = 0.64;
const LOWER_THIRD_BAND_HEIGHT_RATIO = 0.22;

async function lowerThirdBandHasOverlayInk(framePath: string): Promise<boolean> {
  return bandHasOverlayInk(
    framePath,
    LOWER_THIRD_BAND_TOP_RATIO,
    LOWER_THIRD_BAND_HEIGHT_RATIO,
  );
}

describe("renderListingReel", () => {
  let outPath: string;

  beforeAll(async () => {
    // One real render, shared by the assertions below — it is the expensive
    // part of this file and none of the checks mutate it.
    outPath = path.join(tmpDir, "reel.mp4");
    await renderListingReel({
      photos: FIXTURES.map((name) => ({ url: `${PHOTO_HOST}/${name}` })),
      overlay: {
        title: "Rumah Minimalis Denpasar",
        priceText: "Rp850 jt",
        whatsappNumber: "081234567890",
        watermark: "rumahpost.com",
      },
      audioCategory: null,
      outPath,
    });
  }, 10 * 60_000);

  it("renders 60s at 720x1280", async () => {
    const probed = await probe(outPath);
    const video = probed.streams.find((s) => s.codec_type === "video");
    expect(video?.width).toBe(720);
    expect(video?.height).toBe(1280);
    expect(Number.parseFloat(probed.format.duration)).toBeGreaterThan(58);
    expect(Number.parseFloat(probed.format.duration)).toBeLessThan(62);
  });

  it("includes an audio track", async () => {
    // v2 REPLACES the old silent slideshow, which passed -an. This is the
    // assertion that proves the behaviour changed.
    const probed = await probe(outPath);
    expect(probed.streams.filter((s) => s.codec_type === "audio")).toHaveLength(1);
  });

  it("does not go silent before the video ends", async () => {
    // GOLDEN ASSERTION for the -shortest defect: production's -shortest
    // finalised the muxer the moment the video stream hit -t 60, discarding
    // whatever BGM audio was still queued — measured at 51.6s of audio
    // muxed into a 60.0s video, i.e. the last ~8.4s of every reel was
    // silent. Duration-of-container and stream-count assertions above both
    // passed under that defect; only comparing the AUDIO stream's own
    // duration against the VIDEO stream's would have caught it.
    const probed = await probe(outPath);
    const video = probed.streams.find((s) => s.codec_type === "video");
    const audio = probed.streams.find((s) => s.codec_type === "audio");
    const videoDuration = Number.parseFloat(video?.duration ?? "NaN");
    const audioDuration = Number.parseFloat(audio?.duration ?? "NaN");
    expect(Number.isFinite(videoDuration)).toBe(true);
    expect(Number.isFinite(audioDuration)).toBe(true);
    expect(Math.abs(videoDuration - audioDuration)).toBeLessThan(1);
  });

  it("encodes h264/yuv420p + aac for social platforms", async () => {
    // yuv420p is the difference between a reel that plays on Instagram and
    // WhatsApp and one that decodes as a green smear on some players.
    const probed = await probe(outPath);
    const video = probed.streams.find((s) => s.codec_type === "video");
    const audio = probed.streams.find((s) => s.codec_type === "audio");
    expect(video?.codec_name).toBe("h264");
    expect(video?.pix_fmt).toBe("yuv420p");
    expect(audio?.codec_name).toBe("aac");
  });

  it("keeps the overlay visible from the first segment to the last", async () => {
    // The two load-bearing ffmpeg details (output-side -ss, and -loop 1 on
    // the overlay PNG input) both exist to stop the text vanishing after the
    // first segment. Sampling near both ends is what actually catches that;
    // duration and dimensions cannot see it.
    const early = path.join(tmpDir, "frame-early.png");
    const late = path.join(tmpDir, "frame-late.png");
    await extractFrame(outPath, 1, early);
    await extractFrame(outPath, 55, late);

    expect(await lowerThirdBandHasOverlayInk(early)).toBe(true);
    expect(await lowerThirdBandHasOverlayInk(late)).toBe(true);
  }, 60_000);

  it("sampling band actually discriminates: the old 40-60% centre band is now empty", async () => {
    // Proof this is a real assertion and not a tautology. Before issue #29
    // the text was vertically centred, so 40%-60% of frame height was where
    // centreBandHasOverlayInk sampled. The redesign moved the block to the
    // lower third (bottom at 82% of frame height), so that old band is now
    // plain photo. If this ever comes back true, the lower-third band above
    // has stopped meaning anything and needs to move again.
    const frame = path.join(tmpDir, "frame-discriminates.png");
    await extractFrame(outPath, 1, frame);
    expect(await bandHasOverlayInk(frame, 0.4, 0.2)).toBe(false);
    // ... while the new lower-third band, on that very same frame, does.
    expect(await lowerThirdBandHasOverlayInk(frame)).toBe(true);
  }, 60_000);

  it("rejects a render with no media", async () => {
    await expect(
      renderListingReel({
        photos: [],
        overlay: { title: "x", priceText: null },
        audioCategory: null,
        outPath: path.join(tmpDir, "never.mp4"),
      }),
    ).rejects.toThrow(/at least one photo or clip/i);
  });

  it("leaves no file behind when a source download fails", async () => {
    // NOTE the narrow scope: this fails during download, before any ffmpeg
    // pass runs, so it does NOT gate the pass-3 temp-file-then-rename
    // behaviour. Gating that needs a seam to force a pass-3 failure; until
    // then the atomic-output guarantee is unverified by tests. Named for
    // what it actually proves so the gap stays visible.
    const failedPath = path.join(tmpDir, "failed.mp4");
    await expect(
      renderListingReel({
        photos: [{ url: `${PHOTO_HOST}/does-not-exist.jpg` }],
        overlay: { title: "x", priceText: null },
        audioCategory: null,
        outPath: failedPath,
      }),
    ).rejects.toThrow();
    await expect(stat(failedPath)).rejects.toThrow();
  });
});
