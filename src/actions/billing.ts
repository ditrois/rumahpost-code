"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireAgent } from "@/lib/agent-guard";
import { generateUniqueCode } from "@/lib/billing";
import { db } from "@/lib/db";
import { priceSubscription, redeemDiscount } from "@/lib/discount-codes";
import { safeAction } from "@/lib/safe-action";

export type BillingActionResult = { ok: true } | { ok: false; error: string };

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";

/**
 * Starts a subscription purchase: creates a PENDING_PAYMENT subscription and
 * its AWAITING_PROOF payment with amount = plan price + unique code. The
 * stored method is informational only until submitProof sets the real one.
 */
async function choosePlanInner(
  planCode: string,
  discountCode?: string | null,
): Promise<BillingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const plan = await db.subscriptionPlan.findUnique({
    where: { code: planCode },
  });
  if (!plan || !plan.isActive) {
    return { ok: false, error: "Paket tidak ditemukan." };
  }

  const [pendingSubscription, underReviewPayment] = await Promise.all([
    db.subscription.findFirst({
      where: { agentId: agent.agentId, status: "PENDING_PAYMENT" },
      select: { id: true },
    }),
    db.payment.findFirst({
      where: { agentId: agent.agentId, status: "UNDER_REVIEW" },
      select: { id: true },
    }),
  ]);
  if (pendingSubscription || underReviewPayment) {
    return { ok: false, error: "Selesaikan pembayaran sebelumnya" };
  }

  // Recomputed here from the code alone: whatever the browser previewed is
  // never trusted, and the quota it saw may have been taken since.
  const priced = await priceSubscription(agent.agentId, plan, discountCode ?? null);
  if (!priced.ok) return { ok: false, error: priced.error };

  const uniqueCode = generateUniqueCode();
  const subscription = await db.subscription.create({
    data: {
      agentId: agent.agentId,
      planId: plan.id,
      status: "PENDING_PAYMENT",
      payments: {
        create: {
          agentId: agent.agentId,
          // The unique code is added AFTER the discount and never discounted
          // itself — it is what matches a bank transfer to this payment.
          amountIdr: priced.priced.priceAfterDiscountIdr + uniqueCode,
          uniqueCode,
          basePriceIdr: priced.priced.basePriceIdr,
          discountIdr: priced.priced.discountIdr,
          discountCode: priced.priced.discountCode,
          method: "BANK_TRANSFER",
          status: "AWAITING_PROOF",
        },
      },
    },
    select: { payments: { select: { id: true } } },
  });

  if (priced.priced.discountCodeId) {
    await redeemDiscount({
      discountCodeId: priced.priced.discountCodeId,
      agentId: agent.agentId,
      paymentId: subscription.payments[0]!.id,
      discountIdr: priced.priced.discountIdr,
    });
  }

  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const choosePlan = safeAction("action.billing.choose_plan", choosePlanInner);

export type DiscountPreview =
  | {
      ok: true;
      basePriceIdr: number;
      discountIdr: number;
      priceAfterDiscountIdr: number;
      code: string;
    }
  | { ok: false; error: string };

/**
 * Prices a plan with a code WITHOUT starting a purchase, for the "Gunakan"
 * button.
 *
 * Purely a preview: choosePlan recomputes everything from the code itself,
 * so a stale or tampered preview cannot change what is charged. The quota
 * can also be taken between this call and the purchase, which is why the
 * real check happens there.
 */
async function previewDiscountInner(
  planCode: string,
  discountCode: string,
): Promise<DiscountPreview> {
  const agent = await requireAgent();
  if (!agent.ok) return { ok: false, error: agent.error };

  const plan = await db.subscriptionPlan.findUnique({ where: { code: planCode } });
  if (!plan || !plan.isActive) {
    return { ok: false, error: "Paket tidak ditemukan." };
  }

  const priced = await priceSubscription(agent.agentId, plan, discountCode);
  if (!priced.ok) return { ok: false, error: priced.error };
  if (!priced.priced.discountCode) {
    return { ok: false, error: "Masukkan kode diskon terlebih dahulu." };
  }

  return {
    ok: true,
    basePriceIdr: priced.priced.basePriceIdr,
    discountIdr: priced.priced.discountIdr,
    priceAfterDiscountIdr: priced.priced.priceAfterDiscountIdr,
    code: priced.priced.discountCode,
  };
}

export const previewDiscount = safeAction(
  "action.billing.preview_discount",
  previewDiscountInner,
);

