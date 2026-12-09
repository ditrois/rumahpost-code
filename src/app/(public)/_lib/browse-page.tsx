import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SearchX, X } from "lucide-react";

import {
  SelectField,
  SharedFilterFields,
} from "@/app/(public)/_lib/filter-controls";
import { FilterForm } from "@/app/(public)/_lib/filter-form";
import { listingCardSelect } from "@/components/listing/listing-card";
import { ListingGrid } from "@/components/listing/listing-grid";
import { Pagination } from "@/components/listing/pagination";
import { Button, buttonVariants } from "@/components/ui/button";
import { db } from "@/lib/db";
import { formatRupiahShort } from "@/lib/format";
import {
  cityDisplayName,
  PROPERTY_TYPE_BY_SLUG,
  PROPERTY_TYPE_LABELS,
  PURPOSE_LABELS,
  PURPOSE_PATHS,
  type ListingPurpose,
} from "@/lib/listing-display";
import {
  browseFiltersSchema,
  buildListingQuery,
  LISTINGS_PAGE_SIZE,
} from "@/lib/listing-query";
import { siteUrl } from "@/lib/site";

type SearchParams = Record<string, string | string[] | undefined>;

export interface BrowseRouteProps {
  params: Promise<{ tipe: string; kota?: string }>;
  searchParams: Promise<SearchParams>;
}

/** Stable query-string form of searchParams — primitive cache key. */
function toQueryString(searchParams: SearchParams): string {
  const query = new URLSearchParams();
  for (const key of Object.keys(searchParams).sort()) {
    const value = searchParams[key];
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      query.append(key, item);
    }
  }
  return query.toString();
}

/**
 * Fetches everything a browse page needs; null means unknown tipe/kota
 * (→ notFound). React-cached so generateMetadata and the page share one
 * round of queries per request.
 */
const getBrowseData = cache(
  async (
    purpose: ListingPurpose,
    tipeSlug: string,
    kotaSlug: string | undefined,
    queryString: string,
  ) => {
    const propertyType = PROPERTY_TYPE_BY_SLUG[tipeSlug];
    if (!propertyType) return null;

    const city = kotaSlug
      ? await db.city.findUnique({
          where: { slug: kotaSlug },
          select: { id: true, name: true, slug: true },
        })
      : null;
    if (kotaSlug && !city) return null;

    const filters = browseFiltersSchema.parse(
      Object.fromEntries(new URLSearchParams(queryString)),
    );
    const { where, orderBy, skip, take } = buildListingQuery({
      purpose,
      propertyType,
      cityId: city?.id,
      filters,
    });
    const [listings, total, districts] = await Promise.all([
      db.listing.findMany({ where, orderBy, skip, take, select: listingCardSelect }),
      db.listing.count({ where }),
      city
        ? db.district.findMany({
            where: { cityId: city.id },
            orderBy: { name: "asc" },
            select: { slug: true, name: true },
          })
        : Promise.resolve([]),
    ]);

    return { propertyType, city, filters, listings, total, districts };
  },
);

function browseH1(
  purpose: ListingPurpose,
  propertyType: keyof typeof PROPERTY_TYPE_LABELS,
  cityName: string | null,
): string {
  const base = `${PROPERTY_TYPE_LABELS[propertyType]} ${PURPOSE_LABELS[purpose]}`;
  return cityName ? `${base} di ${cityDisplayName(cityName)}` : base;
}

export async function browseMetadata(
  purpose: ListingPurpose,
  { params, searchParams }: BrowseRouteProps,
): Promise<Metadata> {
  const { tipe, kota } = await params;
  const data = await getBrowseData(purpose, tipe, kota, toQueryString(await searchParams));
  if (!data) return {};

  const h1 = browseH1(purpose, data.propertyType, data.city?.name ?? null);
  const canonicalPath = `/${PURPOSE_PATHS[purpose]}/${tipe}${data.city ? `/${data.city.slug}` : ""}`;
  const halaman = data.filters.halaman;
  return {
    title: h1,
    description: `${data.total} ${h1.toLowerCase()} — lihat harga terbaru dan hubungi agen langsung via WhatsApp di RumahPost.`,
    alternates: {
      canonical: siteUrl(canonicalPath) + (halaman > 1 ? `?halaman=${halaman}` : ""),
    },
  };
}

