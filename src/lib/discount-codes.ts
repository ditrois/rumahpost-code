import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import {
  DISCOUNT_REJECTION_MESSAGES,
  evaluateDiscount,
  normalizeCode,
  type DiscountBreakdown,
  type PurchaseKind,
} from "@/lib/billing-discount";

// Database side of discount codes: look up, evaluate against live usage, and
// redeem atomically. The arithmetic and the eligibility rules live in
// billing-discount.ts, which is pure.
//
// Plain module (not "use server") for the same reason as the other lib
// helpers: every export of a "use server" file is a reachable POST endpoint,
// and these take an unauthenticated `agentId`.

export interface PricedPurchase extends DiscountBreakdown {
  /** null when no code was applied. */
  discountCode: string | null;
  discountCodeId: string | null;
}

export type PriceResult =
  | { ok: true; priced: PricedPurchase }
  | { ok: false; error: string };

/**
 * A renewal is any purchase by an agent who has held a subscription before,
 * whatever its current state — an expired one still means they are not a new
 * customer, which is what a NEW-only code is meant to distinguish.
 */
export async function purchaseKindFor(agentId: string): Promise<PurchaseKind> {
  const previous = await db.subscription.findFirst({
    where: { agentId, status: { not: "PENDING_PAYMENT" } },
    select: { id: true },
  });
  return previous ? "RENEWAL" : "NEW";
}

/**
 * Prices a purchase, applying `rawCode` when supplied and valid.
 *
 * Returns the FULL price with no discount when `rawCode` is empty, so the
 * caller has one code path for both cases. An invalid code is an error
 * rather than a silent full-price purchase: an agent who typed a code and
 * was charged full price without being told would reasonably call that a
 * bug.
 */
export async function priceSubscription(
  agentId: string,
  plan: { id: string; priceIdr: number },
  rawCode: string | null,
  now: Date = new Date(),
): Promise<PriceResult> {
  const base: PricedPurchase = {
    basePriceIdr: plan.priceIdr,
    discountIdr: 0,
    priceAfterDiscountIdr: plan.priceIdr,
    discountCode: null,
    discountCodeId: null,
  };
  const code = rawCode ? normalizeCode(rawCode) : "";
  if (!code) return { ok: true, priced: base };

  const row = await db.discountCode.findUnique({ where: { code } });
  const [totalRedemptions, agentRedemptions] = row
    ? await Promise.all([
        db.discountRedemption.count({ where: { discountCodeId: row.id } }),
        db.discountRedemption.count({
          where: { discountCodeId: row.id, agentId },
        }),
      ])
    : [0, 0];

  const evaluation = evaluateDiscount({
    code: row,
    basePriceIdr: plan.priceIdr,
    planId: plan.id,
    purchaseKind: await purchaseKindFor(agentId),
    usage: { totalRedemptions, agentRedemptions },
    now,
  });

  if (!evaluation.ok) {
    return { ok: false, error: DISCOUNT_REJECTION_MESSAGES[evaluation.reason] };
  }
  return {
    ok: true,
    priced: {
      ...evaluation.breakdown,
      discountCode: row!.code,
      discountCodeId: row!.id,
    },
  };
}

/**
 * Records that a payment used a code.
 *
 * The unique index on paymentId is what makes concurrent redemption safe:
 * two requests racing for the last remaining use both insert and exactly one
 * survives. Counting first and inserting after would let both through.
 *
 * A duplicate is swallowed rather than raised — it means this payment was
 * already redeemed (a resubmitted proof, a retried request), and the agent
 * must not be charged a second redemption for one transaction.
 */
export async function redeemDiscount(input: {
  discountCodeId: string;
  agentId: string;
  paymentId: string;
  discountIdr: number;
}): Promise<void> {
  try {
    await db.discountRedemption.create({ data: input });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return;
    }
    throw error;
  }
}

/** Usage counts for the admin list. */
export async function discountUsageSummary(): Promise<
  Map<string, { redemptions: number; totalDiscountIdr: number }>
> {
  const rows = await db.discountRedemption.groupBy({
    by: ["discountCodeId"],
    _count: { _all: true },
    _sum: { discountIdr: true },
  });
  return new Map(
    rows.map((row) => [
      row.discountCodeId,
      {
        redemptions: row._count._all,
        totalDiscountIdr: row._sum.discountIdr ?? 0,
      },
    ]),
  );
}
