import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { createTracker, uniqueSuffix } from "@/lib/__tests__/helpers/db-fixtures";
import {
  priceSubscription,
  purchaseKindFor,
  redeemDiscount,
} from "@/lib/discount-codes";

const tracker = createTracker();
const codeIds: string[] = [];

afterEach(async () => {
  await db.discountCode.deleteMany({ where: { id: { in: codeIds } } });
  codeIds.length = 0;
  await tracker.cleanup();
});

const PRICE = 300_000;

async function makeCode(
  overrides: Partial<Parameters<typeof db.discountCode.create>[0]["data"]> = {},
) {
  const row = await db.discountCode.create({
    data: {
      code: `TEST${uniqueSuffix()}`.toUpperCase().replace(/-/g, ""),
      name: "Test code",
      type: "PERCENTAGE",
      value: 10,
      ...overrides,
    },
  });
  codeIds.push(row.id);
  return row;
}

async function makePlan() {
  return tracker.createPlan({ priceIdr: PRICE });
}

/** A payment the redemption can point at, since paymentId is a real FK. */
async function makePayment(agentId: string, planId: string) {
  const subscription = await db.subscription.create({
    data: {
      agentId,
      planId,
      status: "PENDING_PAYMENT",
      payments: {
        create: {
          agentId,
          amountIdr: PRICE,
          uniqueCode: 111,
          basePriceIdr: PRICE,
          method: "BANK_TRANSFER",
          status: "AWAITING_PROOF",
        },
      },
    },
    select: { payments: { select: { id: true } } },
  });
  return subscription.payments[0]!.id;
}

describe("priceSubscription", () => {
  it("returns full price when no code is given", async () => {
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();

    const result = await priceSubscription(agent.id, plan, null);

    expect(result).toEqual({
      ok: true,
      priced: {
        basePriceIdr: PRICE,
        discountIdr: 0,
        priceAfterDiscountIdr: PRICE,
        discountCode: null,
        discountCodeId: null,
      },
    });
  });

  it("applies a valid code, matching it case-insensitively", async () => {
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();
    const code = await makeCode({ value: 25 });

    const result = await priceSubscription(agent.id, plan, code.code.toLowerCase());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.priced.discountIdr).toBe(75_000);
    expect(result.priced.priceAfterDiscountIdr).toBe(225_000);
    expect(result.priced.discountCode).toBe(code.code);
  });

  it("rejects an unknown code instead of silently charging full price", async () => {
    // An agent who typed a code and was charged full price without being
    // told would reasonably call that a bug.
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();

    const result = await priceSubscription(agent.id, plan, "TIDAKADA");

    expect(result).toEqual({ ok: false, error: "Kode diskon tidak ditemukan." });
  });

  it("rejects a code scoped to a different plan", async () => {
    const agent = await tracker.createUser("AGENT");
    const [plan, otherPlan] = await Promise.all([makePlan(), makePlan()]);
    const code = await makeCode({ planId: otherPlan.id });

    const result = await priceSubscription(agent.id, plan, code.code);

    expect(result).toEqual({
      ok: false,
      error: "Kode diskon tidak berlaku untuk paket ini.",
    });
  });

  it("counts this agent's own redemptions against the per-agent limit", async () => {
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();
    const code = await makeCode({ maxPerAgent: 1 });

    const paymentId = await makePayment(agent.id, plan.id);
    await redeemDiscount({
      discountCodeId: code.id,
      agentId: agent.id,
      paymentId,
      discountIdr: 30_000,
    });

    const result = await priceSubscription(agent.id, plan, code.code);
    expect(result).toEqual({
      ok: false,
      error: "Anda sudah mencapai batas pemakaian kode diskon ini.",
    });
  });

  it("does not count ANOTHER agent's redemption against this one", async () => {
    // The per-agent limit and the global limit are different rules; conflating
    // them would lock everyone out after the first agent used a code once.
    const [agent, other] = await Promise.all([
      tracker.createUser("AGENT"),
      tracker.createUser("AGENT"),
    ]);
    const plan = await makePlan();
    const code = await makeCode({ maxPerAgent: 1 });

    const paymentId = await makePayment(other.id, plan.id);
    await redeemDiscount({
      discountCodeId: code.id,
      agentId: other.id,
      paymentId,
      discountIdr: 30_000,
    });

    const result = await priceSubscription(agent.id, plan, code.code);
    expect(result.ok).toBe(true);
  });
});

describe("purchaseKindFor", () => {
  it("calls a first purchase NEW", async () => {
    const agent = await tracker.createUser("AGENT");
    expect(await purchaseKindFor(agent.id)).toBe("NEW");
  });

  it("calls it a RENEWAL once the agent has held any subscription", async () => {
    // Even an expired one: they are not a new customer, which is exactly
    // what a NEW-only code is meant to distinguish.
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();
    await db.subscription.create({
      data: { agentId: agent.id, planId: plan.id, status: "EXPIRED" },
    });

    expect(await purchaseKindFor(agent.id)).toBe("RENEWAL");
  });
});

describe("redeemDiscount", () => {
  it("records a redemption once, and is idempotent per payment", async () => {
    // A resubmitted proof or a retried request must not consume a second
    // redemption for one transaction.
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();
    const code = await makeCode();
    const paymentId = await makePayment(agent.id, plan.id);

    await redeemDiscount({
      discountCodeId: code.id,
      agentId: agent.id,
      paymentId,
      discountIdr: 30_000,
    });
    await redeemDiscount({
      discountCodeId: code.id,
      agentId: agent.id,
      paymentId,
      discountIdr: 30_000,
    });

    expect(
      await db.discountRedemption.count({ where: { discountCodeId: code.id } }),
    ).toBe(1);
  });

  it("lets only ONE of two concurrent redemptions for a payment survive", async () => {
    // The real concurrency guard is the UNIQUE index on paymentId, not a
    // count-then-insert — which would let both requests through.
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();
    const code = await makeCode();
    const paymentId = await makePayment(agent.id, plan.id);

    await Promise.all([
      redeemDiscount({
        discountCodeId: code.id,
        agentId: agent.id,
        paymentId,
        discountIdr: 30_000,
      }),
      redeemDiscount({
        discountCodeId: code.id,
        agentId: agent.id,
        paymentId,
        discountIdr: 30_000,
      }),
    ]);

    expect(
      await db.discountRedemption.count({ where: { discountCodeId: code.id } }),
    ).toBe(1);
  });

  it("snapshots the discount so later edits cannot rewrite it", async () => {
    const agent = await tracker.createUser("AGENT");
    const plan = await makePlan();
    const code = await makeCode({ value: 10 });
    const paymentId = await makePayment(agent.id, plan.id);

    await redeemDiscount({
      discountCodeId: code.id,
      agentId: agent.id,
      paymentId,
      discountIdr: 30_000,
    });
    // The admin later doubles the code's value.
    await db.discountCode.update({ where: { id: code.id }, data: { value: 20 } });

    const redemption = await db.discountRedemption.findUniqueOrThrow({
      where: { paymentId },
    });
    expect(redemption.discountIdr).toBe(30_000);
  });
});
