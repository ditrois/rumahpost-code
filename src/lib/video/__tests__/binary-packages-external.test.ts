import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import nextConfig from "../../../../next.config";

// Guard for a build-time failure that no test, typecheck or lint could see.
//
// ffmpeg-static and ffprobe-static compute their binary path from __dirname
// at require time. When such a package is BUNDLED, the bundler freezes
// __dirname into a build-time placeholder, and the compiled output becomes
//   path.join("/ROOT/node_modules/ffprobe-static", "bin", platform, arch)
// which does not exist at runtime. ffprobe-static shipped that way: every
// probe failed with ENOENT, isPlayableAudio() swallowed it and returned
// false, and the symptom was "not a playable audio file" against a valid
// bundled MP3 — with no reel able to render at all.
//
// The rule is mechanical, so it is checked mechanically: a dependency whose
// entry point reads __dirname resolves paths relative to its own location on
// disk, which bundling breaks — it must be listed in serverExternalPackages.
// Across the current dependency tree this matches exactly ffmpeg-static and
// ffprobe-static, with no false positives.

const ROOT = path.join(__dirname, "..", "..", "..", "..");
const SRC = path.join(ROOT, "src");
const NODE_MODULES = path.join(ROOT, "node_modules");

/** Bare package specifiers imported anywhere under src/. */
function importedPackages(): Set<string> {
  const packages = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.tsx?$/.test(entry)) continue;
      const source = readFileSync(full, "utf8");
      for (const match of source.matchAll(/from\s+"([^"]+)"/g)) {
        const specifier = match[1]!;
        if (specifier.startsWith(".") || specifier.startsWith("@/")) continue;
        if (specifier.startsWith("node:")) continue;
        // "@scope/name" keeps two segments, "name/sub" keeps one.
        const parts = specifier.split("/");
        packages.add(specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!);
      }
    }
  };
  walk(SRC);
  return packages;
}

/** Resolves a package's entry file without executing it. */
function entrySourceOf(pkg: string): string | null {
  const dir = path.join(NODE_MODULES, pkg);
  const manifestPath = path.join(dir, "package.json");
  if (!existsSync(manifestPath)) return null;

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    main?: string;
  };
  const entry = path.join(dir, manifest.main ?? "index.js");
  return existsSync(entry) && statSync(entry).isFile()
    ? readFileSync(entry, "utf8")
    : null;
}

describe("packages that resolve a binary path from __dirname", () => {
  const external = new Set(nextConfig.serverExternalPackages ?? []);

  it("are all listed in serverExternalPackages", () => {
    const mustBeExternal = [...importedPackages()]
      .filter((pkg) => entrySourceOf(pkg)?.includes("__dirname"))
      .sort();

    // Sanity: the detector has to actually find the two known cases,
    // otherwise this test passes by matching nothing.
    expect(mustBeExternal).toContain("ffprobe-static");
    expect(mustBeExternal).toContain("ffmpeg-static");

    expect(mustBeExternal.filter((pkg) => !external.has(pkg))).toEqual([]);
  });
});
