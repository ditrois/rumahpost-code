import { z } from "zod";

import { db } from "@/lib/db";

const querySchema = z.object({
  districtId: z.string().regex(/^\d{7}$/, "districtId tidak valid"),
});

// Wilayah data is static (seeded once) — let clients and CDNs cache a day.
const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

/** Lists the villages of a district for the listing form's cascading selects. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    districtId: searchParams.get("districtId") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { error: "Parameter districtId wajib diisi dan harus valid" },
      { status: 400 },
    );
  }

  const villages = await db.village.findMany({
    where: { districtId: parsed.data.districtId },
    select: { id: true, name: true, slug: true },
    orderBy: { name: "asc" },
  });
  return Response.json(villages, {
    headers: { "Cache-Control": CACHE_CONTROL },
  });
}
