import { describe, expect, it } from "vitest";

import {
  buildLayout,
  composeOverlayImage,
  HIDDEN_PRICE_TEXT,
  scaleUnit,
  TEMPLATE_LABELS,
  type ListingOverlayInput,
} from "@/lib/image/listing-overlay";

const INPUT: ListingOverlayInput = {
  title: "Rumah Mewah Dua Lantai di Kebayoran Baru Dengan Taman Luas",
  priceText: "Rp 1,5 M",
  locationText: "Kebayoran Baru, Jakarta Selatan",
  specsText: "LT 120 m² | LB 90 m² | 3 KT | 2 KM",
  whatsappNumber: "6281234567890",
  watermark: "Devi Property",
};

/** The aspect ratios agents actually upload. */
const RATIOS: [string, number, number][] = [
  ["portrait 4:5", 1080, 1350],
  ["square 1:1", 1080, 1080],
  ["landscape 3:2", 1620, 1080],
  ["wide 16:9", 1920, 1080],
  ["tall 9:16", 1080, 1920],
];

describe("scaleUnit", () => {
  it("measures the SHORT edge", () => {
    // Scaling by width alone gives tiny text on a tall crop and huge text on
    // a wide one; the short edge is what bounds the tighter direction.
    expect(scaleUnit(1080, 1920)).toBe(1080);
    expect(scaleUnit(1920, 1080)).toBe(1080);
  });
});

describe("buildLayout", () => {
  it.each(RATIOS)("keeps every line inside the frame on %s", (_, w, h) => {
    for (const template of ["MINIMAL", "BARIS_BAWAH", "DETAIL_PROPERTI"] as const) {
      const layout = buildLayout(template, INPUT, w, h);
      const unit = scaleUnit(w, h);
      const padding = unit * 0.05;
      const gap = unit * 0.02;
      const total = layout.lines.reduce((sum, l) => sum + l.size + gap, 0);

      // The whole block plus its padding has to fit the image height.
      expect(total + padding * 2, `${template} ${w}x${h}`).toBeLessThan(h);
      // And sit inside the darkened band, so text never lands on bare photo.
      if (layout.scrimHeight > 0) {
        expect(total + padding).toBeLessThanOrEqual(h * layout.scrimHeight);
      }
    }
  });

  it("shows a call to action instead of the price when hidden", () => {
    const layout = buildLayout(
      "BARIS_BAWAH",
      { ...INPUT, priceText: null },
      1080,
      1350,
    );
    const texts = layout.lines.map((l) => l.text);
    expect(texts).toContain(HIDDEN_PRICE_TEXT);
    expect(texts.join(" ")).not.toContain("Rp");
  });

  it("MINIMAL draws only the price, covering the least of the photo", () => {
    const layout = buildLayout("MINIMAL", INPUT, 1080, 1350);
    expect(layout.lines).toHaveLength(1);
    expect(layout.lines[0]!.text).toBe("Rp 1,5 M");
    expect(layout.scrimHeight).toBe(0);
  });

  it("DETAIL_PROPERTI carries specs, location, price and WhatsApp", () => {
    const layout = buildLayout("DETAIL_PROPERTI", INPUT, 1080, 1350);
    const joined = layout.lines.map((l) => l.text).join(" | ");
    expect(joined).toContain("LT 120 m²");
    expect(joined).toContain("Kebayoran Baru");
    expect(joined).toContain("Rp 1,5 M");
    expect(joined).toContain("6281234567890");
  });

  it("omits WhatsApp when the agent has no number", () => {
    const layout = buildLayout(
      "DETAIL_PROPERTI",
      { ...INPUT, whatsappNumber: null },
      1080,
      1350,
    );
    expect(layout.lines.map((l) => l.text).join(" ")).not.toContain("WA ");
  });

  it("wraps a long title to at most two lines", () => {
    // An unbounded wrap would push the price out of the scrim on a short
    // image; the cap is what keeps the block's height predictable.
    const layout = buildLayout("BARIS_BAWAH", INPUT, 1080, 1080);
    const titleLines = layout.lines.filter((l) => l.weight === "normal");
    expect(titleLines.length).toBeLessThanOrEqual(2);
  });

  it("draws nothing for NONE", () => {
    const layout = buildLayout("NONE", INPUT, 1080, 1350);
    expect(layout.lines).toEqual([]);
    expect(layout.scrimHeight).toBe(0);
  });

  it("labels every template for the settings page", () => {
    expect(Object.keys(TEMPLATE_LABELS)).toEqual([
      "NONE",
      "MINIMAL",
      "BARIS_BAWAH",
      "DETAIL_PROPERTI",
    ]);
  });
});

describe("composeOverlayImage", () => {
  /** A minimal valid JPEG, generated rather than committed as a fixture. */
  async function sourcePhoto(width: number, height: number): Promise<Buffer> {
    const { createCanvas } = await import("@napi-rs/canvas");
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#3b7d5a";
    ctx.fillRect(0, 0, width, height);
    return canvas.encode("jpeg", 90);
  }

  it("returns a JPEG at the SOURCE dimensions, not a fixed canvas", async () => {
    // The reel overlay is a fixed 720x1280; these must follow the photo, or
    // a landscape shot would be letterboxed or cropped.
    const source = await sourcePhoto(1600, 900);
    const out = await composeOverlayImage(source, "DETAIL_PROPERTI", INPUT);

    const { loadImage } = await import("@napi-rs/canvas");
    const image = await loadImage(out);
    expect(image.width).toBe(1600);
    expect(image.height).toBe(900);
    expect(out.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8])); // JPEG SOI
  });

  it("changes the pixels — the overlay is actually drawn", async () => {
    const source = await sourcePhoto(1080, 1350);
    const plain = await composeOverlayImage(source, "NONE", INPUT);
    const withOverlay = await composeOverlayImage(source, "MINIMAL", INPUT);
    expect(withOverlay.equals(plain)).toBe(false);
  });

  it("never mutates the source buffer", async () => {
    const source = await sourcePhoto(1080, 1080);
    const before = Buffer.from(source);
    await composeOverlayImage(source, "DETAIL_PROPERTI", INPUT);
    expect(source.equals(before)).toBe(true);
  });
});
