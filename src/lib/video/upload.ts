import { cloudinary } from "@/lib/cloudinary";

export interface UploadedListingVideo {
  url: string;
  publicId: string;
}

/**
 * Uploads a rendered listing reel MP4 to Cloudinary and returns its public
 * https URL (Zernio downloads the media from there) alongside its
 * `public_id` — callers persist the id (see `AutopostJob.videoPublicId`) so a
 * later reclamation job can delete the asset by id instead of having to
 * reverse-engineer it from the delivery URL.
 *
 * E2E stub: Playwright cannot intercept server-side uploads, so
 * E2E_FAKE_RENDER=1 (set only in the e2e web server env) returns a fake
 * result instantly. The real path is unit-tested with the SDK mocked and
 * exercised against real Cloudinary only in production.
 */
export async function uploadListingVideo(
  filePath: string,
): Promise<UploadedListingVideo> {
  if (process.env.E2E_FAKE_RENDER === "1") {
    return {
      url: "https://res.cloudinary.com/e2e/video/upload/fake-listing-video.mp4",
      publicId: "e2e/fake-listing-video",
    };
  }
  const result = await cloudinary.uploader.upload(filePath, {
    resource_type: "video",
    folder: "listing-videos",
  });
  return { url: result.secure_url, publicId: result.public_id };
}
