/**
 * Generates the committed brand raster assets from the same house glyph as
 * src/app/icon.svg:
 *   - src/app/favicon.ico        (16px + 32px PNG-in-ICO)
 *   - src/app/opengraph-image.png (1200×630 default OG card)
 *
 * Run manually after changing the branding: npx tsx scripts/generate-brand-assets.ts
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { createCanvas, GlobalFonts, type SKRSContext2D } from "@napi-rs/canvas";

const ROOT = process.cwd();
const BG = "#1a1a1a";
const FG = "#ffffff";
const MUTED = "#a3a3a3";

/** House glyph in a 32-unit box (mirrors src/app/icon.svg), scaled by k. */
function drawHouse(ctx: SKRSContext2D, x: number, y: number, k: number) {
  ctx.fillStyle = FG;
  ctx.beginPath();
  ctx.moveTo(x + 16 * k, y + 6 * k);
  ctx.lineTo(x + 4.6 * k, y + 16 * k);
  ctx.lineTo(x + 7.6 * k, y + 16 * k);
  ctx.lineTo(x + 7.6 * k, y + 25.5 * k);
  ctx.lineTo(x + 24.4 * k, y + 25.5 * k);
  ctx.lineTo(x + 24.4 * k, y + 16 * k);
  ctx.lineTo(x + 27.4 * k, y + 16 * k);
  ctx.closePath();
  ctx.fill();
  // Door, punched in the background color.
  ctx.fillStyle = BG;
  ctx.fillRect(x + 13.5 * k, y + 18.6 * k, 5 * k, 6.9 * k);
}

function roundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function iconPng(size: number): Buffer {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = BG;
  roundedRect(ctx, 0, 0, size, size, size * (7 / 32));
  ctx.fill();
  drawHouse(ctx, 0, 0, size / 32);
  return canvas.toBuffer("image/png");
}

/** Packs PNG buffers into an ICO container (PNG entries, Vista+). */
function packIco(pngs: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);

  const entries: Buffer[] = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // palette colors
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

function ogImage(): Buffer {
  const width = 1200;
  const height = 630;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);

  // Same vendored font the video title cards use — no system-font drift.
  GlobalFonts.registerFromPath(
    path.join(ROOT, "assets/fonts/DejaVuSans.ttf"),
    "DejaVu Sans",
  );

  const glyphSize = 150;
  drawHouse(ctx, (width - glyphSize) / 2, 120, glyphSize / 32);
  // The glyph's own door punch reuses BG, which matches the card here.

  ctx.textAlign = "center";
  ctx.fillStyle = FG;
  ctx.font = "72px DejaVu Sans";
  ctx.fillText("RumahPost", width / 2, 400);
  ctx.fillStyle = MUTED;
  ctx.font = "30px DejaVu Sans";
  ctx.fillText(
    "Jual beli & sewa properti langsung dari agen di Indonesia",
    width / 2,
    465,
  );

  return canvas.toBuffer("image/png");
}

async function main() {
  const ico = packIco([
    { size: 16, data: iconPng(16) },
    { size: 32, data: iconPng(32) },
  ]);
  await writeFile(path.join(ROOT, "src/app/favicon.ico"), ico);
  await writeFile(path.join(ROOT, "src/app/opengraph-image.png"), ogImage());
  console.log("Wrote src/app/favicon.ico and src/app/opengraph-image.png");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
