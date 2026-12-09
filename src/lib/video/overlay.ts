import path from "node:path";

import { createCanvas, GlobalFonts, type SKRSContext2D } from "@napi-rs/canvas";

import { wrapTitle } from "@/lib/video/text";

// The single overlay PNG composited over the WHOLE reel (ditrois's
// PropertyVideoBuilder::drawOverlay). This replaces the old intro/outro
// title cards: the text is now visible for all 60 seconds rather than only
// during the first and last three.
//
// Rendered with @napi-rs/canvas (prebuilt Skia) rather than ffmpeg's
// drawtext, because the Linux ffmpeg-static build ships without libfreetype
// and has no drawtext filter at all.

export const OVERLAY_WIDTH = 720;
export const OVERLAY_HEIGHT = 1280;

/**
 * Shown in place of the price when the agent enables hide-price. Emoji-free:
 * the bundled DejaVu Sans cannot render emoji, so this deliberately differs
 * from the caption's wording.
 */
export const HIDDEN_PRICE_CTA = 'Komen "info" untuk detail lengkap & harga';

// --- Lower-third layout (issue #29) -----------------------------------
//
// The block anchors to where the property photo has already receded from —
// the lower third — rather than dead centre over the house, and rather
// than the very bottom where Instagram/TikTok draw their own chrome
// (like/comment/share rail, caption, progress bar).
const BLOCK_BOTTOM_RATIO = 0.82;
const BLOCK_BOTTOM_Y = Math.round(OVERLAY_HEIGHT * BLOCK_BOTTOM_RATIO);

// Per-role type sizes: price is the hero, title sets context above it, the
// WhatsApp contact line is the smallest since it's read only by an already
// -interested viewer. The hide-price CTA borrows the title's size (see
// OverlayLineRole "cta") — at price size a 41-character sentence would be a
// giant fake price rather than a call to action.
const TITLE_FONT_SIZE = 38;
const TITLE_LINE_HEIGHT = 50;
const PRICE_FONT_SIZE = 68;
const PRICE_LINE_HEIGHT = 90;
const CONTACT_FONT_SIZE = 32;
const CONTACT_LINE_HEIGHT = 44;

// wrapTitle's maxChars is a character count, not a pixel measurement, so
// each role gets its own limit scaled from the size the original 24-char
// figure was tuned for (24 chars at 46px filled the box width below).
// Smaller ratio => bigger font => fewer chars fit per line.
const WRAP_TUNING_FONT_SIZE = 46;
const WRAP_TUNING_MAX_CHARS = 24;
function wrapCharsFor(fontSize: number): number {
  return Math.floor(
    (WRAP_TUNING_MAX_CHARS * WRAP_TUNING_FONT_SIZE) / fontSize,
  );
}
const TITLE_MAX_CHARS_PER_LINE = wrapCharsFor(TITLE_FONT_SIZE);
const PRICE_MAX_CHARS_PER_LINE = wrapCharsFor(PRICE_FONT_SIZE);
const CONTACT_MAX_CHARS_PER_LINE = wrapCharsFor(CONTACT_FONT_SIZE);

// Soft vertical scrim behind the block: transparent -> ~45% black ->
// transparent, so white text stays legible over detailed photography (a
// roofline, foliage, a tiled floor) where the outline alone is marginal.
// Padded past the block edges so the fade-in/fade-out happens off the text,
// not through it.
const SCRIM_VERTICAL_PADDING = 48;
const SCRIM_PEAK_OPACITY = 0.45;

const WATERMARK_FONT_SIZE = 26;
const WATERMARK_TOP_Y = 60;
const OUTLINE_WIDTH = 6;
const MAX_TEXT_WIDTH = OVERLAY_WIDTH - 72;

const FONT_FAMILY = "DejaVu Sans";

/** Vendored DejaVu Sans (Bitstream Vera license, see assets/fonts/LICENSE). */
function defaultFontPath(): string {
  return path.join(process.cwd(), "assets", "fonts", "DejaVuSans.ttf");
}

let fontRegistered = false;
function ensureFontRegistered(): void {
  if (fontRegistered) return;
  if (!GlobalFonts.registerFromPath(defaultFontPath(), FONT_FAMILY)) {
    throw new Error(`Failed to register font: ${defaultFontPath()}`);
  }
  fontRegistered = true;
}

export interface OverlayInput {
  title: string;
  /** null means the agent hid the price — HIDDEN_PRICE_CTA takes its place. */
  priceText: string | null;
  whatsappNumber?: string | null;
  watermark?: string | null;
}

/**
 * Per-line role, so the renderer can give each line its own type size:
 * price is the hero, title sets context, contact is the smallest. "cta"
 * is the hide-price replacement for "price" — it renders at the title's
 * (smaller) size since HIDDEN_PRICE_CTA is a sentence, not a number, and
 * would read as an absurd giant fake price at the price role's size.
 */
export type OverlayLineRole = "title" | "price" | "contact" | "cta";

export interface OverlayLine {
  text: string;
  role: OverlayLineRole;
}

interface RoleStyle {
  fontSize: number;
  lineHeight: number;
  maxChars: number;
}

/**
 * Per-role wrap budget (character count, not pixels — see wrapCharsFor
 * above). Exported so tests can assert against the real per-role limits
 * instead of duplicating the numbers as a second, driftable copy.
 */
