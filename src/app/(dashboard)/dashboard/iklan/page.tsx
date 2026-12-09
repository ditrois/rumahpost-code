import type { Metadata } from "next";
import { Building2, Plus, Upload } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ListingRowActions } from "@/app/(dashboard)/dashboard/iklan/listing-row-actions";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { auth } from "@/lib/auth";
import { listingImageUrl } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { formatRupiahShort, listingPriceSuffix } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Iklan Saya",
};

const PAGE_SIZE = 10;

/** Explains the consequence, not just the origin. */
const SYNCED_HINT =
  "Disinkronkan otomatis dari Devi Property. Perubahan di sini akan tertimpa saat sinkronisasi berikutnya.";

const STATUS_META = {
  DRAFT: { label: "Draf", variant: "muted" },
  PUBLISHED: { label: "Terbit", variant: "success" },
  SOLD: { label: "Terjual", variant: "muted" },
  ARCHIVED: { label: "Diarsipkan", variant: "muted" },
} as const;

const TABS = [
  { key: "semua", label: "Semua", where: undefined },
  { key: "draf", label: "Draf", where: "DRAFT" as const },
  { key: "terbit", label: "Terbit", where: "PUBLISHED" as const },
];

const dateFormatter = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });

function priceLabel(listing: {
  priceIdr: bigint;
  priceUnit: string;
  purpose: "JUAL" | "SEWA";
  rentPeriod: "PER_BULAN" | "PER_TAHUN" | null;
}): string {
  const price = formatRupiahShort(Number(listing.priceIdr));
  return `${price}${listingPriceSuffix(
    listing.priceUnit,
    listing.purpose,
    listing.rentPeriod,
  )}`;
}

export default async function IklanPage({
  searchParams,
}: {
  searchParams: Promise<{ halaman?: string; status?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  const { halaman, status } = await searchParams;
  const requested = Number.parseInt(halaman ?? "1", 10);
  const page = Number.isNaN(requested) || requested < 1 ? 1 : requested;
  const activeTab = TABS.find((tab) => tab.key === status) ?? TABS[0];
  const statusFilter = activeTab.where ? { status: activeTab.where } : {};

  const agentId = session.user.id;
  const [listings, total, filteredCount] = await Promise.all([
    db.listing.findMany({
      where: { agentId, ...statusFilter },
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        title: true,
        purpose: true,
        rentPeriod: true,
        priceIdr: true,
        priceUnit: true,
        status: true,
        updatedAt: true,
        sourceSystem: true,
        city: { select: { name: true } },
        photos: {
          orderBy: { sortOrder: "asc" },
          take: 1,
          select: { cloudinaryPublicId: true },
        },
      },
    }),
    db.listing.count({ where: { agentId } }),
    db.listing.count({ where: { agentId, ...statusFilter } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));

  const buildHref = (params: { halaman?: number; status?: string }) => {
    const query = new URLSearchParams();
    const nextStatus = params.status ?? activeTab.key;
    if (nextStatus && nextStatus !== "semua") query.set("status", nextStatus);
    if (params.halaman && params.halaman > 1)
      query.set("halaman", String(params.halaman));
    const qs = query.toString();
    return qs ? `/dashboard/iklan?${qs}` : "/dashboard/iklan";
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Iklan Saya
        </h1>
        {total > 0 && (
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/iklan/impor"
              className={buttonVariants({ variant: "outline" })}
            >
              <Upload className="size-4" />
              Impor dari Rumah123
            </Link>
            <Link href="/dashboard/iklan/baru" className={buttonVariants()}>
              <Plus className="size-4" />
              Pasang Iklan
            </Link>
          </div>
        )}
      </div>

      {total === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border bg-card/50 p-12 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-brand-tint text-brand">
            <Building2 className="size-6" />
          </span>
          <p className="text-muted-foreground">
            Anda belum memiliki iklan. Mulai pasarkan properti Anda sekarang.
          </p>
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/iklan/impor"
              className={buttonVariants({ variant: "outline" })}
            >
              <Upload className="size-4" />
              Impor dari Rumah123
            </Link>
            <Link href="/dashboard/iklan/baru" className={buttonVariants()}>
              <Plus className="size-4" />
              Pasang Iklan
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="flex w-fit items-center gap-1 rounded-lg bg-muted p-1">
            {TABS.map((tab) => (
              <Link
                key={tab.key}
                href={buildHref({ status: tab.key })}
                aria-current={tab.key === activeTab.key ? "page" : undefined}
                className={cn(
                  "rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors",
                  tab.key === activeTab.key
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </Link>
            ))}
          </div>

          {listings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">
              Tidak ada iklan pada kategori ini.
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {listings.map((listing) => {
                const status = STATUS_META[listing.status];
                const cover = listing.photos[0];
                return (
                  <li
                    key={listing.id}
                    className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md sm:flex-row"
                  >
                    {cover ? (
                      <Image
                        src={listingImageUrl(cover.cloudinaryPublicId, "card")}
                        alt=""
                        width={160}
                        height={120}
                        unoptimized
                        className="h-28 w-full shrink-0 rounded-lg bg-muted object-cover sm:h-24 sm:w-36"
                      />
                    ) : (
                      <div className="flex h-28 w-full shrink-0 items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground sm:h-24 sm:w-36">
                        Tanpa foto
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-semibold">
                          {listing.title}
                        </h2>
                        <Badge variant={status.variant}>{status.label}</Badge>
                        {listing.sourceSystem && (
                          // Marked so the agent knows why editing it here
                          // gets overwritten on the next sync.
                          <Badge variant="muted" title={SYNCED_HINT}>
                            Devi Property
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 font-heading text-lg font-extrabold tracking-tight text-brand tabular-nums">
                        {priceLabel(listing)}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {listing.city.name} &middot; Diperbarui{" "}
                        {dateFormatter.format(listing.updatedAt)}
                      </p>
                      <ListingRowActions
                        id={listing.id}
                        title={listing.title}
                        status={listing.status}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {totalPages > 1 && (
        <nav
          aria-label="Navigasi halaman"
          className="flex items-center justify-between text-sm"
        >
          {page > 1 ? (
            <Link
              href={buildHref({ halaman: page - 1 })}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Sebelumnya
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Halaman {page} dari {totalPages}
          </span>
          {page < totalPages ? (
            <Link
              href={buildHref({ halaman: page + 1 })}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Berikutnya
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
