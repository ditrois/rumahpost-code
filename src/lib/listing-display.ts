// Pure display/routing maps for public listing pages. No Prisma imports so
// client components can use them too.

import type { PROPERTY_TYPES, LISTING_PURPOSES } from "@/lib/validators/listing";

export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type ListingPurpose = (typeof LISTING_PURPOSES)[number];

/** URL segment ([tipe]) → PropertyType. Unknown segments mean notFound(). */
export const PROPERTY_TYPE_BY_SLUG: Record<string, PropertyType> = {
  rumah: "RUMAH",
  apartemen: "APARTEMEN",
  tanah: "TANAH",
  ruko: "RUKO",
};

export const PROPERTY_TYPE_SLUGS = Object.keys(PROPERTY_TYPE_BY_SLUG);

export const SLUG_BY_PROPERTY_TYPE: Record<PropertyType, string> = {
  RUMAH: "rumah",
  APARTEMEN: "apartemen",
  TANAH: "tanah",
  RUKO: "ruko",
};

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  RUMAH: "Rumah",
  APARTEMEN: "Apartemen",
  TANAH: "Tanah",
  RUKO: "Ruko",
};

/** "Dijual"/"Disewa" — used in H1s, metadata and detail pages. */
export const PURPOSE_LABELS: Record<ListingPurpose, string> = {
  JUAL: "Dijual",
  SEWA: "Disewa",
};

/** URL path prefix per purpose: /jual/… and /sewa/…. */
export const PURPOSE_PATHS: Record<ListingPurpose, string> = {
  JUAL: "jual",
  SEWA: "sewa",
};

export const CERTIFICATE_LABELS: Record<string, string> = {
  SHM: "SHM (Sertifikat Hak Milik)",
  HGB: "HGB (Hak Guna Bangunan)",
  HP: "HP (Hak Pakai)",
  GIRIK: "Girik",
  LAINNYA: "Lainnya",
};

export const FACING_DIRECTION_LABELS: Record<string, string> = {
  UTARA: "Utara",
  TIMUR_LAUT: "Timur Laut",
  TIMUR: "Timur",
  TENGGARA: "Tenggara",
  SELATAN: "Selatan",
  BARAT_DAYA: "Barat Daya",
  BARAT: "Barat",
  BARAT_LAUT: "Barat Laut",
};

export const ROAD_ACCESS_LABELS: Record<string, string> = {
  MOBIL: "Mobil",
  MOTOR: "Motor",
  JALAN_SETAPAK: "Jalan setapak",
};

export const WATER_SOURCE_LABELS: Record<string, string> = {
  PDAM: "PDAM",
  SUMUR: "Air sumur",
};

export const LAND_ZONE_LABELS: Record<string, string> = {
  KUNING: "Kuning",
  HIJAU: "Hijau",
  PINK: "Pink",
  MERAH: "Merah",
  UNGU: "Ungu",
  BIRU: "Biru",
};

/**
 * City name for copy like "Rumah Dijual di Jakarta Selatan": drops the
 * "Kota " prefix, keeps "Kabupaten" (distinguishes e.g. Kota vs Kabupaten
 * Bogor, since dropping both would collide).
 */
export function cityDisplayName(name: string): string {
  return name.replace(/^Kota /, "");
}
