import type { Prisma } from "@prisma/client";
import { z } from "zod";

import {
  CERTIFICATES,
  LISTING_PURPOSES,
  PROPERTY_TYPES,
} from "@/lib/validators/listing";

export const LISTINGS_PAGE_SIZE = 24;

export const SORT_OPTIONS = [
  "terbaru",
  "harga-terendah",
  "harga-tertinggi",
] as const;
export type ListingSort = (typeof SORT_OPTIONS)[number];

/** Optional positive integer; anything else (empty, NaN, arrays) is unset. */
const positiveIntParam = z.coerce
  .number()
  .int()
  .positive()
  .optional()
  .catch(undefined);

/**
 * Public browse filters parsed straight from URL searchParams. Every field
 * falls back (via `catch`) instead of throwing — visitors can type anything
 * into the address bar.
 */
export const browseFiltersSchema = z.object({
  kecamatan: z.string().trim().min(1).optional().catch(undefined),
  desa: z.string().trim().min(1).optional().catch(undefined),
  "harga-min": positiveIntParam,
  "harga-max": positiveIntParam,
  kamar: positiveIntParam,
  km: positiveIntParam,
  "lt-min": positiveIntParam,
  "lb-min": positiveIntParam,
  sertifikat: z.enum(CERTIFICATES).optional().catch(undefined),
  urutkan: z.enum(SORT_OPTIONS).catch("terbaru"),
  halaman: z.coerce.number().int().min(1).catch(1),
});

export type BrowseFilters = z.infer<typeof browseFiltersSchema>;

const ORDER_BY: Record<ListingSort, Prisma.ListingOrderByWithRelationInput[]> =
  {
    terbaru: [{ publishedAt: "desc" }],
    "harga-terendah": [{ priceIdr: "asc" }, { publishedAt: "desc" }],
    "harga-tertinggi": [{ priceIdr: "desc" }, { publishedAt: "desc" }],
  };

export interface BuildListingQueryOptions {
  purpose?: (typeof LISTING_PURPOSES)[number];
  propertyType?: (typeof PROPERTY_TYPES)[number];
  cityId?: string;
  districtId?: string;
  /** Free-text keyword (title contains, case-insensitive) — used by /cari. */
  q?: string;
  filters: BrowseFilters;
}

export interface ListingQuery {
  where: Prisma.ListingWhereInput;
  orderBy: Prisma.ListingOrderByWithRelationInput[];
  skip: number;
  take: number;
}

/**
 * Builds the Prisma query for public listing pages: PUBLISHED only, all
 * filters ANDed, page size {@link LISTINGS_PAGE_SIZE}.
 */
export function buildListingQuery({
  purpose,
  propertyType,
  cityId,
  districtId,
  q,
  filters,
}: BuildListingQueryOptions): ListingQuery {
  const where: Prisma.ListingWhereInput = { status: "PUBLISHED" };

  if (purpose) where.purpose = purpose;
  if (propertyType) where.propertyType = propertyType;
  if (cityId) where.cityId = cityId;
  if (districtId) {
    where.districtId = districtId;
  } else if (filters.kecamatan) {
    where.district = { is: { slug: filters.kecamatan } };
  }
  if (filters.desa) {
    where.village = { is: { slug: filters.desa } };
  }

  const hargaMin = filters["harga-min"];
  const hargaMax = filters["harga-max"];
  if (hargaMin !== undefined || hargaMax !== undefined) {
    where.priceIdr = {
      ...(hargaMin !== undefined && { gte: hargaMin }),
      ...(hargaMax !== undefined && { lte: hargaMax }),
    };
  }

  if (filters.kamar !== undefined) where.bedrooms = { gte: filters.kamar };
  if (filters.km !== undefined) where.bathrooms = { gte: filters.km };
  if (filters["lt-min"] !== undefined) {
    where.landAreaM2 = { gte: filters["lt-min"] };
  }
  if (filters["lb-min"] !== undefined) {
    where.buildingAreaM2 = { gte: filters["lb-min"] };
  }
  if (filters.sertifikat) where.certificate = filters.sertifikat;
  if (q) where.title = { contains: q, mode: "insensitive" };

  return {
    where,
    orderBy: ORDER_BY[filters.urutkan],
    skip: (filters.halaman - 1) * LISTINGS_PAGE_SIZE,
    take: LISTINGS_PAGE_SIZE,
  };
}
