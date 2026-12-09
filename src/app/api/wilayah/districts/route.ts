import { z } from "zod";

import { db } from "@/lib/db";

const querySchema = z.object({
  cityId: z.string().regex(/^\d{4}$/, "cityId tidak valid"),
});

// Wilayah data is static (seeded once) — let clients and CDNs cache a day.
const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

/** Lists the districts of a city for the listing form's cascading selects. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    cityId: searchParams.get("cityId") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { error: "Parameter cityId wajib diisi dan harus valid" },
      { status: 400 },
    );
  }

  const districts = await db.district.findMany({
    where: { cityId: parsed.data.cityId },
    select: { id: true, name: true, slug: true },
    orderBy: { name: "asc" },
  });
  return Response.json(districts, {
    headers: { "Cache-Control": CACHE_CONTROL },
  });
}
