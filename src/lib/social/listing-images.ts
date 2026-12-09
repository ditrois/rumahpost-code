import type { ImageOverlayTemplate } from "@prisma/client";

import { cloudinary } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { formatRupiahShort, listingPriceSuffix } from "@/lib/format";
import { cityDisplayName } from "@/lib/listing-display";
import { composeOverlayImage } from "@/lib/image/listing-overlay";
import { downloadToBuffer } from "@/lib/social/download-image";

// Turns a listing's photos into overlay-burned COPIES for an image post.
//
// Only reached for templates other than NONE — an overlay-free image post
// sends the original Cloudinary URLs straight through and never comes here,
// so the "original photos are never modified" rule holds by construction.
//
// Every copy is uploaded under listing-images/ (never over the source
// asset), and the public id of each comes back with its URL. The caller MUST
// record those ids: they are the only way the reclamation pass can ever find
// these assets again, and without them the bucket grows forever.

const OVERLAY_FOLDER = "listing-images";

export interface RenderListingImagesInput {
  photoUrls: string[];
  template: ImageOverlayTemplate;
  agentId: string;
  listing: {
    title: string;
    priceIdr: bigint | number;
    priceUnit: string;
    purpose: "JUAL" | "SEWA";
    rentPeriod: "PER_BULAN" | "PER_TAHUN" | null;
    landAreaM2: number | null;
    buildingAreaM2: number | null;
    bedrooms: number | null;
    bathrooms: number | null;
    district: { name: string } | null;
    city: { name: string };
  };
}

/** "LT 120 m² | LB 90 m² | 3 KT" — null when nothing is known. */
function specsText(listing: RenderListingImagesInput["listing"]): string | null {
  const parts: string[] = [];
  if (listing.landAreaM2) parts.push(`LT ${listing.landAreaM2} m²`);
  if (listing.buildingAreaM2) parts.push(`LB ${listing.buildingAreaM2} m²`);
  if (listing.bedrooms) parts.push(`${listing.bedrooms} KT`);
  if (listing.bathrooms) parts.push(`${listing.bathrooms} KM`);
  return parts.length > 0 ? parts.join(" | ") : null;
}

function locationText(listing: RenderListingImagesInput["listing"]): string {
  const city = cityDisplayName(listing.city.name);
  return listing.district ? `${listing.district.name}, ${city}` : city;
}

/**
 * Composites the overlay onto each photo and uploads the copies.
 *
 * Throws if ANY photo fails: the caller treats a group's media as
 * all-or-nothing, and a carousel silently missing half its photos is worse
 * than the group failing loudly while the other platforms still post.
 */
export interface RenderedImage {
  url: string;
  /** Record this — see the note above. */
  publicId: string;
}

export async function renderListingImages(
  input: RenderListingImagesInput,
): Promise<RenderedImage[]> {
  // E2E stub, mirroring the video path: Playwright runs must not decode
  // images or reach Cloudinary.
  if (process.env.E2E_FAKE_RENDER === "1") {
    return input.photoUrls.map((_, index) => ({
      url: `https://res.cloudinary.com/e2e/image/upload/fake-overlay-${index}.jpg`,
      publicId: `e2e/fake-overlay-${index}`,
    }));
  }

  const [config, profile] = await Promise.all([
    db.agentPostingConfig.findUnique({
      where: { agentId: input.agentId },
      select: { hidePrice: true, watermarkText: true },
    }),
    db.agentProfile.findUnique({
      where: { userId: input.agentId },
      select: { whatsappPhone: true },
    }),
  ]);

  const { listing } = input;
  const overlay = {
    title: listing.title,
    // Same rule as the reel overlay: hide-price replaces the number with a
    // call to action rather than omitting the line.
    priceText: config?.hidePrice
      ? null
      : `${formatRupiahShort(listing.priceIdr)}${listingPriceSuffix(
          listing.priceUnit,
          listing.purpose,
          listing.rentPeriod,
        )}`,
    locationText: locationText(listing),
    specsText: specsText(listing),
    whatsappNumber: profile?.whatsappPhone ?? null,
    watermark: config?.watermarkText ?? null,
  };

  const rendered: RenderedImage[] = [];
  for (const photoUrl of input.photoUrls) {
    const source = await downloadToBuffer(photoUrl);
    const composed = await composeOverlayImage(source, input.template, overlay);
    const result = await cloudinary.uploader.upload(
      `data:image/jpeg;base64,${composed.toString("base64")}`,
      { folder: `${OVERLAY_FOLDER}/${input.agentId}`, resource_type: "image" },
    );
    rendered.push({ url: result.secure_url, publicId: result.public_id });
  }
  return rendered;
}
