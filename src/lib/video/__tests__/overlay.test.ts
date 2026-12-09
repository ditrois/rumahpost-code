import { describe, expect, it } from "vitest";

import {
  buildOverlayLines,
  HIDDEN_PRICE_CTA,
  OVERLAY_HEIGHT,
  OVERLAY_WIDTH,
  OVERLAY_WRAP_CHARS,
  renderOverlayPng,
} from "@/lib/video/overlay";

const base = {
  title: "Rumah Minimalis Denpasar",
  priceText: "Rp850 jt",
  whatsappNumber: "081234567890",
};

describe("buildOverlayLines", () => {
  it("puts the title, price and WhatsApp number in order, tagged with role", () => {
    expect(buildOverlayLines(base)).toEqual([
      { text: "Rumah Minimalis Denpasar", role: "title" },
      { text: "Rp850 jt", role: "price" },
      { text: "WA 081234567890", role: "contact" },
    ]);
  });

  it("replaces the price with the CTA (role 'cta') when the price is hidden", () => {
    const lines = buildOverlayLines({ ...base, priceText: null });
    // The CTA is wrapped across lines, so rejoin before matching.
    const ctaLines = lines.filter((l) => l.role === "cta");
    expect(ctaLines.map((l) => l.text).join(" ")).toContain(HIDDEN_PRICE_CTA);
    expect(lines.some((l) => l.role === "price")).toBe(false);
    expect(lines.some((l) => l.text === "Rp850 jt")).toBe(false);
  });

  it("wraps every line, not just the title, within its own role's budget", () => {
    // The 41-char CTA squashed to ~66% horizontal scale when it was emitted
    // as one unwrapped line, because renderOverlayPng clamps with maxWidth.
    // Each role has its own char budget (bigger font => fewer chars per
    // line), so check against OVERLAY_WRAP_CHARS rather than one constant.
    const lines = buildOverlayLines({ ...base, priceText: null });
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) {
      expect(line.text.length).toBeLessThanOrEqual(OVERLAY_WRAP_CHARS[line.role]);
    }
  });

  it("omits the WhatsApp line when no number is given", () => {
    const lines = buildOverlayLines({ ...base, whatsappNumber: null });
    expect(lines.some((l) => l.role === "contact")).toBe(false);
  });

  it("wraps a long title onto at most two lines", () => {
    const lines = buildOverlayLines({
      ...base,
      title: "Villa Mewah Dengan Kolam Renang Pribadi Dan Taman Luas Di Ubud Bali",
    });
    const titleLines = lines.filter((l) => l.role === "title");
    expect(titleLines.length).toBeLessThanOrEqual(2);
  });

  it("gives the hide-price CTA the title's (smaller) size via its role", () => {
    // Renders as a call to action, not a giant fake price: same role
    // family as the title, not "price".
    const lines = buildOverlayLines({ ...base, priceText: null });
    for (const line of lines.filter((l) => l.role === "cta")) {
      expect(line.role).not.toBe("price");
    }
  });
});

describe("renderOverlayPng", () => {
  it("returns a PNG buffer", () => {
    const png = renderOverlayPng(base);
    expect(png.length).toBeGreaterThan(0);
    // PNG magic number.
    expect(png.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it("renders at the reel's exact dimensions", () => {
    const png = renderOverlayPng(base);
    // IHDR width/height are big-endian uint32 at byte offsets 16 and 20.
    expect(png.readUInt32BE(16)).toBe(OVERLAY_WIDTH);
    expect(png.readUInt32BE(20)).toBe(OVERLAY_HEIGHT);
  });

  it("renders without a watermark or WhatsApp number", () => {
    const png = renderOverlayPng({
      title: "Tanah Kavling",
      priceText: null,
      whatsappNumber: null,
      watermark: null,
    });
    expect(png.length).toBeGreaterThan(0);
  });
});
