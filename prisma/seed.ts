import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

import { seedPlans } from "./seed-plans";
import { seedWilayah } from "./seed-wilayah";

const prisma = new PrismaClient();

async function main() {
  // Dev/test-only credentials; override via SEED_ADMIN_PASSWORD.
  const password = process.env.SEED_ADMIN_PASSWORD ?? "admin12345";
  const passwordHash = await bcrypt.hash(password, 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@propertiku.local" },
    update: { role: "ADMIN", passwordHash },
    create: {
      name: "Admin",
      email: "admin@propertiku.local",
      role: "ADMIN",
      passwordHash,
    },
  });

  console.log(`Seeded admin user: ${admin.email}`);

  await seedPlans(prisma);
  await seedAppSettings();
  await seedWilayah(prisma);
}

// Defaults only — the admin edits real values via /admin/pengaturan, so
// upserts never overwrite an existing row.
const APP_SETTING_DEFAULTS = [
  { key: "bank_name", value: "BCA" },
  { key: "bank_account_number", value: "1234567890" },
  { key: "bank_account_holder", value: "PT Properti Indonesia" },
  { key: "qris_image_url", value: "" },
  // Autopost kill switch — anything but "false" (or a missing row) = enabled.
  { key: "autopost_enabled", value: "true" },
] as const;

async function seedAppSettings() {
  for (const setting of APP_SETTING_DEFAULTS) {
    await prisma.appSetting.upsert({
      where: { key: setting.key },
      update: {},
      create: setting,
    });
  }
  console.log(`Seeded ${APP_SETTING_DEFAULTS.length} app settings`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
