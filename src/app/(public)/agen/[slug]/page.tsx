import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { AgentAvatar } from "@/components/agent-avatar";
import { listingCardSelect } from "@/components/listing/listing-card";
import { ListingGrid } from "@/components/listing/listing-grid";
import { Pagination } from "@/components/listing/pagination";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { browseFiltersSchema, LISTINGS_PAGE_SIZE } from "@/lib/listing-query";
import { siteUrl } from "@/lib/site";

export const revalidate = 3600;

type RouteProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const getProfile = cache(async (slug: string) =>
  db.agentProfile.findUnique({
    where: { slug },
    select: {
      slug: true,
      userId: true,
      agencyName: true,
      photoUrl: true,
      bio: true,
      user: { select: { name: true } },
    },
  }),
);

export async function generateMetadata({
  params,
  searchParams,
}: RouteProps): Promise<Metadata> {
  const { slug } = await params;
  const profile = await getProfile(slug);
  if (!profile) return {};
  // Same canonical rule as the browse pages: paginated pages self-canonicalize.
  const { halaman } = browseFiltersSchema.parse(await searchParams);
  return {
    title: `Properti dari ${profile.user.name}`,
    description: `Lihat semua properti yang dipasarkan oleh ${profile.user.name}${profile.agencyName ? ` (${profile.agencyName})` : ""} di RumahPost.`,
    alternates: {
      canonical:
        siteUrl(`/agen/${profile.slug}`) +
        (halaman > 1 ? `?halaman=${halaman}` : ""),
    },
  };
}

export default async function AgenPage({ params, searchParams }: RouteProps) {
  const { slug } = await params;
  const rawSearchParams = await searchParams;
  const profile = await getProfile(slug);
  if (!profile) notFound();

  const { halaman } = browseFiltersSchema.parse(rawSearchParams);
  const where = { agentId: profile.userId, status: "PUBLISHED" as const };
  const [listings, total] = await Promise.all([
    db.listing.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      skip: (halaman - 1) * LISTINGS_PAGE_SIZE,
      take: LISTINGS_PAGE_SIZE,
      select: listingCardSelect,
    }),
    db.listing.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / LISTINGS_PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm sm:flex-row sm:items-center sm:gap-5">
        <AgentAvatar
          name={profile.user.name}
          photoUrl={profile.photoUrl}
          className="size-20 text-3xl"
        />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            {profile.user.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {profile.agencyName && (
              <Badge variant="brand">{profile.agencyName}</Badge>
            )}
            <span className="text-sm text-muted-foreground">
              {total} iklan aktif
            </span>
          </div>
          {profile.bio && (
            <p className="mt-3 max-w-2xl text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
              {profile.bio}
            </p>
          )}
        </div>
      </header>

      <div className="mt-8">
        {listings.length > 0 ? (
          <ListingGrid listings={listings} />
        ) : (
          <p className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">
            Agen ini belum memiliki iklan aktif.
          </p>
        )}

        <Pagination
          basePath={`/agen/${profile.slug}`}
          searchParams={rawSearchParams}
          page={halaman}
          totalPages={totalPages}
        />
      </div>
    </div>
  );
}
