import type { PrismaClient } from "@prisma/client";

export interface PlanSeed {
  code: string;
  name: string;
  priceIdr: number;
  durationDays: number;
  maxActiveListings: number;
  maxChannels: number;
  postsPerDay: number;
  sortOrder: number;
}

export const PLANS: PlanSeed[] = [
  { code: "basic", name: "Basic", priceIdr: 149_000, durationDays: 30, maxActiveListings: 10, maxChannels: 1, postsPerDay: 3, sortOrder: 1 },
  { code: "pro", name: "Pro", priceIdr: 299_000, durationDays: 30, maxActiveListings: 20, maxChannels: 3, postsPerDay: 4, sortOrder: 2 },
  { code: "premium", name: "Premium", priceIdr: 499_000, durationDays: 30, maxActiveListings: 100, maxChannels: 6, postsPerDay: 5, sortOrder: 3 },
];

/**
 * Defaults only — the admin edits real prices/quotas via /admin/pengaturan,
 * so re-seeding never overwrites an existing row (same `update: {}` policy
 * as the app settings).
 */
export async function seedPlans(
  prisma: PrismaClient,
  plans: PlanSeed[] = PLANS,
): Promise<void> {
  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: {},
      create: plan,
    });
  }
  console.log(`Seeded ${plans.length} subscription plans`);
}