const submitProofSchema = z.object({
  // Only proofs uploaded through our signed payment-proofs folder.
  publicId: z
    .string()
    .regex(/^payment-proofs\/[\w-]+(?:\/[\w-]+)*$/, GENERIC_ERROR),
  method: z.enum(["BANK_TRANSFER", "QRIS"], GENERIC_ERROR),
});

/**
 * Attaches the uploaded proof and hands the payment to admin review. Also
 * allows re-submission after a rejection (REJECTED → UNDER_REVIEW).
 */
async function submitProofInner(
  paymentId: string,
  input: { publicId: string; method: "BANK_TRANSFER" | "QRIS" },
): Promise<BillingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const parsed = submitProofSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }
  // Ownership: the proof must live in the agent's OWN folder (the sign route
  // only ever signs payment-proofs/{userId}) — no cross-agent publicIds.
  if (!parsed.data.publicId.startsWith(`payment-proofs/${agent.agentId}/`)) {
    return { ok: false, error: GENERIC_ERROR };
  }

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: {
      agentId: true,
      status: true,
      subscription: { select: { status: true } },
    },
  });
  if (!payment || payment.agentId !== agent.agentId) {
    return { ok: false, error: "Pembayaran tidak ditemukan." };
  }
  if (payment.subscription.status !== "PENDING_PAYMENT") {
    return { ok: false, error: "Langganan ini sudah tidak menunggu pembayaran." };
  }
  if (payment.status !== "AWAITING_PROOF" && payment.status !== "REJECTED") {
    return { ok: false, error: "Bukti pembayaran sudah dikirim." };
  }

  await db.payment.update({
    where: { id: paymentId },
    data: {
      proofPublicId: parsed.data.publicId,
      proofUploadedAt: new Date(),
      method: parsed.data.method,
      status: "UNDER_REVIEW",
      rejectionReason: null,
    },
  });

  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const submitProof = safeAction(
  "action.billing.submit_proof",
  submitProofInner,
);

/**
 * QRIS flow: the agent pays via the displayed QRIS then taps "Saya sudah
 * bayar" — no proof upload. Hands the payment to admin review, who verifies
 * against the unique nominal in the QRIS statement. Also allows re-confirming
 * after a rejection (REJECTED → UNDER_REVIEW).
 */
async function confirmPaidInner(
  paymentId: string,
): Promise<BillingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: {
      agentId: true,
      status: true,
      subscription: { select: { status: true } },
    },
  });
  if (!payment || payment.agentId !== agent.agentId) {
    return { ok: false, error: "Pembayaran tidak ditemukan." };
  }
  if (payment.subscription.status !== "PENDING_PAYMENT") {
    return { ok: false, error: "Langganan ini sudah tidak menunggu pembayaran." };
  }
  if (payment.status !== "AWAITING_PROOF" && payment.status !== "REJECTED") {
    return { ok: false, error: "Konfirmasi pembayaran sudah dikirim." };
  }

  await db.payment.update({
    where: { id: paymentId },
    data: {
      method: "QRIS",
      status: "UNDER_REVIEW",
      proofUploadedAt: new Date(),
      rejectionReason: null,
    },
  });

  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const confirmPaid = safeAction(
  "action.billing.confirm_paid",
  confirmPaidInner,
);

/**
 * Cancels a pending purchase. Only the subscription flips to CANCELLED; its
 * payment row stays as-is for history — every flow (submitProof, admin
 * approval) checks the subscription status, so a cancelled one is inert.
 * Blocked while the payment is UNDER_REVIEW to not race the admin.
 */
async function cancelPendingInner(
  subscriptionId: string,
): Promise<BillingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const subscription = await db.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      agentId: true,
      status: true,
      payments: { select: { status: true } },
    },
  });
  if (!subscription || subscription.agentId !== agent.agentId) {
    return { ok: false, error: "Langganan tidak ditemukan." };
  }
  if (subscription.status !== "PENDING_PAYMENT") {
    return { ok: false, error: "Langganan ini tidak dapat dibatalkan." };
  }
  if (subscription.payments.some((p) => p.status === "UNDER_REVIEW")) {
    return {
      ok: false,
      error: "Pembayaran sedang diverifikasi dan tidak dapat dibatalkan.",
    };
  }

  await db.subscription.update({
    where: { id: subscriptionId },
    data: { status: "CANCELLED" },
  });

  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const cancelPending = safeAction(
  "action.billing.cancel_pending",
  cancelPendingInner,
);
