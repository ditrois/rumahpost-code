import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Guard for a failure mode that every other check in this repo misses.
//
// Next's "use server" transform builds a runtime export list from the
// module's export NAMES and emits `registerServerReference(<name>, ...)` for
// each one. A re-exported type (`export type { X }`) is in that list, but
// type erasure has already removed the binding — so the emitted code
// references an identifier that does not exist and the module throws
// "X is not defined" the moment it is evaluated.
//
// This shipped to production twice (src/actions/import-rumah123.ts, and
// src/actions/posting-config.ts before it) because `tsc --noEmit`, eslint
// and `next build` all pass: the emitted code is only wrong at runtime, and
// nothing evaluates these modules at build time. The only symptom is the
// dashboard error boundary.
//
// Inline `export type X = ...` declarations are deliberately NOT flagged —
// those are erased whole and never enter the export list. Verified against
// the built output: only the re-export form is registered.

const ACTIONS_DIR = path.join(process.cwd(), "src", "actions");

/** `export type { A, B };` and `export type { A } from "...";` */
const TYPE_REEXPORT = /^\s*export\s+type\s*\{/m;

function actionFiles(): string[] {
  return readdirSync(ACTIONS_DIR)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
    .map((name) => path.join(ACTIONS_DIR, name));
}

describe('"use server" modules', () => {
  it("never re-export a type, which Next emits as a reference to an erased binding", () => {
    const offenders = actionFiles()
      .map((file) => ({ file, source: readFileSync(file, "utf8") }))
      .filter(({ source }) => source.includes('"use server"'))
      .filter(({ source }) => TYPE_REEXPORT.test(source))
      .map(({ file }) => path.relative(process.cwd(), file));

    expect(offenders).toEqual([]);
  });

  it("covers every action module, so the guard cannot silently scan nothing", () => {
    const files = actionFiles();
    expect(files.length).toBeGreaterThan(5);
    expect(files.some((f) => f.endsWith("import-rumah123.ts"))).toBe(true);
  });
});
