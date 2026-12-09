import type { Metadata } from "next";
import type { ListingStatus } from "@prisma/client";
import Link from "next/link";
import { ClipboardCheck, ExternalLink } from "lucide-react";

import { AdminUnpublishButton } from "@/app/(admin)/admin/iklan/admin-unpublish-button";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { formatRupiahShort, listingPriceSuffix } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Moderasi Iklan",
};

type BadgeVariant = React.ComponentProps<typeof Badge>["variant"];

const STATUS_META: Record<
  ListingStatus,
  { label: string; variant: BadgeVariant }
> = {
  DRAFT: { label: "Draf", variant: "muted" },
  PUBLISHED: { label: "Terbit", variant: "success" },
  SOLD: { label: "Terjual", variant: "info" },
  ARCHIVED: { label: "Diarsipkan", variant: "outline" },
};

const FILTERS: { value: ListingStatus | "SEMUA"; label: string }[] = [
  { value: "SEMUA", label: "Semua" },
  { value: "PUBLISHED", label: "Terbit" },
  { value: "DRAFT", label: "Draf" },
  { value: "SOLD", label: "Terjual" },
  { value: "ARCHIVED", label: "Diarsipkan" },
];

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeZone: "Asia/Jakarta",
});

function parseFilter(value: string | undefined): ListingStatus | "SEMUA" {
  const match = FILTERS.find((filter) => filter.value === value);
  return match?.value ?? "SEMUA";
}

export default async function AdminIklanPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const filter = parseFilter((await searchParams).status);

  // MVP cap: latest 100; revisit with pagination/search when volume grows.
  const listings = await db.listing.findMany({
    where: filter === "SEMUA" ? undefined : { status: filter },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      slug: true,
      status: true,
      priceIdr: true,
      priceUnit: true,
      purpose: true,
      rentPeriod: true,
      updatedAt: true,
      agent: { select: { name: true } },
      city: { select: { name: true } },
    },
  });

  return (
    <div className="flex flex-col gap-5">
      {/* Status filters */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-1.5 shadow-sm sm:w-fit">
        {FILTERS.map((item) => {
          const active = item.value === filter;
          return (
            <Link
              key={item.value}
              href={
                item.value === "SEMUA"
                  ? "/admin/iklan"
                  : `/admin/iklan?status=${item.value}`
              }
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors",
                active
                  ? "bg-admin text-white shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </div>

      {listings.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-admin-tint text-admin">
            <ClipboardCheck className="size-6" aria-hidden />
          </span>
          <p className="text-muted-foreground">
            Tidak ada iklan dengan status ini.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-sm md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/60 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  <th className="px-4 py-3 font-semibold">Judul</th>
                  <th className="px-4 py-3 font-semibold">Agen</th>
                  <th className="px-4 py-3 font-semibold">Harga</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Diperbarui</th>
                  <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {listings.map((listing) => {
                  const status = STATUS_META[listing.status];
                  return (
                    <tr
                      key={listing.id}
                      className="border-t border-border align-middle transition-colors hover:bg-muted/40"
                    >
                      <td className="px-4 py-3">
                        <p className="max-w-64 truncate font-semibold text-foreground">
                          {listing.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {listing.city.name}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {listing.agent.name}
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums text-foreground">
                        {formatRupiahShort(Number(listing.priceIdr))}
                        {listingPriceSuffix(
                          listing.priceUnit,
                          listing.purpose,
                          listing.rentPeriod,
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {dateFormatter.format(listing.updatedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-3">
                          {listing.status === "PUBLISHED" && (
                            <>
                              <Link
                                href={`/properti/${listing.slug}`}
                                target="_blank"
                                className="inline-flex items-center gap-1 text-sm font-medium text-admin hover:underline"
                              >
                                Lihat
                                <ExternalLink className="size-3.5" aria-hidden />
                              </Link>
                              <AdminUnpublishButton
                                listingId={listing.id}
                                title={listing.title}
                              />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="flex flex-col gap-3 md:hidden">
            {listings.map((listing) => {
              const status = STATUS_META[listing.status];
              return (
                <div
                  key={listing.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 truncate font-semibold text-foreground">
                      {listing.title}
                    </p>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {listing.agent.name} · {listing.city.name}
                  </p>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatRupiahShort(Number(listing.priceIdr))}
                      {listingPriceSuffix(
                        listing.priceUnit,
                        listing.purpose,
                        listing.rentPeriod,
                      )}
                    </span>
                    {listing.status === "PUBLISHED" && (
                      <div className="flex items-center gap-3">
                        <Link
                          href={`/properti/${listing.slug}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 text-sm font-medium text-admin hover:underline"
                        >
                          Lihat
                          <ExternalLink className="size-3.5" aria-hidden />
                        </Link>
                        <AdminUnpublishButton
                          listingId={listing.id}
                          title={listing.title}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
