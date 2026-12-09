import { describe, expect, it } from "vitest";

import { wrapTitle } from "@/lib/video/text";

// Recovered from the deleted src/lib/video/__tests__/cards.test.ts (see
// commit 463e265, before the slideshow/cards module was retired in 28f80db).
// wrapTitle itself is unchanged; only its home module moved. buildOverlayLines
// now routes every centre line through it, a larger blast radius than
// before, so this file gives it direct coverage again.
describe("wrapTitle", () => {
  it("keeps a short title on one line", () => {
    expect(wrapTitle("Rumah Mewah", 26)).toEqual(["Rumah Mewah"]);
  });

  it("wraps at word boundaries onto two lines", () => {
    expect(wrapTitle("Rumah Mewah Dua Lantai Siap Huni", 20)).toEqual([
      "Rumah Mewah Dua",
      "Lantai Siap Huni",
    ]);
  });

  it("truncates the second line with an ellipsis when overflowing", () => {
    const lines = wrapTitle(
      "Rumah Super Mewah Dua Lantai Dengan Kolam Renang Dan Taman Luas",
      20,
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]!.length).toBeLessThanOrEqual(20);
    expect(lines[1]!.endsWith("…")).toBe(true);
  });

  it("hard-splits a single overlong word", () => {
    const lines = wrapTitle("Antidisestablishmentarianism", 10);
    expect(lines[0]!.length).toBeLessThanOrEqual(10);
  });
});
