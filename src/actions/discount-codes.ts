"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { normalizeCode } from "@/lib/billing-discount";
import { db } from "@/lib/db";
import { safeAction } from "@/lib/safe-action";

// Admin CRUD for discount codes. Pricing and eligibility live in
// billing-discount.ts (pure) and discount-codes.ts (database); this file is
// only the authenticated write surface.
//
// NOTE: do not re-export types from this file (`export type { X }`). Next's
// "use server" transform builds its runtime export list from every export
// name, so a re-exported type becomes a registerServerReference call against
// a binding type erasure already removed — the module then throws on first
// evaluation while typecheck, lint and build all pass.

export type DiscountAdminResult = { ok: true } | { ok: false; error: string };

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";

type AdminCheck = { ok: true; adminId: string } | { ok: false; error: string };

// Same shape as the private requireAdmin in src/actions/audio.ts — kept
// local rather than shared since neither file exports one today.
async function requireAdmin(): Promise<AdminCheck> {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Anda tidak memiliki akses untuk aksi ini." };
  }
  return { ok: true, adminId: session.user.id };
}

/** Empty string from a form field means "not set", not zero. */
const optionalPositiveInt = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : Number(value)))
  .refine(
    (value) => value === null || (Number.isInteger(value) && value > 0),
    "Harus berupa angka bulat lebih dari 0.",
  );

const optionalDate = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : new Date(value)))
  .refine(
    (value) => value === null || !Number.isNaN(value.getTime()),
    "Tanggal tidak valid.",
  );

const discountCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3, "Kode minimal 3 karakter.")
      .max(32, "Kode maksimal 32 karakter.")
      .regex(/^[A-Za-z0-9-]+$/, "Kode hanya boleh huruf, angka, dan tanda minus."),
    name: z.string().trim().min(1, "Nama wajib diisi.").max(120),
    type: z.enum(["PERCENTAGE", "FIXED"]),
    value: z.coerce.number().int().positive("Nilai diskon harus lebih dari 0."),
    maxDiscountIdr: optionalPositiveInt,
    planId: z.string().trim().transform((value) => (value === "" ? null : value)),
    appliesTo: z.enum(["NEW", "RENEWAL", "BOTH"]),
    startsAt: optionalDate,
    endsAt: optionalDate,
    maxRedemptions: optionalPositiveInt,
    maxPerAgent: optionalPositiveInt,
    isActive: z.boolean(),
  })
  .refine(
    (data) => data.type !== "PERCENTAGE" || data.value <= 100,
    { message: "Diskon persentase maksimal 100%.", path: ["value"] },
  )
  .refine(
    (data) => !data.startsAt || !data.endsAt || data.startsAt <= data.endsAt,
    { message: "Tanggal mulai harus sebelum tanggal berakhir.", path: ["endsAt"] },
  );

export type DiscountCodeInput = z.input<typeof discountCodeSchema>;

async function saveDiscountCodeInner(
  input: DiscountCodeInput,
  id?: string | null,
): Promise<DiscountAdminResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const parsed = discountCodeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }
  const data = { ...parsed.data, code: normalizeCode(parsed.data.code) };

  // A plan must exist, or the code silently applies to nothing.
  if (data.planId) {
    const plan = await db.subscriptionPlan.findUnique({
      where: { id: data.planId },
      select: { id: true },
    });
    if (!plan) return { ok: false, error: "Paket tidak ditemukan." };
  }

  const clash = await db.discountCode.findFirst({
    where: { code: data.code, ...(id ? { id: { not: id } } : {}) },
    select: { id: true },
  });
  if (clash) return { ok: false, error: "Kode diskon sudah digunakan." };

  const saved = id
    ? await db.discountCode.update({ where: { id }, data })
    : await db.discountCode.create({ data });

  await db.auditLog.create({
    data: {
      actorId: admin.adminId,
      action: id ? "discount_code.update" : "discount_code.create",
      entityType: "DiscountCode",
      entityId: saved.id,
    },
  });

  revalidatePath("/admin/diskon");
  return { ok: true };
}

export const saveDiscountCode = safeAction(
  "action.discount_code.save",
  saveDiscountCodeInner,
);

async function setDiscountCodeActiveInner(
  id: string,
  isActive: boolean,
): Promise<DiscountAdminResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  // Disabled rather than deleted: redemptions reference the code, and a
  // deleted code would take the history of what agents actually redeemed
  // with it.
  await db.discountCode.update({ where: { id }, data: { isActive } });
  await db.auditLog.create({
    data: {
      actorId: admin.adminId,
      action: isActive ? "discount_code.enable" : "discount_code.disable",
      entityType: "DiscountCode",
      entityId: id,
    },
  });

  revalidatePath("/admin/diskon");
  return { ok: true };
}

export const setDiscountCodeActive = safeAction(
  "action.discount_code.set_active",
  setDiscountCodeActiveInner,
);
