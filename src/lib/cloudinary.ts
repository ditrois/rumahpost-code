import { v2 as cloudinary } from "cloudinary";

// Server-only. Photos upload directly from the browser to Cloudinary using
// params signed here; the configured instance backs future API calls
// (e.g. deleting assets). The pure helpers below read env at call time so
// they stay testable without network or module-load env.

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
  // Local demo mode: reroutes SDK uploads (e.g. listing videos) to the
  // dev mock (/api/cloudinary-mock). Unset = real https://api.cloudinary.com.
  upload_prefix: process.env.NEXT_PUBLIC_CLOUDINARY_BASE_URL || undefined,
});

export { cloudinary };

export interface SignedUploadParams {
  signature: string;
  timestamp: number;
  apiKey: string;
  cloudName: string;
  folder: string;
  /** Present (and signed) for private assets — the client must forward it. */
  type?: "authenticated";
}

/** Payment proofs are private: uploaded and delivered as `authenticated`. */
function isPrivateFolder(folder: string): boolean {
  return folder.startsWith("payment-proofs/");
}

/**
 * Signs direct-upload params with the Cloudinary SDK. Payment-proof folders
 * get `type: "authenticated"` (no public delivery URL; see signedProofUrl).
 * `secret` is injectable for tests; it defaults to CLOUDINARY_API_SECRET.
 */
export function signUploadParams(
  { folder, timestamp }: { folder: string; timestamp: number },
  secret: string = requireEnv("CLOUDINARY_API_SECRET"),
): SignedUploadParams {
  const type = isPrivateFolder(folder) ? ("authenticated" as const) : undefined;
  const signature = cloudinary.utils.api_sign_request(
    { folder, timestamp, ...(type ? { type } : {}) },
    secret,
  );
  return {
    signature,
    timestamp,
    apiKey: requireEnv("CLOUDINARY_API_KEY"),
    cloudName: requireEnv("CLOUDINARY_CLOUD_NAME"),
    folder,
    ...(type ? { type } : {}),
  };
}

/**
 * Signed delivery URL for an `authenticated` payment proof: Cloudinary only
 * serves the asset when the `s--…--` signature component matches, so knowing
 * the publicId is not enough — only pages we render (admin review) can show
 * it. Credentials are passed per call so env changes/tests never depend on
 * module-load config.
 */
export function signedProofUrl(publicId: string): string {
  const url = cloudinary.url(publicId, {
    type: "authenticated",
    sign_url: true,
    secure: true,
    cloud_name: requireEnv("CLOUDINARY_CLOUD_NAME"),
    api_secret: requireEnv("CLOUDINARY_API_SECRET"),
  });
  // The s--…-- signature only covers the path, so swapping the host for the
  // local demo mock keeps the URL shape (the mock ignores the signature).
  return url.replace(DEFAULT_DELIVERY_BASE_URL, deliveryBaseUrl());
}

const TRANSFORM_PRESETS = {
  /** Listing card thumbnail. */
  card: "c_fill,w_600,h_450,g_auto,f_auto,q_auto",
  /** Detail-page gallery image. */
  gallery: "c_fit,w_1600,h_1200,f_auto,q_auto",
  /** Social media post image (4:5 portrait). */
  social: "c_fill,w_1080,h_1350,g_auto",
} as const;

export type ListingImagePreset = keyof typeof TRANSFORM_PRESETS;

/** Builds a Cloudinary delivery URL for a listing photo with a named preset. */
export function listingImageUrl(
  publicId: string,
  preset: ListingImagePreset,
): string {
  const cloudName = requireEnv("CLOUDINARY_CLOUD_NAME");
  // Keep folder separators meaningful to Cloudinary while escaping user-controlled
  // characters in each public ID segment (spaces, ?, #, etc.).
  const encodedPublicId = publicId.split("/").map(encodeURIComponent).join("/");
  return `${deliveryBaseUrl()}/${cloudName}/image/upload/${TRANSFORM_PRESETS[preset]}/${encodedPublicId}`;
}

const DEFAULT_DELIVERY_BASE_URL = "https://res.cloudinary.com";

