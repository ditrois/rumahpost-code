"use server";

import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { deliveryBaseUrl, destroyAssetByUrl } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { safeAction } from "@/lib/safe-action";
import { downloadToFile } from "@/lib/video/download";
import { isPlayableAudio } from "@/lib/video/probe";

export type AudioActionResult = { ok: true } | { ok: false; error: string };

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";

type AdminCheck = { ok: true; adminId: string } | { ok: false; error: string };

// Same shape as the private requireAdmin in src/actions/admin.ts — kept
// local rather than shared since neither file exports one today.
async function requireAdmin(): Promise<AdminCheck> {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Anda tidak memiliki akses untuk aksi ini." };
  }
  return { ok: true, adminId: session.user.id };
}

/**
 * Server-side fetch target, so it must be pinned to wherever we actually
 * serve Cloudinary media from — not just "any https URL" — matching the
 * precedent at src/lib/validators/listing.ts's listingPhotoSchema. Compared
 * against deliveryBaseUrl() rather than a hard-coded "res.cloudinary.com" so
 * local demo mode (CLOUDINARY_DELIVERY_BASE_URL pointed at
 * /api/cloudinary-mock) keeps working; unset = the real Cloudinary CDN host.
 * The try/catch guards a case listing.ts's own refine doesn't: .refine()
 * still runs after a failed .url() check, and new URL() throws (rather than
 * returning false) on a non-URL string.
 */
function isAllowedAudioHost(value: string): boolean {
  try {
    return new URL(value).hostname === new URL(deliveryBaseUrl()).hostname;
  } catch {
    return false;
  }
}

const createAudioSchema = z.object({
  name: z.string().trim().min(1, "Nama trek wajib diisi.").max(120),
  category: z.string().trim().min(1, "Kategori wajib diisi.").max(60),
  fileUrl: z
    .string()
    .url("URL berkas tidak valid.")
    .refine(isAllowedAudioHost, {
      message: "URL berkas audio harus berasal dari Cloudinary.",
    }),
});

export type CreateAudioInput = z.input<typeof createAudioSchema>;

/**
 * Saves a new library track. The file was already uploaded to Cloudinary by
 * the browser (signed via /api/uploads/sign); this re-downloads it and
 * validates it with ffprobe BEFORE writing the row. Without this a corrupt
 * or silent MP3 only surfaces ~90s into some agent's reel render, not here.
 */
async function createAudioInner(
  input: CreateAudioInput,
): Promise<AudioActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const parsed = createAudioSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? GENERIC_ERROR,
    };
  }

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "audio-upload-"));
  try {
    const destination = path.join(tmpDir, "track");
    try {
      await downloadToFile(parsed.data.fileUrl, destination);
    } catch {
      return {
        ok: false,
        error: "Gagal mengunduh berkas audio untuk validasi.",
      };
    }
    if (!(await isPlayableAudio(destination))) {
      return { ok: false, error: "Berkas audio tidak valid atau rusak." };
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }

  await db.$transaction(async (tx) => {
    const audio = await tx.audio.create({
      data: {
        name: parsed.data.name,
        category: parsed.data.category,
        fileUrl: parsed.data.fileUrl,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: admin.adminId,
        action: "audio.create",
        entityType: "Audio",
        entityId: audio.id,
        meta: { name: audio.name, category: audio.category },
      },
    });
  });

  revalidatePath("/admin/audio");
  return { ok: true };
}

export const createAudio = safeAction("action.audio.create", createAudioInner);

/** Activates/deactivates a track. Inactive tracks are never picked for BGM. */
async function toggleAudioInner(
  audioId: string,
  isActive: boolean,
): Promise<AudioActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const audio = await db.audio.findUnique({ where: { id: audioId } });
  if (!audio) return { ok: false, error: "Trek tidak ditemukan." };

  await db.$transaction(async (tx) => {
    await tx.audio.update({ where: { id: audioId }, data: { isActive } });
    await tx.auditLog.create({
      data: {
        actorId: admin.adminId,
        action: isActive ? "audio.activate" : "audio.deactivate",
        entityType: "Audio",
        entityId: audioId,
      },
    });
  });

  revalidatePath("/admin/audio");
  return { ok: true };
}

export const toggleAudio = safeAction("action.audio.toggle", toggleAudioInner);

/**
 * Removes a track from the library entirely, including its Cloudinary
 * asset. Audio is uploaded under the `video` resource type (see
 * audio-upload-form.tsx), so it is destroyed the same way.
 *
 * The destroy is best-effort and must never block the row deletion: an
 * orphaned Cloudinary file is far less bad than a track the admin cannot
 * remove. Cloudinary being down, the asset already gone, or the public_id
 * derivation failing (see `publicIdFromDeliveryUrl`) all just get logged.
 */
async function deleteAudioInner(audioId: string): Promise<AudioActionResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;

  const audio = await db.audio.findUnique({ where: { id: audioId } });
  if (!audio) return { ok: false, error: "Trek tidak ditemukan." };

  try {
    await destroyAssetByUrl(audio.fileUrl, "video");
  } catch (error) {
    logger.warn("audio.delete.cloudinary_destroy_failed", {
      audioId,
      fileUrl: audio.fileUrl,
      error,
    });
  }

  await db.$transaction(async (tx) => {
    await tx.audio.delete({ where: { id: audioId } });
    await tx.auditLog.create({
      data: {
        actorId: admin.adminId,
        action: "audio.delete",
        entityType: "Audio",
        entityId: audioId,
        meta: { name: audio.name },
      },
    });
  });

  revalidatePath("/admin/audio");
  return { ok: true };
}

export const deleteAudio = safeAction("action.audio.delete", deleteAudioInner);
