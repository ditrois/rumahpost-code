import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  House,
  MapPin,
  Store,
  Trees,
} from "lucide-react";

import { HomeSearchForm } from "@/app/(public)/home-search-form";
import { listingCardSelect } from "@/components/listing/listing-card";
import { ListingGrid } from "@/components/listing/listing-grid";
import { PlatformIcon } from "@/components/social/platform-icon";
import { buttonVariants } from "@/components/ui/button";
import { db } from "@/lib/db";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { SocialPlatform } from "@prisma/client";

// Rendered per request rather than prerendered at build.
//
// This route reads from Postgres, and a prerendered route runs that read
// during `next build` — inside the build container, over the public database
// proxy. That made every deploy depend on the production database being
// reachable and already migrated, and it repeatedly was not: builds failed
// with P1001 when the proxy blipped, and with "column does not exist" when a
// merged migration had not been applied yet. The Pre-Deploy Command cannot
// help, because the build runs before it.
//
// `connection()` stops prerendering at this point, so the queries below only
// run when a real request arrives. Deploys no longer depend on the database
// at all. Note this replaces the previous `revalidate = 3600`: the route is
// dynamic now, so that export no longer applies.

export const metadata: Metadata = {
  description:
    "Temukan rumah, apartemen, tanah, dan ruko untuk dijual atau disewa di seluruh Indonesia. Hubungi agen langsung via WhatsApp.",
};

const TYPE_CHIPS = [
  { href: "/jual/rumah", label: "Rumah", icon: House },
  { href: "/jual/apartemen", label: "Apartemen", icon: Building2 },
  { href: "/jual/tanah", label: "Tanah", icon: Trees },
  { href: "/jual/ruko", label: "Ruko", icon: Store },
];

const BAND_SOCIALS: SocialPlatform[] = [
  "INSTAGRAM",
  "FACEBOOK",
  "TIKTOK",
  "TWITTER",
  "THREADS",
  "YOUTUBE",
];

export default async function HomePage() {
  await connection();

  const [latest, cities, entryPlan] = await Promise.all([
    db.listing.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { publishedAt: "desc" },
      take: 12,
      select: listingCardSelect,
    }),
    db.city.findMany({
      where: { listings: { some: { status: "PUBLISHED" } } },
      orderBy: { name: "asc" },
      select: { slug: true, name: true },
    }),
    db.subscriptionPlan.findFirst({
      orderBy: [{ priceIdr: "asc" }, { sortOrder: "asc" }],
      select: { priceIdr: true, durationDays: true },
    }),
  ]);

  return (
    <div className="flex flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-strong via-brand to-brand-press">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-white/10 blur-2xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-black/10 blur-2xl"
        />
        <div className="relative mx-auto w-full max-w-4xl px-4 py-16 text-center sm:px-6 sm:py-24">
          <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
            RumahPost
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base text-white/90 sm:text-lg">
            Temukan rumah, apartemen, tanah, dan ruko dari agen properti — untuk
            dijual dan disewa di seluruh Indonesia.
          </p>
          <div className="mt-8 flex justify-center">
            <HomeSearchForm cities={cities} />
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        {/* Quick category + city chips */}
        <div className="relative z-10 -mt-6 flex flex-wrap justify-center gap-2.5">
          {TYPE_CHIPS.map((chip) => (
            <Link
              key={chip.href}
              href={chip.href}
              className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-sm transition-colors hover:border-brand hover:text-brand"
            >
              <chip.icon className="size-4" />
              {chip.label}
            </Link>
          ))}
          {cities.slice(0, 4).map((city) => (
            <Link
              key={city.slug}
              href={`/jual/rumah/${city.slug}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-sm font-semibold text-muted-foreground shadow-sm transition-colors hover:border-brand hover:text-brand"
            >
              <MapPin className="size-3.5" />
              {city.name}
            </Link>
          ))}
        </div>

        {/* Iklan Terbaru */}
        <section className="mt-14 flex flex-col gap-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight">
                Iklan Terbaru
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Listing terbaru dari agen yang terdaftar di RumahPost
              </p>
            </div>
            <Link
              href="/jual/rumah"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Lihat Semua
              <ArrowRight className="size-4" />
            </Link>
          </div>
          {latest.length > 0 ? (
            <ListingGrid listings={latest} />
          ) : (
            <p className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">
              Belum ada iklan terbit.
            </p>
          )}
        </section>

        {/* Agent value-prop band */}
        <section className="my-16 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-strong to-brand p-8 sm:p-12">
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white">
                <span className="size-1.5 rounded-full bg-white" />
                Untuk Agen Properti
              </span>
              <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Pasang sekali, sebarkan ke channel sosial Anda
              </h2>
              <p className="mt-3 max-w-md text-white/90">
                Buat satu iklan, lalu sebarkan otomatis ke channel yang Anda
                hubungkan, termasuk Instagram, Facebook, dan TikTok. Hemat
                waktu dan jangkau lebih banyak calon pembeli.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <Link
                  href="/daftar"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "lg" }),
                    "border-transparent bg-white text-brand-press hover:bg-white/90 hover:text-brand-press",
                  )}
                >
                  Daftar sebagai Agen
                  <ArrowRight className="size-4" />
                </Link>
                {entryPlan && (
                  <span className="text-sm font-semibold text-white/85">
                    Mulai {formatRupiah(entryPlan.priceIdr)}/
                    {entryPlan.durationDays} hari
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-col items-center gap-4">
              <div className="flex flex-wrap justify-center gap-3">
                {BAND_SOCIALS.map((platform) => (
                  <PlatformIcon
                    key={platform}
                    platform={platform}
                    className="size-14 rounded-2xl shadow-md ring-1 ring-white/20"
                  />
                ))}
              </div>
              <p className="text-sm font-semibold text-white/85">
                Tayang di 6 platform · otomatis
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
