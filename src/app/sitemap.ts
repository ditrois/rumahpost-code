import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { db } from "@/lib/db";
import {
  PROPERTY_TYPE_SLUGS,
  PURPOSE_PATHS,
  SLUG_BY_PROPERTY_TYPE,
} from "@/lib/listing-display";
import { siteUrl } from "@/lib/site";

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

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();

  const staticUrls: MetadataRoute.Sitemap = [
    { url: siteUrl("/") },
    { url: siteUrl("/harga") },
    {
      url: siteUrl("/kebijakan-privasi"),
      lastModified: new Date("2026-07-16"),
    },
    {
      url: siteUrl("/syarat-ketentuan"),
      lastModified: new Date("2026-07-16"),
    },
    ...PROPERTY_TYPE_SLUGS.flatMap((tipe) => [
      { url: siteUrl(`/jual/${tipe}`) },
      { url: siteUrl(`/sewa/${tipe}`) },
    ]),
  ];

  // Browse combos that actually have inventory: /jual|sewa/[tipe]/[kota].
  const combos = await db.listing.groupBy({
    by: ["purpose", "propertyType", "cityId"],
    where: { status: "PUBLISHED" },
  });
  const cities = await db.city.findMany({
    where: { id: { in: [...new Set(combos.map((combo) => combo.cityId))] } },
    select: { id: true, slug: true },
  });
  const citySlugById = new Map(cities.map((city) => [city.id, city.slug]));
  const comboUrls: MetadataRoute.Sitemap = combos.map((combo) => ({
    url: siteUrl(
      `/${PURPOSE_PATHS[combo.purpose]}/${SLUG_BY_PROPERTY_TYPE[combo.propertyType]}/${citySlugById.get(combo.cityId)}`,
    ),
  }));

  const listings = await db.listing.findMany({
    where: { status: "PUBLISHED" },
    select: { slug: true, updatedAt: true },
  });
  const listingUrls: MetadataRoute.Sitemap = listings.map((listing) => ({
    url: siteUrl(`/properti/${listing.slug}`),
    lastModified: listing.updatedAt,
  }));

  return [...staticUrls, ...comboUrls, ...listingUrls];
}