export async function BrowsePage({
  purpose,
  params,
  searchParams,
}: BrowseRouteProps & { purpose: ListingPurpose }) {
  const { tipe, kota } = await params;
  const rawSearchParams = await searchParams;
  const data = await getBrowseData(purpose, tipe, kota, toQueryString(rawSearchParams));
  if (!data) notFound();

  const { city, filters, listings, total, districts } = data;
  const pathname = `/${PURPOSE_PATHS[purpose]}/${tipe}${city ? `/${city.slug}` : ""}`;
  const totalPages = Math.max(1, Math.ceil(total / LISTINGS_PAGE_SIZE));

  const chips = activeFilterChips(pathname, rawSearchParams, filters, districts);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          {browseH1(purpose, data.propertyType, city?.name ?? null)}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {total} properti ditemukan
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <FilterForm
            action={pathname}
            activeCount={chips.length}
            className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-bold tracking-tight">Filter</span>
              {chips.length > 0 && (
                <Link
                  href={pathname}
                  className="text-xs font-bold text-brand hover:underline"
                >
                  Reset
                </Link>
              )}
            </div>
            {city && districts.length > 0 && (
              <SelectField
                id="kecamatan"
                label="Kecamatan"
                defaultValue={filters.kecamatan ?? ""}
                placeholder="Semua Kecamatan"
                options={districts.map((district) => ({
                  value: district.slug,
                  label: district.name,
                }))}
              />
            )}
            <SharedFilterFields filters={filters} />
            <Button type="submit" className="mt-1 w-full">
              Terapkan
            </Button>
          </FilterForm>
        </aside>

        <div className="min-w-0">
          {chips.length > 0 && (
            <div className="mb-5 flex flex-wrap gap-2">
              {chips.map((chip) => (
                <Link
                  key={chip.label}
                  href={chip.href}
                  className="inline-flex items-center gap-1.5 rounded-full bg-brand-tint py-1.5 pr-2 pl-3 text-xs font-semibold text-brand-press transition-colors hover:bg-brand-tint/70"
                >
                  {chip.label}
                  <X className="size-3.5" aria-hidden />
                </Link>
              ))}
            </div>
          )}

          {listings.length > 0 ? (
            <ListingGrid listings={listings} />
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border p-12 text-center">
              <span className="inline-flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <SearchX className="size-7" />
              </span>
              <p className="text-muted-foreground">
                Tidak ada properti yang cocok dengan pencarian Anda.
              </p>
              <Link
                href={pathname}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Reset filter
              </Link>
            </div>
          )}

          <Pagination
            basePath={pathname}
            searchParams={rawSearchParams}
            page={filters.halaman}
            totalPages={totalPages}
          />
        </div>
      </div>
    </div>
  );
}

interface FilterChip {
  label: string;
  href: string;
}

/** Builds a URL for `pathname` with `dropKey` (and pagination) removed. */
function hrefWithout(
  pathname: string,
  searchParams: SearchParams,
  dropKey: string,
): string {
  const query = new URLSearchParams();
  for (const key of Object.keys(searchParams)) {
    if (key === dropKey || key === "halaman") continue;
    const value = searchParams[key];
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      query.append(key, item);
    }
  }
  const queryString = query.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
}

const SORT_CHIP_LABELS: Record<string, string> = {
  "harga-terendah": "Harga Terendah",
  "harga-tertinggi": "Harga Tertinggi",
};

/** Removable chips for the filters the visitor set (UI-exposed ones only). */
function activeFilterChips(
  pathname: string,
  searchParams: SearchParams,
  filters: ReturnType<typeof browseFiltersSchema.parse>,
  districts: { slug: string; name: string }[],
): FilterChip[] {
  const chips: FilterChip[] = [];
  const hargaMin = filters["harga-min"];
  const hargaMax = filters["harga-max"];

  if (filters.kecamatan) {
    const name =
      districts.find((district) => district.slug === filters.kecamatan)?.name ??
      filters.kecamatan;
    chips.push({ label: name, href: hrefWithout(pathname, searchParams, "kecamatan") });
  }
  if (hargaMin !== undefined) {
    chips.push({
      label: `Min ${formatRupiahShort(hargaMin)}`,
      href: hrefWithout(pathname, searchParams, "harga-min"),
    });
  }
  if (hargaMax !== undefined) {
    chips.push({
      label: `Maks ${formatRupiahShort(hargaMax)}`,
      href: hrefWithout(pathname, searchParams, "harga-max"),
    });
  }
  if (filters.kamar !== undefined) {
    chips.push({
      label: `${filters.kamar}+ KT`,
      href: hrefWithout(pathname, searchParams, "kamar"),
    });
  }
  if (filters.urutkan !== "terbaru") {
    chips.push({
      label: SORT_CHIP_LABELS[filters.urutkan] ?? filters.urutkan,
      href: hrefWithout(pathname, searchParams, "urutkan"),
    });
  }
  return chips;
}
