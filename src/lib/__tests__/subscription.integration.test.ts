import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import { db } from "@/lib/db";
import {
  assertPublishQuota,
  QuotaExceededError,
  requireActiveSubscription,
  SubscriptionRequiredError,
} from "@/lib/subscription";

import { createTracker, daysFromNow } from "./helpers/db-fixtures";

const tracker = createTracker();

beforeEach(() => {
  vi.stubEnv("SUBSCRIPTION_ENFORCEMENT", "on");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await tracker.cleanup();
});

async function createSubscription(
  agentId: string,
  planId: string,
  status: "ACTIVE" | "EXPIRED" | "PENDING_PAYMENT",
  endsAt: Date | null,
) {
  return db.subscription.create({
    data: {
      agentId,
      planId,
      status,
      startsAt: endsAt ? daysFromNow(-30, endsAt) : null,
      endsAt,
    },
  });
}

describe("requireActiveSubscription (DB)", () => {
  it("throws SubscriptionRequiredError without any subscription", async () => {
    const agent = await tracker.createUser();
    await expect(requireActiveSubscription(agent.id)).rejects.toThrow(
      SubscriptionRequiredError,
    );
  });

  it("passes with an ACTIVE subscription ending in the future", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "ACTIVE", daysFromNow(10));
    await expect(
      requireActiveSubscription(agent.id),
    ).resolves.toBeUndefined();
  });

  it("throws when the only subscription is EXPIRED", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "EXPIRED", daysFromNow(-5));
    await expect(requireActiveSubscription(agent.id)).rejects.toThrow(
      SubscriptionRequiredError,
    );
  });

  it("throws when an ACTIVE subscription is already past endsAt (cron lag)", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "ACTIVE", daysFromNow(-1));
    await expect(requireActiveSubscription(agent.id)).rejects.toThrow(
      SubscriptionRequiredError,
    );
  });

  it("throws for a PENDING_PAYMENT subscription", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan();
    await createSubscription(agent.id, plan.id, "PENDING_PAYMENT", null);
    await expect(requireActiveSubscription(agent.id)).rejects.toThrow(
      SubscriptionRequiredError,
    );
  });
});

describe("assertPublishQuota (DB)", () => {
  it("passes when published count is below the plan quota", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan({ maxActiveListings: 2 });
    await createSubscription(agent.id, plan.id, "ACTIVE", daysFromNow(10));
    const wilayah = await tracker.createWilayah();
    await tracker.createListing(agent.id, wilayah, "PUBLISHED");

    await expect(assertPublishQuota(agent.id)).resolves.toBeUndefined();
  });

  it("throws QuotaExceededError at the quota limit", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan({ maxActiveListings: 2 });
    await createSubscription(agent.id, plan.id, "ACTIVE", daysFromNow(10));
    const wilayah = await tracker.createWilayah();
    await tracker.createListing(agent.id, wilayah, "PUBLISHED");
    await tracker.createListing(agent.id, wilayah, "PUBLISHED");

    await expect(assertPublishQuota(agent.id)).rejects.toThrow(
      QuotaExceededError,
    );
    await expect(assertPublishQuota(agent.id)).rejects.toThrow(
      "Kuota iklan aktif paket Anda sudah penuh",
    );
  });

  it("ignores non-published listings when counting the quota", async () => {
    const agent = await tracker.createUser();
    const plan = await tracker.createPlan({ maxActiveListings: 1 });
    await createSubscription(agent.id, plan.id, "ACTIVE", daysFromNow(10));
    const wilayah = await tracker.createWilayah();
    await tracker.createListing(agent.id, wilayah, "DRAFT");
    await tracker.createListing(agent.id, wilayah, "ARCHIVED");

    await expect(assertPublishQuota(agent.id)).resolves.toBeUndefined();
  });

  it("throws SubscriptionRequiredError without an active plan", async () => {
    const agent = await tracker.createUser();
    await expect(assertPublishQuota(agent.id)).rejects.toThrow(
      SubscriptionRequiredError,
    );
  });
});