/**
 * Delivery host for built URLs, read at call time. Overridable for the local
 * demo mode (point it at /api/cloudinary-mock); unset = real Cloudinary CDN.
 * Exported so callers that need to pin an incoming URL to "wherever we
 * actually serve Cloudinary media from" (e.g. the audio upload schema) can
 * validate against the same value this module already builds delivery URLs
 * with, rather than hard-coding res.cloudinary.com and breaking demo mode.
 */
export function deliveryBaseUrl(): string {
  return (
    process.env.CLOUDINARY_DELIVERY_BASE_URL ||
    process.env.NEXT_PUBLIC_CLOUDINARY_DELIVERY_BASE_URL ||
    DEFAULT_DELIVERY_BASE_URL
  );
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

/**
 * Derives the Cloudinary public_id from one of this module's own delivery
 * URLs: `<base>/<cloud>/<resourceType>/<upload|authenticated>/[transform,]/
 * [s--sig--/][v<version>/]<publicId>.<ext>`. That shape is Cloudinary's
 * documented delivery URL layout and is exactly what the local dev mock
 * parses on the way in (see the GET handler in
 * `src/app/api/cloudinary-mock/[...path]/route.ts`) — the real CDN and the
 * mock serve identical URL shapes.
 *
 * We only ever get here because `Audio` stores `fileUrl`, not a public_id
 * (see issue #30) — this is a best-effort reversal, not a guarantee. A
 * public_id containing a literal "." would be truncated at the last dot,
 * and it silently breaks if Cloudinary ever changes this URL shape. Storing
 * the public_id at upload time (as listing photos already do — see
 * `cloudinaryPublicId` in the listing photo uploader) is the robust fix;
 * this derivation is a stopgap for the existing `Audio` rows that never
 * captured one. Returns null rather than guessing, so callers can skip a
 * destroy instead of risking deleting the wrong asset.
 */
export function publicIdFromDeliveryUrl(url: string): string | null {
  let segments: string[];
  try {
    segments = new URL(url).pathname.split("/").filter(Boolean);
  } catch {
    return null;
  }

  const deliveryIndex = segments.findIndex(
    (segment) => segment === "upload" || segment === "authenticated",
  );
  if (deliveryIndex === -1) return null;

  const idSegments = segments
    .slice(deliveryIndex + 1)
    .filter(
      (segment) =>
        !segment.includes(",") && // transformation chain, e.g. c_fill,w_600
        !/^s--[\w-]+--$/.test(segment) && // authenticated-delivery signature
        !/^v\d+$/.test(segment), // version
    );
  if (idSegments.length === 0) return null;

  const last = idSegments[idSegments.length - 1]!;
  const dotIndex = last.lastIndexOf(".");
  idSegments[idSegments.length - 1] =
    dotIndex > 0 ? last.slice(0, dotIndex) : last;

  const publicId = idSegments.join("/");
  return publicId || null;
}

/**
 * Destroys a Cloudinary asset by its exact public_id. Prefer this over
 * `destroyAssetByUrl` whenever the id was captured at upload time (e.g.
 * `AutopostJob.videoPublicId`) — URL reversal is a best-effort stopgap for
 * rows that never stored one, not the normal path. Throws if the SDK call
 * fails; callers that must not let a failed destroy block other work (e.g. a
 * batch reclamation pass) are expected to catch this themselves.
 */
export async function destroyAssetById(
  publicId: string,
  resourceType: "image" | "video" | "raw" = "image",
): Promise<void> {
  await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
}

/**
 * Destroys a Cloudinary asset given one of this module's delivery URLs.
 * Throws if the public_id cannot be confidently derived (see
 * `publicIdFromDeliveryUrl`) or if the SDK call itself fails — callers that
 * must not let a failed destroy block other work (e.g. `deleteAudio`, which
 * must still remove the row) are expected to catch this themselves.
 */
export async function destroyAssetByUrl(
  url: string,
  resourceType: "image" | "video" | "raw" = "image",
): Promise<void> {
  const publicId = publicIdFromDeliveryUrl(url);
  if (!publicId) {
    throw new Error(
      `Could not derive a Cloudinary public_id from URL: ${url}`,
    );
  }
  await destroyAssetById(publicId, resourceType);
}
