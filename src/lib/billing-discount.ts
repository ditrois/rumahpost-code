import type { DiscountAppliesTo, DiscountType } from "@prisma/client";

// Pure discount arithmetic and eligibility. No database, no clock of its
// own — the caller passes `now` — so every rule below is testable without a
// code, a plan or a payment.
//
// The server recomputes all of this at purchase time. The browser's number
// is never trusted: the "Gunakan" button only previews what the server will
// independently decide.

export type PurchaseKind = "NEW" | "RENEWAL";

export interface DiscountCodeFacts {
  code: string;
  type: DiscountType;
  value: number;
  maxDiscountIdr: number | null;
  /** null = every plan. */
  planId: string | null;
  appliesTo: DiscountAppliesTo;
  startsAt: Date | null;
  endsAt: Date | null;
  maxRedemptions: number | null;
  maxPerAgent: number | null;
  isActive: boolean;
}

export interface DiscountUsage {
  totalRedemptions: number;
  agentRedemptions: number;
}

export type DiscountRejection =
  | "NOT_FOUND"
  | "INACTIVE"
  | "NOT_STARTED"
  | "EXPIRED"
  | "WRONG_PLAN"
  | "WRONG_PURCHASE_KIND"
  | "GLOBAL_QUOTA_REACHED"
  | "AGENT_QUOTA_REACHED";

/** Bahasa messages, one per rejection — the agent must know which rule bit. */
export const DISCOUNT_REJECTION_MESSAGES: Record<DiscountRejection, string> = {
  NOT_FOUND: "Kode diskon tidak ditemukan.",
  INACTIVE: "Kode diskon sudah tidak aktif.",
  NOT_STARTED: "Kode diskon belum berlaku.",
  EXPIRED: "Kode diskon sudah kedaluwarsa.",
  WRONG_PLAN: "Kode diskon tidak berlaku untuk paket ini.",
  WRONG_PURCHASE_KIND:
    "Kode diskon tidak berlaku untuk jenis transaksi ini.",
  GLOBAL_QUOTA_REACHED: "Kuota pemakaian kode diskon sudah habis.",
  AGENT_QUOTA_REACHED:
    "Anda sudah mencapai batas pemakaian kode diskon ini.",
};

export interface DiscountBreakdown {
  basePriceIdr: number;
  discountIdr: number;
  priceAfterDiscountIdr: number;
}

export type DiscountEvaluation =
  | { ok: true; breakdown: DiscountBreakdown }
  | { ok: false; reason: DiscountRejection };

/** Codes are compared upper-cased, which is what makes them case-insensitive. */
export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Rupiah taken off `basePriceIdr`.
 *
 * Rounded DOWN so a percentage never charges a rupiah more than the stated
 * discount, and clamped to the base price so a fixed code larger than the
 * plan can only ever make it free — never negative, which would turn a
 * discount into a payout.
 */
export function discountAmount(
  code: Pick<DiscountCodeFacts, "type" | "value" | "maxDiscountIdr">,
  basePriceIdr: number,
): number {
  const raw =
    code.type === "PERCENTAGE"
      ? Math.floor((basePriceIdr * code.value) / 100)
      : code.value;
  const capped =
    code.type === "PERCENTAGE" && code.maxDiscountIdr !== null
      ? Math.min(raw, code.maxDiscountIdr)
      : raw;
  return Math.max(0, Math.min(capped, basePriceIdr));
}

/**
 * Full eligibility check plus the resulting prices.
 *
 * Order matters only for which message the agent sees; each rule is
 * independent. Quota checks come last because they are the ones that can
 * change between this preview and the purchase, and re-checking them at
 * purchase time is what actually enforces them.
 */
export function evaluateDiscount(input: {
  code: DiscountCodeFacts | null;
  basePriceIdr: number;
  planId: string;
  purchaseKind: PurchaseKind;
  usage: DiscountUsage;
  now: Date;
}): DiscountEvaluation {
  const { code, basePriceIdr, planId, purchaseKind, usage, now } = input;

  if (!code) return { ok: false, reason: "NOT_FOUND" };
  if (!code.isActive) return { ok: false, reason: "INACTIVE" };
  if (code.startsAt && now < code.startsAt) {
    return { ok: false, reason: "NOT_STARTED" };
  }
  if (code.endsAt && now > code.endsAt) {
    return { ok: false, reason: "EXPIRED" };
  }
  if (code.planId !== null && code.planId !== planId) {
    return { ok: false, reason: "WRONG_PLAN" };
  }
  if (code.appliesTo !== "BOTH" && code.appliesTo !== purchaseKind) {
    return { ok: false, reason: "WRONG_PURCHASE_KIND" };
  }
  if (
    code.maxRedemptions !== null &&
    usage.totalRedemptions >= code.maxRedemptions
  ) {
    return { ok: false, reason: "GLOBAL_QUOTA_REACHED" };
  }
  if (code.maxPerAgent !== null && usage.agentRedemptions >= code.maxPerAgent) {
    return { ok: false, reason: "AGENT_QUOTA_REACHED" };
  }

  const discountIdr = discountAmount(code, basePriceIdr);
  return {
    ok: true,
    breakdown: {
      basePriceIdr,
      discountIdr,
      priceAfterDiscountIdr: basePriceIdr - discountIdr,
    },
  };
}

/**
 * What the agent actually transfers.
 *
 * The unique code is added AFTER the discount, never discounted itself — it
 * is the identifier that matches a bank transfer to a payment, so changing
 * it would break reconciliation for the sake of a few rupiah.
 */
export function transferTotal(
  priceAfterDiscountIdr: number,
  uniqueCode: number,
): number {
  return priceAfterDiscountIdr + uniqueCode;
}
