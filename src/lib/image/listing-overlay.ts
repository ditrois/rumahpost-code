import path from "node:path";

import {
  createCanvas,
  GlobalFonts,
  loadImage,
  type SKRSContext2D,
} from "@napi-rs/canvas";

import type { ImageOverlayTemplate } from "@prisma/client";

import { HIDDEN_PRICE_TEXT } from "@/lib/image/overlay-templates";
import { wrapTitle } from "@/lib/video/text";

// Burns a listing overlay onto a COPY of a property photo.
//
// Separate from src/lib/video/overlay.ts on purpose: that renders a fixed
// 720x1280 TRANSPARENT PNG to composite over a reel, where the canvas size
// is known and constant. These draw onto a real photo at whatever aspect
// ratio the agent uploaded, so every dimension has to be derived from the
// image rather than hardcoded — a layout tuned for 9:16 puts its text off
// the frame on a 3:2 landscape shot.
//
// Same font as the reel overlay (bundled DejaVu Sans, registered once) so an
// agent's photo posts and video posts read as the same brand.

export {
  HIDDEN_PRICE_TEXT,
  OVERLAY_TEMPLATES,
  TEMPLATE_DESCRIPTIONS,
  TEMPLATE_LABELS,
} from "@/lib/image/overlay-templates";

const FONT_FAMILY = "DejaVu Sans";
let fontRegistered = false;

function ensureFont(): void {
  if (fontRegistered) return;
  GlobalFonts.registerFromPath(
    path.join(process.cwd(), "assets", "fonts", "DejaVuSans.ttf"),
    FONT_FAMILY,
  );
  fontRegistered = true;
}

export interface ListingOverlayInput {
  title: string;
  /** null means the agent hid the price. */
  priceText: string | null;
  locationText: string | null;
  specsText: string | null;
  whatsappNumber: string | null;
  watermark: string | null;
}

/**
 * Every size is a fraction of the image's SHORT edge.
 *
 * Scaling by width alone makes text tiny on a tall portrait crop and huge on
 * a wide landscape one; the short edge is what actually bounds how much room
 * the text has in the tighter direction, so it keeps type visually constant
 * across the aspect ratios agents upload.
 */
export function scaleUnit(width: number, height: number): number {
  return Math.min(width, height);
}

/** Character budget for one wrapped line at a given font size. */
function wrapCharsFor(fontSize: number, width: number): number {
  // DejaVu Sans averages ~0.55em per glyph; a little conservative so a
  // wrapped line never overruns the padded width.
  return Math.max(8, Math.floor(width / (fontSize * 0.55)));
}

interface Layout {
  /** Fraction of image height covered by the darkened band, 0 when none. */
  scrimHeight: number;
  lines: { text: string; size: number; weight: "bold" | "normal" }[];
}

/**
 * Decides what each template draws, as pure data.
 *
 * Kept separate from the canvas calls so the layout can be asserted at
 * several aspect ratios in tests without rendering pixels — the thing that
 * actually breaks is text overflowing, not the drawing itself.
 */
export function buildLayout(
  template: ImageOverlayTemplate,
  input: ListingOverlayInput,
  width: number,
  height: number,
): Layout {
  const unit = scaleUnit(width, height);
  const contentWidth = width - unit * 0.1;
  const price = input.priceText ?? HIDDEN_PRICE_TEXT;

  if (template === "MINIMAL") {
    const size = unit * 0.075;
    return { scrimHeight: 0, lines: [{ text: price, size, weight: "bold" }] };
  }

  if (template === "BARIS_BAWAH") {
    const titleSize = unit * 0.045;
    const priceSize = unit * 0.075;
    const titleLines = wrapTitle(
      input.title,
      wrapCharsFor(titleSize, contentWidth),
    ).slice(0, 2);
    return {
      scrimHeight: 0.3,
      lines: [
        ...titleLines.map((text) => ({
          text,
          size: titleSize,
          weight: "normal" as const,
        })),
        { text: price, size: priceSize, weight: "bold" as const },
      ],
    };
  }

  if (template === "DETAIL_PROPERTI") {
    const bodySize = unit * 0.04;
    const priceSize = unit * 0.07;
    const titleLines = wrapTitle(
      input.title,
      wrapCharsFor(bodySize, contentWidth),
    ).slice(0, 2);
    const detail = [input.specsText, input.locationText].filter(
      (line): line is string => Boolean(line),
    );
    return {
      scrimHeight: 0.45,
      lines: [
        ...titleLines.map((text) => ({
          text,
          size: bodySize,
          weight: "normal" as const,
        })),
        ...detail.map((text) => ({
          text,
          size: bodySize,
          weight: "normal" as const,
        })),
        { text: price, size: priceSize, weight: "bold" as const },
        ...(input.whatsappNumber
          ? [
              {
                text: `WA ${input.whatsappNumber}`,
                size: bodySize,
                weight: "normal" as const,
              },
            ]
          : []),
      ],
    };
  }

  return { scrimHeight: 0, lines: [] };
}

function drawScrim(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  fraction: number,
): void {
  if (fraction <= 0) return;
  const top = height * (1 - fraction);
  const gradient = ctx.createLinearGradient(0, top, 0, height);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, "rgba(0,0,0,0.72)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, top, width, height - top);
}

/**
 * Composites `template` onto `photo` and returns a JPEG buffer.
 *
 * The caller uploads the result as a NEW Cloudinary asset — this never
 * writes back over the agent's original photo.
 */
export async function composeOverlayImage(
  photo: Buffer,
  template: ImageOverlayTemplate,
  input: ListingOverlayInput,
): Promise<Buffer> {
  ensureFont();
  const image = await loadImage(photo);
  const width = image.width;
  const height = image.height;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, width, height);

  const layout = buildLayout(template, input, width, height);
  drawScrim(ctx, width, height, layout.scrimHeight);

  const unit = scaleUnit(width, height);
  const padding = unit * 0.05;

  if (template === "MINIMAL") {
    // Top-left chip: the property itself is almost always centre-frame, and
    // the bottom is where platform chrome sits.
    const line = layout.lines[0];
    if (line) {
      ctx.font = `bold ${line.size}px "${FONT_FAMILY}"`;
      const metrics = ctx.measureText(line.text);
      const boxPad = line.size * 0.4;
      const boxW = metrics.width + boxPad * 2;
      const boxH = line.size + boxPad * 1.6;
      ctx.fillStyle = "rgba(0,0,0,0.62)";
      ctx.fillRect(padding, padding, boxW, boxH);
      ctx.fillStyle = "#ffffff";
      ctx.textBaseline = "top";
      ctx.fillText(line.text, padding + boxPad, padding + boxPad * 0.8);
    }
  } else if (layout.lines.length > 0) {
    // Bottom-anchored block, drawn upward from the baseline so adding a line
    // grows the block into the scrim rather than pushing text off-frame.
    const gap = unit * 0.02;
    const totalHeight = layout.lines.reduce(
      (sum, line) => sum + line.size + gap,
      0,
    );
    let y = height - padding - totalHeight;
    ctx.textBaseline = "top";
    for (const line of layout.lines) {
      ctx.font = `${line.weight === "bold" ? "bold " : ""}${line.size}px "${FONT_FAMILY}"`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(line.text, padding, y);
      y += line.size + gap;
    }
  }

  if (input.watermark) {
    const size = unit * 0.032;
    ctx.font = `${size}px "${FONT_FAMILY}"`;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.textBaseline = "top";
    const metrics = ctx.measureText(input.watermark);
    ctx.fillText(input.watermark, width - padding - metrics.width, padding);
  }

  return canvas.encode("jpeg", 88);
}
