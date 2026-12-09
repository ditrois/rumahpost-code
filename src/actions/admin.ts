"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { computeActivation } from "@/lib/billing";
import { db } from "@/lib/db";
import { reconcileForAgent } from "@/lib/property-sync/reconcile";
import {
  paymentApproved as paymentApprovedEmail,
  paymentRejected as paymentRejectedEmail,
} from "@/lib/emails";
import { sendEmail } from "@/lib/mailer";
import { safeAction } from "@/lib/safe-action";

export type AdminActionResult = { ok: true } | { ok: false; error: string };

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";

type AdminCheck = { ok: true; adminId: string } | { ok: false; error: string };

async function requireAdmin(): Promise<AdminCheck> {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Anda tidak memiliki akses untuk aksi ini." };
  }
  return { ok: true, adminId: session.user.id };
}

function auditData(
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  meta?: Prisma.InputJsonValue,
) {
  return { actorId, action, entityType, entityId, meta };
}

/**
 * Approves an UNDER_REVIEW payment: payment → APPROVED, subscription →
 * ACTIVE with computeActivation (renewals extend the current active sub) and
 * an audit row — all in one transaction. The guarded updateMany makes
 * double-approval impossible even under concurrent clicks.
 */
async function approvePaymentInner(
  paymentId: string,
): Promise<AdminActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: {
      subscription: { include: { plan: true } },
      agent: { select: { name: true, email: true } },
    },
  });
  if (!payment) return { ok: false, error: "Pembayaran tidak ditemukan." };
  if (payment.status !== "UNDER_REVIEW") {
    return { ok: false, error: "Pembayaran ini sudah diproses." };
  }
  if (payment.subscription.status !== "PENDING_PAYMENT") {
    return {
      ok: false,
      error: "Langganan ini sudah tidak menunggu pembayaran.",
    };
  }

  const now = new Date();
  const approved = await db.$transaction(async (tx) => {
    // Atomic status guard: a concurrent approval loses this race.
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: "UNDER_REVIEW" },
      data: {
        status: "APPROVED",
        reviewedById: admin.adminId,
        reviewedAt: now,
      },
    });
    if (count === 0) return null;

    const currentActive = await tx.subscription.findFirst({
      where: {
        agentId: payment.agentId,
        status: "ACTIVE",
        endsAt: { gt: now },
      },
      orderBy: { endsAt: "desc" },
      select: { endsAt: true },
    });
    const { startsAt, endsAt } = computeActivation(
      now,
      currentActive?.endsAt ?? null,
      payment.subscription.plan.durationDays,
    );
    await tx.subscription.update({
      where: { id: payment.subscriptionId },
      data: { status: "ACTIVE", startsAt, endsAt },
    });
    await tx.auditLog.create({
      data: auditData(admin.adminId, "payment.approve", "Payment", paymentId, {
        subscriptionId: payment.subscriptionId,
        agentId: payment.agentId,
        amountIdr: payment.amountIdr,
        endsAt: endsAt.toISOString(),
      }),
    });
    return { endsAt };
  });
  if (!approved) return { ok: false, error: "Pembayaran ini sudah diproses." };

  // An upgrade should fill its new slots now, not whenever property next
  // pushes. Errors are swallowed inside — a sync problem must never fail an
  // activation the agent has already paid for.
  await reconcileForAgent(payment.agentId);

  await sendEmail({
    to: payment.agent.email,
    ...paymentApprovedEmail(
      payment.agent.name,
      payment.subscription.plan.name,
      approved.endsAt,
    ),
  });

  revalidatePath("/admin/pembayaran");
  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const approvePayment = safeAction(
  "action.admin.approve_payment",
  approvePaymentInner,
);

const rejectReasonSchema = z
  .string()
  .trim()
  .min(3, "Alasan penolakan wajib diisi.")
  .max(500, "Alasan penolakan terlalu panjang (maks. 500 karakter).");

/**
 * Rejects an UNDER_REVIEW payment with a required reason. The subscription
 * stays PENDING_PAYMENT so the agent can re-upload proof on the same row.
 * The guarded updateMany makes rejecting an already-processed payment
 * impossible even under concurrent approve/reject clicks.
 */
async function rejectPaymentInner(
  paymentId: string,
  reason: string,
): Promise<AdminActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const parsedReason = rejectReasonSchema.safeParse(reason);
  if (!parsedReason.success) {
    return {
      ok: false,
      error: parsedReason.error.issues[0]?.message ?? GENERIC_ERROR,
    };
  }

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: { agent: { select: { name: true, email: true } } },
  });
  if (!payment) return { ok: false, error: "Pembayaran tidak ditemukan." };
  if (payment.status !== "UNDER_REVIEW") {
    return { ok: false, error: "Pembayaran ini sudah diproses." };
  }

  const rejected = await db.$transaction(async (tx) => {
    // Atomic status guard: a concurrent approve/reject loses this race.
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: "UNDER_REVIEW" },
      data: {
        status: "REJECTED",
        rejectionReason: parsedReason.data,
        reviewedById: admin.adminId,
        reviewedAt: new Date(),
      },
    });
    if (count === 0) return false;

    await tx.auditLog.create({
      data: auditData(admin.adminId, "payment.reject", "Payment", paymentId, {
        agentId: payment.agentId,
        reason: parsedReason.data,
      }),
    });
    return true;
  });
  if (!rejected) return { ok: false, error: "Pembayaran ini sudah diproses." };

  await sendEmail({
    to: payment.agent.email,
    ...paymentRejectedEmail(payment.agent.name, parsedReason.data),
  });

  revalidatePath("/admin/pembayaran");
  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const rejectPayment = safeAction(
  "action.admin.reject_payment",
  rejectPaymentInner,
);

