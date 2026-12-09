import type { PrismaClient } from "@prisma/client";

import { slugify, titleCase } from "../src/lib/format";
import provinces from "./data/provinces.json";
import regencies from "./data/regencies.json";
import districts from "./data/districts.json";
import villages from "./data/villages.json";

/**
 * Seeds Indonesian provinces, cities (regencies), and districts from the
 * vendored JSON under prisma/data. Idempotent: skips each table when it is
 * already fully populated, and inserts with skipDuplicates otherwise.
 */
export async function seedWilayah(prisma: PrismaClient): Promise<void> {
  if ((await prisma.province.count()) < provinces.length) {
    await prisma.province.createMany({
      data: provinces.map(({ id, name }) => ({
        id,
        name: titleCase(name),
        slug: slugify(name),
      })),
      skipDuplicates: true,
    });
  }

  if ((await prisma.city.count()) < regencies.length) {
    await prisma.city.createMany({
      data: regencies.map(({ id, provinceId, name }) => ({
        id,
        provinceId,
        name: titleCase(name),
        slug: slugify(name),
      })),
      skipDuplicates: true,
    });
  }

  if ((await prisma.district.count()) < districts.length) {
    await prisma.district.createMany({
      data: districts.map(({ id, regencyId, name }) => ({
        id,
        cityId: regencyId,
        name: titleCase(name),
        slug: slugify(name),
      })),
      skipDuplicates: true,
    });
  }

  // Villages are ~83k rows — insert in chunks to stay well under Postgres'
  // parameter limit and keep memory flat.
  if ((await prisma.village.count()) < villages.length) {
    const CHUNK = 5000;
    for (let i = 0; i < villages.length; i += CHUNK) {
      await prisma.village.createMany({
        data: villages.slice(i, i + CHUNK).map(({ id, districtId, name }) => ({
          id,
          districtId,
          name: titleCase(name),
          slug: slugify(name),
        })),
        skipDuplicates: true,
      });
    }
  }

  const [provinceCount, cityCount, districtCount, villageCount] =
    await Promise.all([
      prisma.province.count(),
      prisma.city.count(),
      prisma.district.count(),
      prisma.village.count(),
    ]);
  console.log(
    `Seeded wilayah: ${provinceCount} provinces, ${cityCount} cities, ${districtCount} districts, ${villageCount} villages`,
  );
}
