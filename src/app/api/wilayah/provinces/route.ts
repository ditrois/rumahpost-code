import { db } from "@/lib/db";

// Wilayah data is static (seeded once) — let clients and CDNs cache a day.
const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

/** Lists all provinces for the listing form's cascading selects. */
export async function GET() {
  const provinces = await db.province.findMany({
    select: { id: true, name: true, slug: true },
    orderBy: { name: "asc" },
  });
  return Response.json(provinces, {
    headers: { "Cache-Control": CACHE_CONTROL },
  });
}