export const OVERLAY_WRAP_CHARS: Record<OverlayLineRole, number> = {
  title: TITLE_MAX_CHARS_PER_LINE,
  cta: TITLE_MAX_CHARS_PER_LINE,
  price: PRICE_MAX_CHARS_PER_LINE,
  contact: CONTACT_MAX_CHARS_PER_LINE,
};

const ROLE_STYLE: Record<OverlayLineRole, RoleStyle> = {
  title: {
    fontSize: TITLE_FONT_SIZE,
    lineHeight: TITLE_LINE_HEIGHT,
    maxChars: TITLE_MAX_CHARS_PER_LINE,
  },
  cta: {
    fontSize: TITLE_FONT_SIZE,
    lineHeight: TITLE_LINE_HEIGHT,
    maxChars: TITLE_MAX_CHARS_PER_LINE,
  },
  price: {
    fontSize: PRICE_FONT_SIZE,
    lineHeight: PRICE_LINE_HEIGHT,
    maxChars: PRICE_MAX_CHARS_PER_LINE,
  },
  contact: {
    fontSize: CONTACT_FONT_SIZE,
    lineHeight: CONTACT_LINE_HEIGHT,
    maxChars: CONTACT_MAX_CHARS_PER_LINE,
  },
};

/**
 * The lower-third text block, in render order: wrapped title, then price
 * (or the hide-price CTA), then the WhatsApp line. The watermark is NOT
 * part of this list — it is drawn separately at the top of the frame.
 */
export function buildOverlayLines(input: OverlayInput): OverlayLine[] {
  const whatsapp = input.whatsappNumber?.trim();
  const priceRole: OverlayLineRole = input.priceText?.trim() ? "price" : "cta";
  const priceText = input.priceText?.trim() || HIDDEN_PRICE_CTA;

  // EVERY line wraps, not only the title, each at its own role's char
  // limit. Without this, an overlong line hits renderOverlayPng's maxWidth
  // clamp, which horizontally SQUASHES it rather than shrinking it: the
  // 41-character HIDDEN_PRICE_CTA measured ~987px against a 648px box and
  // rendered at ~66% scale until wrapping was applied to it too.
  const titleLines = wrapTitle(input.title.trim(), ROLE_STYLE.title.maxChars).map(
    (text): OverlayLine => ({ text, role: "title" }),
  );
  const priceLines = wrapTitle(priceText, ROLE_STYLE[priceRole].maxChars).map(
    (text): OverlayLine => ({ text, role: priceRole }),
  );
  const contactLines = whatsapp
    ? wrapTitle(`WA ${whatsapp}`, ROLE_STYLE.contact.maxChars).map(
        (text): OverlayLine => ({ text, role: "contact" }),
      )
    : [];

  return [...titleLines, ...priceLines, ...contactLines];
}

/** White text with a black outline so it stays legible over any photo. */
function drawOutlined(
  ctx: SKRSContext2D,
  text: string,
  y: number,
  fontSize: number,
): void {
  ctx.font = `${fontSize}px "${FONT_FAMILY}"`;
  ctx.lineWidth = OUTLINE_WIDTH;
  ctx.strokeStyle = "#000000";
  ctx.strokeText(text, OVERLAY_WIDTH / 2, y, MAX_TEXT_WIDTH);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(text, OVERLAY_WIDTH / 2, y, MAX_TEXT_WIDTH);
}

/**
 * Soft vertical scrim behind the text block: transparent -> ~45% black ->
 * transparent, padded past [top, bottom] so the fade happens off the text.
 * Full frame width — a vertical gradient has no horizontal edge to be hard.
 */
function drawScrim(ctx: SKRSContext2D, top: number, bottom: number): void {
  const scrimTop = Math.max(0, top - SCRIM_VERTICAL_PADDING);
  const scrimBottom = Math.min(OVERLAY_HEIGHT, bottom + SCRIM_VERTICAL_PADDING);
  const gradient = ctx.createLinearGradient(0, scrimTop, 0, scrimBottom);
  gradient.addColorStop(0, "rgba(0, 0, 0, 0)");
  gradient.addColorStop(0.2, `rgba(0, 0, 0, ${SCRIM_PEAK_OPACITY})`);
  gradient.addColorStop(0.8, `rgba(0, 0, 0, ${SCRIM_PEAK_OPACITY})`);
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, scrimTop, OVERLAY_WIDTH, scrimBottom - scrimTop);
}

/**
 * Transparent 720×1280 PNG carrying the lower-third text block plus the
 * optional top watermark. Deterministic for a given input.
 */
export function renderOverlayPng(input: OverlayInput): Buffer {
  ensureFontRegistered();
  const canvas = createCanvas(OVERLAY_WIDTH, OVERLAY_HEIGHT);
  const ctx: SKRSContext2D = canvas.getContext("2d");

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = buildOverlayLines(input);
  const blockHeight = lines.reduce(
    (sum, line) => sum + ROLE_STYLE[line.role].lineHeight,
    0,
  );
  const blockBottom = BLOCK_BOTTOM_Y;
  const blockTop = blockBottom - blockHeight;

  drawScrim(ctx, blockTop, blockBottom);

  let cursor = blockTop;
  for (const line of lines) {
    const style = ROLE_STYLE[line.role];
    cursor += style.lineHeight / 2;
    drawOutlined(ctx, line.text, cursor, style.fontSize);
    cursor += style.lineHeight / 2;
  }

  const watermark = input.watermark?.trim();
  if (watermark) {
    drawOutlined(ctx, watermark, WATERMARK_TOP_Y, WATERMARK_FONT_SIZE);
  }

  return canvas.toBuffer("image/png");
}
