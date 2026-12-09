import { cloudinary } from "@/lib/cloudinary";
import { MAX_PHOTOS_PER_LISTING, MAX_PHOTO_BYTES } from "@/lib/import-rumah123/limits";
import type { ZipPhotoFile } from "@/lib/import-rumah123/zip";

export interface UploadedPhoto {
  cloudinaryPublicId: string;
  secureUrl: string;
  width: number;
  height: number;
  sortOrder: number;
  isCover: boolean;
}

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** How many of a row's photos upload to Cloudinary at once. */
const UPLOAD_CONCURRENCY = 6;

function contentTypeFor(filename: string): string | null {
  const ext = filename.toLowerCase().split(".").pop();
  return ext ? (CONTENT_TYPE_BY_EXTENSION[ext] ?? null) : null;
}

/**
 * Uploads one row's photo files to Cloudinary (`listings/<agentId>`,
 * `resource_type: "image"`) and returns them in `ListingPhoto` shape, cover
 * first. Mirrors the manual upload path's limits (see limits.ts): unsupported
 * file types and oversized files are silently skipped, and the list is capped
 * at MAX_PHOTOS_PER_LISTING (kept in filename order) rather than failing the
 * row — a folder with too many/odd files still produces a usable listing.
 *
 * The photo whose basename matches `coverBasename` (case-insensitive) is
 * moved to the front and gets `isCover: true`; with no match, the
 * alphabetically-first eligible file is the cover — same "first is cover"
 * convention the manual dashboard photo uploader and listing actions use.
 */
export async function uploadRowPhotos(
  agentId: string,
  files: ZipPhotoFile[],
  coverBasename: string | null,
): Promise<UploadedPhoto[]> {
  const eligible = files
    .filter((f) => contentTypeFor(f.filename) && f.buffer.byteLength > 0 && f.buffer.byteLength <= MAX_PHOTO_BYTES)
    .sort((a, b) => a.filename.localeCompare(b.filename))
    .slice(0, MAX_PHOTOS_PER_LISTING);

  if (eligible.length === 0) return [];

  const coverIndex = coverBasename
    ? eligible.findIndex((f) => f.filename.toLowerCase() === coverBasename.toLowerCase())
    : -1;
  const ordered =
    coverIndex > 0
      ? [eligible[coverIndex]!, ...eligible.filter((_, i) => i !== coverIndex)]
      : eligible;

  // Uploads run a few at a time rather than one after another. A full
  // export part (MAX_ZIP_BYTES, ~11 properties) carries on the order of a
  // hundred photos, and uploading those strictly sequentially takes minutes
  // — long enough to risk the request timing out mid-import, which is a far
  // worse outcome than a slow one because the agent gets no report back.
  // Kept deliberately low: the point is to hide per-request latency, not to
  // flood Cloudinary from every concurrent importing agent at once.
  //
  // Results are written by index, so `ordered`'s cover-first sequence still
  // decides sortOrder/isCover regardless of which upload finishes first.
  const uploaded: UploadedPhoto[] = new Array<UploadedPhoto>(ordered.length);
  let nextIndex = 0;

  async function uploadNext(): Promise<void> {
    for (;;) {
      const index = nextIndex++;
      const file = ordered[index];
      if (!file) return;

      const contentType = contentTypeFor(file.filename)!;
      const dataUri = `data:${contentType};base64,${file.buffer.toString("base64")}`;
      const result = await cloudinary.uploader.upload(dataUri, {
        folder: `listings/${agentId}`,
        resource_type: "image",
      });
      uploaded[index] = {
        cloudinaryPublicId: result.public_id,
        secureUrl: result.secure_url,
        width: result.width ?? 0,
        height: result.height ?? 0,
        sortOrder: index,
        isCover: index === 0,
      };
    }
  }

  // A rejection here propagates and fails this row alone (run-import.ts wraps
  // each row). Photos already uploaded for the row are then orphaned in
  // Cloudinary — true of the sequential version too, and preferable to
  // creating a listing that silently lost some of its photos.
  await Promise.all(
    Array.from({ length: Math.min(UPLOAD_CONCURRENCY, ordered.length) }, uploadNext),
  );
  return uploaded;
}
