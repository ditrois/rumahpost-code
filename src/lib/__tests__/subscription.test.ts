import { describe, it, expect, afterEach, vi } from "vitest";

import {
  assertPublishQuota,
  requireActiveSubscription,
} from "@/lib/subscription";

// DB-free unit tests: only the SUBSCRIPTION_ENFORCEMENT=off escape hatch,
// which must return before any database access. The enforcement-on behavior
// (real subscription lookups) lives in subscription.integration.test.ts.

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SUBSCRIPTION_ENFORCEMENT=off", () => {
  it("requireActiveSubscription resolves without touching the DB", async () => {
    vi.stubEnv("SUBSCRIPTION_ENFORCEMENT", "off");
    await expect(requireActiveSubscription("agent_1")).resolves.toBeUndefined();
  });

  it("assertPublishQuota resolves without touching the DB", async () => {
    vi.stubEnv("SUBSCRIPTION_ENFORCEMENT", "off");
    await expect(assertPublishQuota("agent_1")).resolves.toBeUndefined();
  });
});
