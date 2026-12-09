import { describe, expect, it } from "vitest";

import {
  discountAmount,
  DISCOUNT_REJECTION_MESSAGES,
  evaluateDiscount,
  normalizeCode,
  transferTotal,
  type DiscountCodeFacts,
} from "@/lib/billing-discount";

const NOW = new Date("2026-08-08T10:00:00.000Z");
const PLAN_ID = "plan-pro";
const PRICE = 300_000;

function code(overrides: Partial<DiscountCodeFacts> = {}): DiscountCodeFacts {
  return {
    code: "HEMAT10",
    type: "PERCENTAGE",
    value: 10,
    maxDiscountIdr: null,
    planId: null,
    appliesTo: "BOTH",
    startsAt: null,
    endsAt: null,
    maxRedemptions: null,
    maxPerAgent: null,
    isActive: true,
    ...overrides,
  };
}

function evaluate(
  facts: DiscountCodeFacts | null,
  overrides: Partial<Parameters<typeof evaluateDiscount>[0]> = {},
) {
  return evaluateDiscount({
    code: facts,
    basePriceIdr: PRICE,
    planId: PLAN_ID,
    purchaseKind: "NEW",
    usage: { totalRedemptions: 0, agentRedemptions: 0 },
    now: NOW,
    ...overrides,
  });
}

describe("normalizeCode", () => {
  it("upper-cases and trims, which is what makes codes case-insensitive", () => {
    expect(normalizeCode("  hemat10 ")).toBe("HEMAT10");
  });
});

describe("discountAmount", () => {
  it("takes a percentage of the base price", () => {
    expect(discountAmount(code({ value: 10 }), 300_000)).toBe(30_000);
  });

  it("rounds DOWN, so the agent is never charged more than advertised", () => {
    // 33% of 100_001 is 33_000.33 — rounding up would quietly overcharge.
    expect(discountAmount(code({ value: 33 }), 100_001)).toBe(33_000);
  });

  it("caps a percentage at maxDiscountIdr", () => {
    expect(
      discountAmount(code({ value: 50, maxDiscountIdr: 100_000 }), 300_000),
    ).toBe(100_000);
  });

  it("ignores the cap for a fixed-amount code", () => {
    expect(
      discountAmount(
        code({ type: "FIXED", value: 250_000, maxDiscountIdr: 1_000 }),
        300_000,
      ),
    ).toBe(250_000);
  });

  it("never exceeds the price, so a discount cannot become a payout", () => {
    const huge = code({ type: "FIXED", value: 999_999_999 });
    expect(discountAmount(huge, 300_000)).toBe(300_000);
    expect(300_000 - discountAmount(huge, 300_000)).toBe(0);
  });

  it("never returns a negative amount for a nonsense value", () => {
    expect(discountAmount(code({ type: "FIXED", value: -50_000 }), 300_000)).toBe(0);
  });
});

describe("evaluateDiscount", () => {
  it("accepts a valid code and reports the whole breakdown", () => {
    const result = evaluate(code());
    expect(result).toEqual({
      ok: true,
      breakdown: {
        basePriceIdr: 300_000,
        discountIdr: 30_000,
        priceAfterDiscountIdr: 270_000,
      },
    });
  });

  it.each([
    ["NOT_FOUND", null, {}],
    ["INACTIVE", code({ isActive: false }), {}],
    ["NOT_STARTED", code({ startsAt: new Date("2026-09-01T00:00:00Z") }), {}],
    ["EXPIRED", code({ endsAt: new Date("2026-08-01T00:00:00Z") }), {}],
    ["WRONG_PLAN", code({ planId: "plan-basic" }), {}],
    ["WRONG_PURCHASE_KIND", code({ appliesTo: "RENEWAL" }), {}],
    [
      "GLOBAL_QUOTA_REACHED",
      code({ maxRedemptions: 5 }),
      { usage: { totalRedemptions: 5, agentRedemptions: 0 } },
    ],
    [
      "AGENT_QUOTA_REACHED",
      code({ maxPerAgent: 1 }),
      { usage: { totalRedemptions: 3, agentRedemptions: 1 } },
    ],
  ] as const)("rejects with %s", (reason, facts, overrides) => {
    const result = evaluate(facts, overrides as never);
    expect(result).toEqual({ ok: false, reason });
    // Every rejection has to be explainable to the agent.
    expect(DISCOUNT_REJECTION_MESSAGES[reason]).toBeTruthy();
  });

  it("accepts a plan-scoped code on its own plan", () => {
    const result = evaluate(code({ planId: PLAN_ID }));
    expect(result.ok).toBe(true);
  });

  it("accepts a RENEWAL code on a renewal", () => {
    const result = evaluate(code({ appliesTo: "RENEWAL" }), {
      purchaseKind: "RENEWAL",
    });
    expect(result.ok).toBe(true);
  });

  it("allows the last remaining use, and only that one", () => {
    // Boundary: at 4 of 5 the fifth is allowed; at 5 of 5 it is not.
    expect(
      evaluate(code({ maxRedemptions: 5 }), {
        usage: { totalRedemptions: 4, agentRedemptions: 0 },
      }).ok,
    ).toBe(true);
    expect(
      evaluate(code({ maxRedemptions: 5 }), {
        usage: { totalRedemptions: 5, agentRedemptions: 0 },
      }).ok,
    ).toBe(false);
  });

  it("treats a null quota as unlimited", () => {
    const result = evaluate(code({ maxRedemptions: null, maxPerAgent: null }), {
      usage: { totalRedemptions: 9_999, agentRedemptions: 9_999 },
    });
    expect(result.ok).toBe(true);
  });

  it("accepts a code exactly on its start and end instants", () => {
    expect(evaluate(code({ startsAt: NOW })).ok).toBe(true);
    expect(evaluate(code({ endsAt: NOW })).ok).toBe(true);
  });
});

describe("transferTotal", () => {
  it("adds the unique code AFTER the discount, never discounting it", () => {
    // The unique code matches a bank transfer to a payment; discounting it
    // would break reconciliation to save a few rupiah.
    expect(transferTotal(270_000, 137)).toBe(270_137);
  });

  it("still carries the unique code when the plan is fully discounted", () => {
    // A free plan must remain identifiable in the bank statement.
    expect(transferTotal(0, 291)).toBe(291);
  });
});
