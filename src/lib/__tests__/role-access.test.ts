import { describe, expect, it } from "vitest";

import { canUseAgentFeatures } from "@/lib/role-access";

describe("canUseAgentFeatures", () => {
  it.each(["AGENT", "ADMIN"] as const)(
    "allows %s to use agent features",
    (role) => {
      expect(canUseAgentFeatures(role)).toBe(true);
    },
  );

  it("rejects a missing role", () => {
    expect(canUseAgentFeatures(undefined)).toBe(false);
    expect(canUseAgentFeatures(null)).toBe(false);
  });
});