const APP_SETTING_KEYS = [
  "bank_name",
  "bank_account_number",
  "bank_account_holder",
  "qris_image_url",
  // Autopost kill switch ("true"/"false") — enqueue and the job worker both
  // read it; "false" stops all social posting until flipped back.
  "autopost_enabled",
] as const;

const appSettingsSchema = z.partialRecord(
  z.enum(APP_SETTING_KEYS),
  z.string().trim(),
);

/** Upserts the payment-instruction settings shown to agents. */
async function updateAppSettingsInner(
  entries: Partial<Record<(typeof APP_SETTING_KEYS)[number], string>>,
): Promise<AdminActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const parsed = appSettingsSchema.safeParse(entries);
  if (!parsed.success) return { ok: false, error: GENERIC_ERROR };

  await db.$transaction(async (tx) => {
    for (const [key, value] of Object.entries(parsed.data)) {
      await tx.appSetting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      });
    }
    await tx.auditLog.create({
      data: auditData(admin.adminId, "settings.update", "AppSetting", "app", {
        keys: Object.keys(parsed.data),
      }),
    });
  });

  revalidatePath("/admin/pengaturan");
  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const updateAppSettings = safeAction(
  "action.admin.update_app_settings",
  updateAppSettingsInner,
);

const updatePlanSchema = z.object({
  name: z.string().trim().min(1, "Nama paket wajib diisi."),
  priceIdr: z.number().int().min(0, "Harga tidak valid."),
  maxActiveListings: z.number().int().min(1, "Kuota iklan tidak valid."),
  maxChannels: z.number().int().min(1, "Kuota channel tidak valid."),
  postsPerDay: z.number().int().min(1, "Posting per hari tidak valid."),
  isActive: z.boolean(),
});

export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;

/** Edits a plan's display/pricing fields. Existing subscriptions keep their term. */
async function updatePlanInner(
  planId: string,
  input: UpdatePlanInput,
): Promise<AdminActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const parsed = updatePlanSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }

  const plan = await db.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!plan) return { ok: false, error: "Paket tidak ditemukan." };

  await db.$transaction(async (tx) => {
    await tx.subscriptionPlan.update({ where: { id: planId }, data: parsed.data });
    await tx.auditLog.create({
      data: auditData(admin.adminId, "plan.update", "SubscriptionPlan", planId, {
        ...parsed.data,
      }),
    });
  });

  revalidatePath("/admin/pengaturan");
  revalidatePath("/dashboard/langganan");
  return { ok: true };
}

export const updatePlan = safeAction("action.admin.update_plan", updatePlanInner);

/**
 * Suspends/unsuspends an agent. Suspended agents cannot sign in (credentials
 * and Google are both rejected), and any EXISTING session is neutralized on
 * its next action: requireAgent (src/lib/agent-guard.ts) re-checks
 * User.suspendedAt on every agent server action, and the autopost worker
 * fails jobs of suspended agents.
 */
async function setAgentSuspendedInner(
  userId: string,
  suspended: boolean,
): Promise<AdminActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (!user || user.role !== "AGENT") {
    return { ok: false, error: "Agen tidak ditemukan." };
  }

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { suspendedAt: suspended ? new Date() : null },
    });
    await tx.auditLog.create({
      data: auditData(
        admin.adminId,
        suspended ? "agent.suspend" : "agent.unsuspend",
        "User",
        userId,
      ),
    });
  });

  revalidatePath("/admin/agen");
  return { ok: true };
}

export const setAgentSuspended = safeAction(
  "action.admin.set_agent_suspended",
  setAgentSuspendedInner,
);

/** Moderation: takes a PUBLISHED listing off the public site (→ ARCHIVED). */
async function adminUnpublishListingInner(
  listingId: string,
): Promise<AdminActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const listing = await db.listing.findUnique({
    where: { id: listingId },
    select: { status: true, slug: true },
  });
  if (!listing) return { ok: false, error: "Iklan tidak ditemukan." };
  if (listing.status !== "PUBLISHED") {
    return { ok: false, error: "Hanya iklan terbit yang dapat diturunkan." };
  }

  await db.$transaction(async (tx) => {
    await tx.listing.update({
      where: { id: listingId },
      data: { status: "ARCHIVED" },
    });
    await tx.auditLog.create({
      data: auditData(admin.adminId, "listing.unpublish", "Listing", listingId),
    });
  });

  revalidatePath("/admin/iklan");
  revalidatePath("/");
  revalidatePath(`/properti/${listing.slug}`);
  return { ok: true };
}

export const adminUnpublishListing = safeAction(
  "action.admin.unpublish_listing",
  adminUnpublishListingInner,
);
