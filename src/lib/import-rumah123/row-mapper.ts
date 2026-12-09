import { parseNumeric } from "@/lib/import-rumah123/numeric";
import type { RawRow, Rumah123Sheet } from "@/lib/import-rumah123/types";

// Pure mapping from one xlsx row (keyed by column NAME, already lower-cased
// by workbook.ts — never by position, since "rumah" and "tanah" have
// different columns) to the fields a Listing needs. Nothing here touches the
// database or the filesystem, so it is unit-testable on its own.

export type ListingPurpose = "JUAL" | "SEWA";
export type RentPeriod = "PER_BULAN" | "PER_TAHUN";
export type PropertyType = "RUMAH" | "TANAH";

export interface MappedRow {
  no: string;
  propertyType: PropertyType;
  title: string;
  description: string;
  purpose: ListingPurpose;
  rentPeriod: RentPeriod | null;
  priceIdr: bigint;
  landAreaM2: number | null;
  buildingAreaM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floors: number | null;
  /** Basename from "gambar cover utama", matched against ZIP filenames. */
  coverBasename: string | null;
}

export type MapRowResult = { row: MappedRow } | { error: string };

function cell(raw: RawRow, column: string): string {
  return raw[column]?.trim() ?? "";
}

function mapPurpose(value: string): ListingPurpose | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === "dijual") return "JUAL";
  if (normalized === "disewa") return "SEWA";
  return null;
}

/**
 * The exporter's exact "periode sewa" vocabulary is not documented, so this
 * tolerates whatever phrasing includes "tahun" (Tahunan, Per Tahun, /tahun,
 * ...) as PER_TAHUN and treats everything else — including blank/unrecognized
 * values — as PER_BULAN. This mirrors the existing display fallback
 * (`rentPeriodSuffix` in src/lib/format.ts already defaults to "/bulan" when
 * the period is missing), so an ambiguous cell degrades to the same default
 * the rest of the app already uses rather than failing the row.
 */
function mapRentPeriod(value: string): RentPeriod {
  return value.trim().toLowerCase().includes("tahun") ? "PER_TAHUN" : "PER_BULAN";
}

/** Parses "harga" into a positive BigInt IDR amount (rupiah are whole). */
function parsePriceIdr(value: string): bigint | null {
  const parsed = parseNumeric(value);
  if (parsed === null) return null;
  const rounded = Math.round(parsed);
  if (rounded <= 0 || !Number.isSafeInteger(rounded)) return null;
  return BigInt(rounded);
}

/** Optional non-negative integer field ("150", "150 m2", "100.00" -> 100). */
function parseOptionalInt(value: string): number | null {
  const parsed = parseNumeric(value);
  if (parsed === null) return null;
  const rounded = Math.round(parsed);
  return Number.isSafeInteger(rounded) && rounded >= 0 ? rounded : null;
}

export function mapRow(sheet: Rumah123Sheet, raw: RawRow): MapRowResult {
  const no = cell(raw, "no");
  if (!no) return { error: "Kolom 'no' kosong — baris tidak dapat diidentifikasi." };

  const title = cell(raw, "judul iklan");
  if (!title) return { error: "Kolom 'judul iklan' kosong." };

  const description = raw["deskripsi iklan"] ?? "";
  if (!description.trim()) return { error: "Kolom 'deskripsi iklan' kosong." };

  const purpose = mapPurpose(cell(raw, "kategori"));
  if (!purpose) {
    return {
      error: `Kategori tidak dikenali: "${cell(raw, "kategori")}" (harus "dijual" atau "disewa").`,
    };
  }

  const priceIdr = parsePriceIdr(cell(raw, "harga"));
  if (priceIdr === null) {
    return { error: `Harga tidak valid: "${cell(raw, "harga")}".` };
  }

  const isRumah = sheet === "rumah";

  return {
    row: {
      no,
      propertyType: isRumah ? "RUMAH" : "TANAH",
      title,
      description,
      purpose,
      rentPeriod: purpose === "SEWA" ? mapRentPeriod(cell(raw, "periode sewa")) : null,
      priceIdr,
      landAreaM2: parseOptionalInt(cell(raw, "luas tanah")),
      buildingAreaM2: isRumah ? parseOptionalInt(cell(raw, "luas bangunan")) : null,
      bedrooms: isRumah ? parseOptionalInt(cell(raw, "kamar tidur")) : null,
      bathrooms: isRumah ? parseOptionalInt(cell(raw, "kamar mandi")) : null,
      floors: isRumah ? parseOptionalInt(cell(raw, "jumlah lantai")) : null,
      coverBasename: cell(raw, "gambar cover utama") || null,
    },
  };
}
