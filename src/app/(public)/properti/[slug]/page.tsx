import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { Heart, MapPin, MessageCircle, Share2 } from "lucide-react";

import { AgentAvatar } from "@/components/agent-avatar";
import {
  ListingGallery,
  type GalleryPhoto,
} from "@/components/listing/listing-gallery";
import { Badge } from "@/components/ui/badge";
import { listingImageUrl } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import {
  formatRupiah,
  formatRupiahShort,
  listingPriceSuffix,
} from "@/lib/format";
import {
  CERTIFICATE_LABELS,
  FACING_DIRECTION_LABELS,
  LAND_ZONE_LABELS,
  PROPERTY_TYPE_LABELS,
  PURPOSE_LABELS,
  ROAD_ACCESS_LABELS,
  WATER_SOURCE_LABELS,
} from "@/lib/listing-display";
import { extractSlugSuffix } from "@/lib/listing-slug";
import { safeJsonLdString } from "@/lib/seo";
import { siteUrl } from "@/lib/site";
import { buildWhatsappLink } from "@/lib/whatsapp";

export const revalidate = 3600;
export const dynamicParams = true;

type RouteProps = { params: Promise<{ slug: string }> };

const numberFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 2,
});

/** Publicly visible statuses only; DRAFT/ARCHIVED stay 404. */
const getListing = cache(async (slug: string) =>
  db.listing.findFirst({
    where: { slug, status: { in: ["PUBLISHED", "SOLD"] } },
    include: {
      photos: {
        orderBy: { sortOrder: "asc" },
        select: { cloudinaryPublicId: true },
      },
      province: { select: { name: true } },
      city: { select: { name: true } },
      district: { select: { name: true } },
      agent: {
        select: {
          name: true,
          agentProfile: {
            select: {
              slug: true,
              whatsappPhone: true,
              agencyName: true,
              photoUrl: true,
            },
          },
        },
      },
    },
  }),
);

/**
 * Slug changes should not break shared links: when the exact slug misses,
 * find the listing by its immutable 6-char suffix and 308 to the canonical
 * URL — but only when the match is unambiguous.
 */
async function redirectToCanonicalSlug(slug: string): Promise<never> {
  const suffix = extractSlugSuffix(slug);
  if (suffix) {
    const matches = await db.listing.findMany({
      where: {
        slug: { endsWith: `-${suffix}` },
        status: { in: ["PUBLISHED", "SOLD"] },
      },
      select: { slug: true },
      take: 2,
    });
    if (matches.length === 1 && matches[0].slug !== slug) {
      permanentRedirect(`/properti/${matches[0].slug}`);
    }
  }
  notFound();
}

export async function generateMetadata({ params }: RouteProps): Promise<Metadata> {
  const { slug } = await params;
  const listing = await getListing(slug);
  if (!listing) return {};

  const purposeLabel = PURPOSE_LABELS[listing.purpose];
  const priceText = `${formatRupiah(listing.priceIdr)}${listingPriceSuffix(
    listing.priceUnit,
    listing.purpose,
    listing.rentPeriod,
  )}`;
  const location = `${listing.city.name}, ${listing.province.name}`;
  const description =
    `${priceText} · ${PROPERTY_TYPE_LABELS[listing.propertyType]} ${purposeLabel.toLowerCase()} di ${location}. ` +
    listing.description.replace(/\s+/g, " ").trim();
  const canonical = siteUrl(`/properti/${listing.slug}`);
  const cover = listing.photos[0];

  return {
    title: `${listing.title} - ${purposeLabel}`,
    description: description.length > 200 ? `${description.slice(0, 199)}…` : description,
    alternates: { canonical },
    openGraph: {
      title: `${listing.title} - ${purposeLabel}`,
      url: canonical,
      images: cover
        ? [
            {
              url: listingImageUrl(cover.cloudinaryPublicId, "social"),
              width: 1080,
              height: 1350,
              alt: listing.title,
            },
          ]
        : [],
    },
  };
}

