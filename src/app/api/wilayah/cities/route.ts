import { z } from "zod";

import { db } from "@/lib/db";

const querySchema = z.object({
  provinceId: z.string().regex(/^\d{2}$/, "provinceId tidak valid"),
});

// Wilayah data is static (seeded once) — let clients and CDNs cache a day.
const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

/** Lists the cities of a province for the listing form's cascading selects. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    provinceId: searchParams.get("provinceId") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { error: "Parameter provinceId wajib diisi dan harus valid" },
      { status: 400 },
    );
  }

  const cities = await db.city.findMany({
    where: { provinceId: parsed.data.provinceId },
    select: { id: true, name: true, slug: true },
    orderBy: { name: "asc" },
  });
  return Response.json(cities, { headers: { "Cache-Control": CACHE_CONTROL } });
}
