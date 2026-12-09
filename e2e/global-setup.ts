import "dotenv/config";
import { execSync } from "node:child_process";

import { PrismaClient } from "@prisma/client";

// Idempotent: `migrate deploy` skips applied migrations and the seed upserts.
export default async function globalSetup() {
  execSync("npx prisma migrate deploy", { stdio: "inherit" });
  execSync("npx prisma db seed", { stdio: "inherit" });

  // Seeding proof: the wilayah seed must have populated Indonesian provinces.
  const prisma = new PrismaClient();
  try {
    // ADMIN inherits agent features. Give the seeded E2E admin the same
    // required contact profile a registered agent receives.
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: "admin@propertiku.local" },
    });
    await prisma.agentProfile.upsert({
      where: { userId: admin.id },
      update: {},
      create: {
        userId: admin.id,
        slug: `admin-${admin.id}`,
        whatsappPhone: "6281234567890",
      },
    });

    const provinceCount = await prisma.province.count();
    if (provinceCount < 30) {
      throw new Error(
        `Wilayah seed incomplete: found ${provinceCount} provinces, expected at least 30`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}
