import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";

import {
  SelectField,
  SharedFilterFields,
} from "@/app/(public)/_lib/filter-controls";
import { FilterForm } from "@/app/(public)/_lib/filter-form";
import { listingCardSelect } from "@/components/listing/listing-card";
import { ListingGrid } from "@/components/listing/listing-grid";
import { Pagination } from "@/components/listing/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/db";
import {
  PROPERTY_TYPE_BY_SLUG,
  PROPERTY_TYPE_LABELS,
  PROPERTY_TYPE_SLUGS,
} from "@/lib/listing-display";
import {
  browseFiltersSchema,
  buildListingQuery,
  LISTINGS_PAGE_SIZE,
} from "@/lib/listing-query";

// Internal search tool: crawlable links may pass through, but the page
// itself must not compete with the canonical browse pages in the index.
export const metadata: Metadata = {
  title: "Cari Properti",
  robots: { index: false, follow: true },
};

const TIPE_OPTIONS = PROPERTY_TYPE_SLUGS.map((slug) => ({
  value: slug,
  label: PROPERTY_TYPE_LABELS[PROPERTY_TYPE_BY_SLUG[slug]],
}));

const TUJUAN_OPTIONS = [
  { value: "jual", label: "Dijual" },
  { value: "sewa", label: "Disewa" },
];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CariPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawSearchParams = await searchParams;
  const q = first(rawSearchParams.q)?.trim() || undefined;
  const tujuan = first(rawSearchParams.tujuan);
  const purpose =
    tujuan === "jual" ? "JUAL" : tujuan === "sewa" ? "SEWA" : undefined;
  const tipeSlug = first(rawSearchParams.tipe) ?? "";
  const propertyType = PROPERTY_TYPE_BY_SLUG[tipeSlug];
  const kotaSlug = first(rawSearchParams.kota)?.trim();
  const filters = browseFiltersSchema.parse(rawSearchParams);

  const [city, cities] = await Promise.all([
    kotaSlug
      ? db.city.findUnique({ where: { slug: kotaSlug }, select: { id: true } })
      : Promise.resolve(null),
    db.city.findMany({
      where: { listings: { some: { status: "PUBLISHED" } } },
      orderBy: { name: "asc" },
      select: { slug: true, name: true },
    }),
  ]);

  const { where, orderBy, skip, take } = buildListingQuery({
    purpose,
    propertyType,
    cityId: city?.id,
    q,
    filters,
  });
  const [listings, total] = await Promise.all([
    db.listing.findMany({ where, orderBy, skip, take, select: listingCardSelect }),
    db.listing.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / LISTINGS_PAGE_SIZE));

  const activeCount = [
    q,
    purpose,
    propertyType,
    city && kotaSlug ? kotaSlug : undefined,
    filters["harga-min"],
    filters["harga-max"],
    filters.kamar,
    filters.urutkan !== "terbaru" ? filters.urutkan : undefined,
  ].filter((value) => value !== undefined).length;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Cari Properti
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {total} properti ditemukan
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <FilterForm
            action="/cari"
            activeCount={activeCount}
            className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-bold tracking-tight">Filter</span>
              {activeCount > 0 && (
                <Link
                  href="/cari"
                  className="text-xs font-bold text-brand hover:underline"
                >
                  Reset
                </Link>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="q">Kata Kunci</Label>
              <Input
                id="q"
                name="q"
                type="search"
                placeholder="Contoh: rumah kemang"
                defaultValue={q ?? ""}
              />
            </div>
            <SelectField
              id="tujuan"
              label="Tujuan"
              defaultValue={purpose ? (tujuan as string) : ""}
              placeholder="Jual & Sewa"
              options={TUJUAN_OPTIONS}
            />
            <SelectField
              id="tipe"
              label="Tipe Properti"
              defaultValue={propertyType ? tipeSlug : ""}
              placeholder="Semua Tipe"
              options={TIPE_OPTIONS}
            />
            <SelectField
              id="kota"
              label="Kota/Kabupaten"
              defaultValue={city && kotaSlug ? kotaSlug : ""}
              placeholder="Semua Kota"
              options={cities.map((item) => ({
                value: item.slug,
                label: item.name,
              }))}
            />
            <SharedFilterFields filters={filters} />
            <Button type="submit" className="mt-1 w-full">
              Terapkan
            </Button>
          </FilterForm>
        </aside>

        <div className="min-w-0">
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
            </div>
          )}

          <Pagination
            basePath="/cari"
            searchParams={rawSearchParams}
            page={filters.halaman}
            totalPages={totalPages}
          />
        </div>
      </div>
    </div>
  );
}
