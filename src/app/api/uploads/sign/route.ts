import { z } from "zod";

import { auth } from "@/lib/auth";
import { signUploadParams } from "@/lib/cloudinary";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";

// Only listing photo, payment proof, and admin audio-library folders may be
// signed; segments keep a sane charset.
const bodySchema = z.object({
  folder: z
    .string()
    .regex(
      /^(?:listings|payment-proofs|audio)\/[\w-]+(?:\/[\w-]+)*$/,
      "Folder harus berawalan listings/, payment-proofs/, atau audio/",
    ),
});

/** Signs Cloudinary direct-upload params for any signed-in user. */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    enforceRateLimit("uploads-sign", session.user.id, {
      limit: 30,
      windowMs: 60_000,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return Response.json({ error: error.message }, { status: 429 });
    }
    throw error;
  }

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      {
        error:
          "Folder tidak valid (harus berawalan listings/, payment-proofs/, atau audio/)",
      },
      { status: 400 },
    );
  }

  // Payment proofs are private per agent: only the caller's own folder may
  // be signed, so no one can upload into (or shape) another agent's folder.
  if (
    parsed.data.folder.startsWith("payment-proofs/") &&
    parsed.data.folder !== `payment-proofs/${session.user.id}`
  ) {
    return Response.json(
      { error: "Folder bukti pembayaran tidak sesuai dengan akun Anda" },
      { status: 403 },
    );
  }

  // The audio library is admin-only: no agent may sign an upload into it.
  if (parsed.data.folder.startsWith("audio/") && session.user.role !== "ADMIN") {
    return Response.json(
      { error: "Folder audio hanya untuk admin" },
      { status: 403 },
    );
  }

  const params = signUploadParams({
    folder: parsed.data.folder,
    timestamp: Math.floor(Date.now() / 1000),
  });
  return Response.json(params);
}
