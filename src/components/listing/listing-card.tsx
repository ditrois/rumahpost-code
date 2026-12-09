/* eslint-disable @next/next/no-img-element -- Cloudinary already serves f_auto/q_auto-optimized images; next/image would double-optimize and break intercepted URLs in E2E. */
import Link from "next/link";
import { Bath, BedDouble, Heart, LandPlot, MapPin, Ruler } from "lucide-react";

import { listingImageUrl } from "@/lib/cloudinary";
import { formatRupiahShort, listingPriceSuffix } from "@/lib/format";

import type { Prisma } from "@prisma/client";

/** Fields every public listing card needs — reuse in findMany selects. */
export const listingCardSelect = {
  slug: true,
  title: true,
  purpose: true,
  rentPeriod: true,
  priceIdr: true,
  priceUnit: true,
  status: true,
  bedrooms: true,
  bathrooms: true,
  landAreaM2: true,
  buildingAreaM2: true,
  city: { select: { name: true } },
  photos: {
    where: { isCover: true },
    take: 1,
    select: { cloudinaryPublicId: true },
  },
} satisfies Prisma.ListingSelect;

export type ListingCardData = Prisma.ListingGetPayload<{
  select: typeof listingCardSelect;
}>;

export function ListingCard({ listing }: { listing: ListingCardData }) {
  const cover = listing.photos[0];
  const chips = [
    listing.bedrooms !== null && {
      icon: BedDouble,
      label: `${listing.bedrooms} KT`,
    },
    listing.bathrooms !== null && {
      icon: Bath,
      label: `${listing.bathrooms} KM`,
    },
    listing.landAreaM2 !== null && {
      icon: LandPlot,
      label: `LT ${listing.landAreaM2} m²`,
    },
    listing.buildingAreaM2 !== null && {
      icon: Ruler,
      label: `LB ${listing.buildingAreaM2} m²`,
    },
  ].filter(
    (chip): chip is { icon: typeof BedDouble; label: string } => Boolean(chip),
  );

  const purposeLabel = listing.purpose === "SEWA" ? "Disewa" : "Dijual";

  return (
    <Link
      href={`/properti/${listing.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div className="relative aspect-4/3 w-full overflow-hidden bg-muted">
        {cover ? (
          <img
            src={listingImageUrl(cover.cloudinaryPublicId, "card")}
            alt={listing.title}
            width={600}
            height={450}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-brand-tint text-brand">
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M3 10.5 12 4l9 6.5M5 9.5V20h14V9.5" />
            </svg>
            <span className="text-xs font-medium text-muted-foreground">
              Tanpa foto
            </span>
          </div>
        )}

        {/* Status / purpose badge overlay */}
        <span
          className={
            listing.status === "SOLD"
              ? "absolute top-3 left-3 inline-flex items-center rounded-full bg-destructive px-2.5 py-1 text-xs font-bold text-white shadow-sm"
              : "absolute top-3 left-3 inline-flex items-center rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-sm"
          }
        >
          {listing.status === "SOLD" ? "Terjual" : purposeLabel}
        </span>

        {/* Decorative save control (visual only — the whole card is one link) */}
        <span
          aria-hidden
          className="absolute top-2.5 right-2.5 inline-flex size-8 items-center justify-center rounded-full bg-white/90 text-foreground/70 shadow-sm transition-colors group-hover:text-brand"
        >
          <Heart className="size-4" />
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <p className="text-lg font-extrabold tracking-tight tabular-nums">
          {formatRupiahShort(listing.priceIdr)}
          {listingPriceSuffix(
            listing.priceUnit,
            listing.purpose,
            listing.rentPeriod,
          )}
        </p>
        <h3 className="line-clamp-2 text-sm leading-snug font-semibold text-foreground">
          {listing.title}
        </h3>
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{listing.city.name}</span>
        </p>
        {chips.length > 0 && (
          <div className="mt-auto flex flex-wrap gap-1.5 pt-2.5">
            {chips.map((chip) => (
              <span
                key={chip.label}
                className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground whitespace-nowrap"
              >
                <chip.icon className="size-3.5" aria-hidden />
                {chip.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}
