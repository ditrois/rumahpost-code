import type { ImageOverlayTemplate } from "@prisma/client";

// Client-safe overlay metadata: names, blurbs and the template list.
//
// Split out from listing-overlay.ts so the settings form can label the
// choices without dragging @napi-rs/canvas into the browser bundle — that
// module require()s `fs` at import time, which fails to compile client-side
// and takes the whole page down with it. Same reason platforms.ts keeps its
// Prisma import type-only.

export const OVERLAY_TEMPLATES: readonly ImageOverlayTemplate[] = [
  "NONE",
  "MINIMAL",
  "BARIS_BAWAH",
  "DETAIL_PROPERTI",
];

export const TEMPLATE_LABELS: Record<ImageOverlayTemplate, string> = {
  NONE: "Tanpa Overlay",
  MINIMAL: "Minimal",
  BARIS_BAWAH: "Baris Bawah",
  DETAIL_PROPERTI: "Detail Properti",
};

export const TEMPLATE_DESCRIPTIONS: Record<ImageOverlayTemplate, string> = {
  NONE: "Foto asli tanpa tambahan teks.",
  MINIMAL: "Hanya harga dan watermark, menutup paling sedikit bagian foto.",
  BARIS_BAWAH: "Baris judul dan harga di bagian bawah foto.",
  DETAIL_PROPERTI: "Judul, spesifikasi, lokasi, harga, dan nomor WhatsApp.",
};

/** Shown in place of the price when the agent enables hide-price. */
export const HIDDEN_PRICE_TEXT = 'Komen "info" untuk harga';
