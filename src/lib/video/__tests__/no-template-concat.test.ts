import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Bans a source pattern that the bundler miscompiles.
//
// Concatenating two INTERPOLATED template literals with `+` drops the
// trailing static chunk of the first one. The ffmpeg scale filter was
// written as
//
//   `scale=${W}:${H}:force_original_aspect_ratio=increase,` +
//   `crop=${W}:${H},setsar=1,fps=${FPS}`
//
// and compiled to "scale=720:1280crop=720:1280,setsar=1,fps=24" — the
// ":force_original_aspect_ratio=increase," silently gone. Every render in
// production died with "Error applying option '1280crop' to filter 'scale'".
//
// Nothing else caught it: the source is correct, so tests, typecheck and
// lint all pass while the shipped bundle is wrong. Concatenating a template
// with a plain string literal folds fine (the DST message in
// slot-generator.ts does exactly that and survives) — only template + template
// is affected, so only that is banned here.
//
// Write one template literal instead, or join an array.

const SRC = path.join(__dirname, "..", "..", "..");

/** `` `…${x}…` + `…${y}…` `` across one or more lines. */
const TEMPLATE_CONCAT = /`[^`]*\$\{[^`]*`\s*\+\s*\n?\s*`[^`]*\$\{/;

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== "__tests__") sourceFiles(full, found);
      continue;
    }
    if (/\.tsx?$/.test(entry)) found.push(full);
  }
  return found;
}

describe("interpolated template literals", () => {
  it("are never joined to each other with +, which the bundler miscompiles", () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => TEMPLATE_CONCAT.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(SRC, file));

    expect(offenders).toEqual([]);
  });

  it("detects the pattern it is meant to ban", () => {
    // Guards the regex itself: a detector that matches nothing would let this
    // test pass while the codebase reintroduced the bug.
    const sample = [
      "const filter =",
      "  `scale=${W}:${H}:force_original_aspect_ratio=increase,` +",
      "  `crop=${W}:${H},setsar=1`;",
    ].join("\n");
    expect(TEMPLATE_CONCAT.test(sample)).toBe(true);

    // A template joined to a plain string is fine and must not be flagged.
    const allowed = ['const message = `hello ${name} and ` +', '  "goodbye";'].join("\n");
    expect(TEMPLATE_CONCAT.test(allowed)).toBe(false);
  });
});
