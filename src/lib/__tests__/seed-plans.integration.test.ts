import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { uniqueSuffix } from "@/lib/__tests__/helpers/db-fixtures";

import { seedPlans, type PlanSeed } from "../../../prisma/seed-plans";

// Regression: re-running the seed must never overwrite admin edits made via
// /admin/pengaturan (same `update: {}` policy as the app-settings seed).

const seededCodes: string[] = [];

function makePlan(overrides: Partial<PlanSeed> = {}): PlanSeed {
  const code = `seed-test-${uniqueSuffix()}`;
  seededCodes.push(code);
  return {
    code,
    name: "Paket Seed Tes",
    priceIdr: 149_000,
    durationDays: 30,
    maxActiveListings: 5,
    maxChannels: 2,
    postsPerDay: 1,
    sortOrder: 90,
    ...overrides,
  };
}

afterEach(async () => {
  await db.subscriptionPlan.deleteMany({ where: { code: { in: seededCodes } } });
  seededCodes.length = 0;
});

describe("seedPlans", () => {
  it("creates missing plans with the seed defaults", async () => {
    const plan = makePlan();
    await seedPlans(db, [plan]);

    const created = await db.subscriptionPlan.findUniqueOrThrow({
      where: { code: plan.code },
    });
    expect(created).toMatchObject({
      name: plan.name,
      priceIdr: plan.priceIdr,
      durationDays: 30,
      maxActiveListings: plan.maxActiveListings,
      maxChannels: plan.maxChannels,
    });
  });

  it("re-seeding preserves admin edits (price, quotas, name, isActive)", async () => {
    const plan = makePlan();
    await seedPlans(db, [plan]);

    // Admin edits the plan via /admin/pengaturan.
    await db.subscriptionPlan.update({
      where: { code: plan.code },
      data: {
        name: "Paket Diedit Admin",
        priceIdr: 999_000,
        maxActiveListings: 42,
        maxChannels: 9,
        isActive: false,
      },
    });

    await seedPlans(db, [plan]);

    const after = await db.subscriptionPlan.findUniqueOrThrow({
      where: { code: plan.code },
    });
    expect(after).toMatchObject({
      name: "Paket Diedit Admin",
      priceIdr: 999_000,
      maxActiveListings: 42,
      maxChannels: 9,
      isActive: false,
    });
  });
});