export default async function PropertiDetailPage({ params }: RouteProps) {
  const { slug } = await params;
  const listing = (await getListing(slug)) ?? (await redirectToCanonicalSlug(slug));

  const canonical = siteUrl(`/properti/${listing.slug}`);
  const suffix = listingPriceSuffix(
    listing.priceUnit,
    listing.purpose,
    listing.rentPeriod,
  );
  const galleryPhotos: GalleryPhoto[] = listing.photos.map((photo) => ({
    mainUrl: listingImageUrl(photo.cloudinaryPublicId, "gallery"),
    thumbUrl: listingImageUrl(photo.cloudinaryPublicId, "card"),
  }));

  const specRows: [string, string][] = [];
  specRows.push(["Tipe Properti", PROPERTY_TYPE_LABELS[listing.propertyType]]);
  if (listing.bedrooms !== null) specRows.push(["Kamar Tidur", String(listing.bedrooms)]);
  if (listing.bathrooms !== null) specRows.push(["Kamar Mandi", String(listing.bathrooms)]);
  if (listing.landAreaM2 !== null) specRows.push(["Luas Tanah", `${listing.landAreaM2} m²`]);
  if (listing.buildingAreaM2 !== null) specRows.push(["Luas Bangunan", `${listing.buildingAreaM2} m²`]);
  if (listing.floors !== null) specRows.push(["Lantai", String(listing.floors)]);
  if (listing.facingDirections.length > 0) {
    specRows.push([
      "Hadap",
      listing.facingDirections
        .map((direction) => FACING_DIRECTION_LABELS[direction] ?? direction)
        .join(", "),
    ]);
  }
  if (listing.roadWidthM !== null) {
    specRows.push(["Lebar Jalan", `${numberFormatter.format(listing.roadWidthM)} m`]);
  }
  if (listing.roadAccess !== null) {
    specRows.push([
      "Akses Jalan",
      ROAD_ACCESS_LABELS[listing.roadAccess] ?? listing.roadAccess,
    ]);
  }
  if (listing.isCorner !== null) {
    specRows.push(["Hook", listing.isCorner ? "Ya" : "Tidak"]);
  }
  if (listing.frontageWidthM !== null) {
    specRows.push([
      "Lebar Depan",
      `${numberFormatter.format(listing.frontageWidthM)} m`,
    ]);
  }
  if (listing.landLengthM !== null) {
    specRows.push([
      "Panjang Tanah",
      `${numberFormatter.format(listing.landLengthM)} m`,
    ]);
  }
  if (listing.electricityVa !== null) {
    specRows.push([
      "Daya Listrik",
      `${numberFormatter.format(listing.electricityVa)} VA`,
    ]);
  }
  if (listing.waterSource !== null) {
    specRows.push([
      "Sumber Air",
      WATER_SOURCE_LABELS[listing.waterSource] ?? listing.waterSource,
    ]);
  }
  if (listing.carportCapacity !== null) {
    specRows.push(["Carport", `${listing.carportCapacity} mobil`]);
  }
  if (listing.landZone !== null) {
    specRows.push([
      "Zona Tanah",
      LAND_ZONE_LABELS[listing.landZone] ?? listing.landZone,
    ]);
  }
  if (listing.certificate !== null) {
    specRows.push(["Sertifikat", CERTIFICATE_LABELS[listing.certificate] ?? listing.certificate]);
  }

  const locationLine = [
    listing.district?.name,
    listing.city.name,
    listing.province.name,
  ]
    .filter(Boolean)
    .join(", ");

  const profile = listing.agent.agentProfile;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "RealEstateListing",
    name: listing.title,
    description: listing.description,
    url: canonical,
    image: galleryPhotos.map((photo) => photo.mainUrl),
    offers: {
      "@type": "Offer",
      price: Number(listing.priceIdr),
      priceCurrency: "IDR",
      availability:
        listing.status === "SOLD"
          ? "https://schema.org/SoldOut"
          : "https://schema.org/InStock",
    },
    address: {
      "@type": "PostalAddress",
      addressLocality: listing.city.name,
      addressRegion: listing.province.name,
      addressCountry: "ID",
    },
  };

  const purposeLabel = PURPOSE_LABELS[listing.purpose];
  const whatsappHref = profile
    ? buildWhatsappLink({
        phone: profile.whatsappPhone,
        title: listing.title,
        listingUrl: canonical,
      })
    : null;
  const locationBlock: [string, string | null][] = [
    ["Provinsi", listing.province.name],
    ["Kota/Kabupaten", listing.city.name],
    ["Kecamatan", listing.district?.name ?? null],
  ];

  return (
    <article className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 sm:px-6 lg:pb-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }}
      />

      <nav
        aria-label="Breadcrumb"
        className="mb-4 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"
      >
        <Link href="/" className="hover:text-foreground">
          Beranda
        </Link>
        <span aria-hidden>/</span>
        <span className="font-medium text-foreground">{purposeLabel}</span>
        <span aria-hidden>/</span>
        <span className="truncate">{listing.city.name}</span>
      </nav>

      {listing.status === "SOLD" && (
        <p
          role="status"
          className="mb-6 rounded-xl bg-destructive/10 px-4 py-3 text-center font-semibold text-destructive"
        >
          Properti ini sudah terjual
        </p>
      )}

      <ListingGallery photos={galleryPhotos} title={listing.title} />

      {listing.videoUrl && (
        <section className="mt-6">
          <h2 className="mb-3 text-lg font-bold tracking-tight">
            Video Properti
          </h2>
          <video
            src={listing.videoUrl}
            controls
            preload="metadata"
            className="max-h-[36rem] w-full rounded-xl bg-black"
          >
            Browser Anda tidak mendukung pemutar video.
          </video>
        </section>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge>{purposeLabel}</Badge>
              {listing.status === "SOLD" ? (
                <Badge variant="muted">Terjual</Badge>
              ) : (
                <Badge variant="success">Tayang</Badge>
              )}
              <Badge variant="muted">
                {PROPERTY_TYPE_LABELS[listing.propertyType]}
              </Badge>
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">
              {listing.title}
            </h1>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="size-4 shrink-0" aria-hidden />
              {locationLine}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-y border-border py-5">
            <p className="text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">
              {formatRupiah(listing.priceIdr)}
              {suffix && (
                <span className="text-lg font-semibold text-muted-foreground">
                  {suffix}
                </span>
              )}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted"
              >
                <Share2 className="size-4" aria-hidden />
                Bagikan
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted"
              >
                <Heart className="size-4" aria-hidden />
                Simpan
              </button>
            </div>
          </div>

          <section>
            <h2 className="text-lg font-bold tracking-tight">Spesifikasi</h2>
            <div className="mt-3 overflow-hidden rounded-xl border border-border">
              <table className="w-full text-sm">
                <tbody>
                  {specRows.map(([label, value], index) => (
                    <tr
                      key={label}
                      className={
                        index % 2 === 1 ? "bg-muted/40" : undefined
                      }
                    >
                      <th
                        scope="row"
                        className="w-40 px-4 py-3 text-left font-medium text-muted-foreground"
                      >
                        {label}
                      </th>
                      <td className="px-4 py-3 font-semibold">{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="text-lg font-bold tracking-tight">Deskripsi</h2>
            <p className="mt-3 leading-relaxed whitespace-pre-line text-muted-foreground">
              {listing.description}
            </p>
          </section>

          {(listing.sellingPoints.length > 0 ||
            listing.additionalBenefits.length > 0) && (
            <section className="grid gap-4 sm:grid-cols-2">
              {listing.sellingPoints.length > 0 && (
                <div className="rounded-xl border border-border bg-card p-5">
                  <h2 className="font-bold tracking-tight">Selling Points</h2>
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {listing.sellingPoints.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                </div>
              )}
              {listing.additionalBenefits.length > 0 && (
                <div className="rounded-xl border border-border bg-card p-5">
                  <h2 className="font-bold tracking-tight">
                    Benefit Tambahan
                  </h2>
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {listing.additionalBenefits.map((benefit) => (
                      <li key={benefit}>{benefit}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          <section>
            <h2 className="text-lg font-bold tracking-tight">Lokasi</h2>
            <div className="mt-3 grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-3">
              {locationBlock.map(([label, value]) =>
                value ? (
                  <div key={label}>
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="mt-0.5 font-semibold">{value}</p>
                  </div>
                ) : null,
              )}
            </div>
          </section>
        </div>

        {profile && (
          <aside className="h-fit lg:sticky lg:top-24">
            <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <AgentAvatar
                  name={listing.agent.name}
                  photoUrl={profile.photoUrl}
                  className="size-14 text-lg"
                />
                <div className="min-w-0">
                  <Link
                    href={`/agen/${profile.slug}`}
                    className="font-bold tracking-tight hover:underline"
                  >
                    {listing.agent.name}
                  </Link>
                  {profile.agencyName && (
                    <p className="truncate text-sm text-muted-foreground">
                      {profile.agencyName}
                    </p>
                  )}
                </div>
              </div>
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-green-600 px-4 text-sm font-bold text-white transition-colors hover:bg-green-700"
                >
                  <MessageCircle className="size-5" aria-hidden />
                  Hubungi via WhatsApp
                </a>
              )}
              <Link
                href={`/agen/${profile.slug}`}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-secondary px-4 text-sm font-bold text-secondary-foreground transition-colors hover:bg-muted"
              >
                Lihat profil agen
              </Link>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile sticky contact bar */}
      {whatsappHref && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-border bg-card px-4 py-3 shadow-lg lg:hidden">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">Harga</p>
            <p className="truncate text-lg font-extrabold tracking-tight tabular-nums">
              {formatRupiahShort(listing.priceIdr)}
              {suffix}
            </p>
          </div>
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-green-600 px-5 text-sm font-bold text-white transition-colors hover:bg-green-700"
          >
            <MessageCircle className="size-5" aria-hidden />
            Hubungi Agen
          </a>
        </div>
      )}
    </article>
  );
}
