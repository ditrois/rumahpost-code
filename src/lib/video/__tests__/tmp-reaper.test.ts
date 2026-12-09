import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { sweepStaleRenderTempDirs } from "@/lib/video/tmp-reaper";

// Every test points `tmpRoot` at its own throwaway directory rather than the
// real os.tmpdir() — the "unrelated directory is never touched" case below
// is exactly the scenario a bug here would get wrong, so these tests must
// not run for real against a shared temp directory.
let testRoot: string;

const NOW = new Date("2026-08-06T12:00:00.000Z");
const STALE_MTIME = new Date(NOW.getTime() - 3 * 60 * 60 * 1000); // 3h old
const FRESH_MTIME = new Date(NOW.getTime() - 5 * 60 * 1000); // 5m old

async function makeDir(name: string, mtime: Date): Promise<string> {
  const dirPath = path.join(testRoot, name);
  await mkdir(dirPath);
  await writeFile(path.join(dirPath, "placeholder"), "x");
  await utimes(dirPath, mtime, mtime);
  return dirPath;
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  testRoot = await mkdtemp(path.join(os.tmpdir(), "reaper-test-root-"));
});

afterEach(async () => {
  await rm(testRoot, { recursive: true, force: true });
});

describe("sweepStaleRenderTempDirs", () => {
  it("removes a stale listing-reel-* directory", async () => {
    const dirPath = await makeDir("listing-reel-abc123", STALE_MTIME);

    const result = await sweepStaleRenderTempDirs(NOW, testRoot);

    expect(result).toEqual({ swept: 1 });
    expect(await exists(dirPath)).toBe(false);
  });

  it("removes a stale listing-video-* directory", async () => {
    const dirPath = await makeDir("listing-video-xyz789", STALE_MTIME);

    const result = await sweepStaleRenderTempDirs(NOW, testRoot);

    expect(result).toEqual({ swept: 1 });
    expect(await exists(dirPath)).toBe(false);
  });

  it("does not remove a recent matching directory", async () => {
    const dirPath = await makeDir("listing-reel-fresh", FRESH_MTIME);

    const result = await sweepStaleRenderTempDirs(NOW, testRoot);

    expect(result).toEqual({ swept: 0 });
    expect(await exists(dirPath)).toBe(true);
  });

  it("never touches an unrelated directory, even a very old one", async () => {
    const dirPath = await makeDir(
      "some-other-apps-cache",
      new Date(NOW.getTime() - 30 * 24 * 60 * 60 * 1000), // 30 days old
    );

    const result = await sweepStaleRenderTempDirs(NOW, testRoot);

    expect(result).toEqual({ swept: 0 });
    expect(await exists(dirPath)).toBe(true);
  });

  it("sweeps only the matching stale directories, leaving the rest", async () => {
    const stale = await makeDir("listing-reel-stale", STALE_MTIME);
    const fresh = await makeDir("listing-video-fresh", FRESH_MTIME);
    const unrelated = await makeDir("unrelated-thing", STALE_MTIME);

    const result = await sweepStaleRenderTempDirs(NOW, testRoot);

    expect(result).toEqual({ swept: 1 });
    expect(await exists(stale)).toBe(false);
    expect(await exists(fresh)).toBe(true);
    expect(await exists(unrelated)).toBe(true);
  });

  it("ignores a file (not a directory) that happens to match the prefix", async () => {
    const filePath = path.join(testRoot, "listing-reel-not-a-dir");
    await writeFile(filePath, "x");
    await utimes(filePath, STALE_MTIME, STALE_MTIME);

    const result = await sweepStaleRenderTempDirs(NOW, testRoot);

    expect(result).toEqual({ swept: 0 });
    expect(await exists(filePath)).toBe(true);
  });

  it("returns swept: 0 without throwing when tmpRoot does not exist", async () => {
    const result = await sweepStaleRenderTempDirs(
      NOW,
      path.join(testRoot, "does-not-exist"),
    );

    expect(result).toEqual({ swept: 0 });
  });
});
