import type {
  Certificate,
  ListingPurpose,
  PropertyType,
  RentPeriod,
  SocialPlatform,
} from "@prisma/client";

import { formatRupiahShort, listingPriceSuffix, slugify } from "@/lib/format";
import { cityDisplayName, PROPERTY_TYPE_LABELS } from "@/lib/listing-display";
import { CAPTION_LIMITS } from "@/lib/social/platforms";

// Pure Indonesian caption composer for autopost. No DB, no env — callers
// map a Listing row (plus wilayah names and the public URL) into
// CaptionListing and precompute one caption per connected platform.

export interface CaptionListing {
  title: string;
  purpose: ListingPurpose;
  rentPeriod: RentPeriod | null;
  propertyType: PropertyType;
  bedrooms: number | null;
  bathrooms: number | null;
  landAreaM2: number | null;
  buildingAreaM2: number | null;
  certificate: Certificate | null;
  priceIdr: number | bigint;
  priceUnit: string;
  districtName: string | null;
  cityName: string;
  provinceName: string;
  description: string;
}

const PURPOSE_CAPTION_LABELS: Record<ListingPurpose, string> = {
  JUAL: "Dijual",
  SEWA: "Disewakan",
};

/** Short certificate labels; LAINNYA carries no information — omitted. */
const CERTIFICATE_CAPTION_LABELS: Partial<Record<Certificate, string>> = {
  SHM: "SHM",
  HGB: "HGB",
  HP: "HP",
  GIRIK: "Girik",
};

const DESCRIPTION_EXCERPT_MAX = 200;
const ELLIPSIS = "…";

/**
 * TikTok compliance settings required by Zernio for direct-post. Constant by
 * design: every autopost is a public listing video, comments stay open, and
 * the agent consented to autoposting by connecting the channel.
 */
const TIKTOK_SETTINGS = {
  privacy_level: "PUBLIC_TO_EVERYONE",
  allow_comment: true,
  content_preview_confirmed: true,
  express_consent_given: true,
} as const;

export function tiktokSettings(): Record<string, unknown> {
  return { ...TIKTOK_SETTINGS };
}

/** "3 KT / 2 KM", "3 KT", "2 KM" or null. TANAH never has rooms. */
function roomsSegment(listing: CaptionListing): string | null {
  if (listing.propertyType === "TANAH") return null;
  const parts: string[] = [];
  if (listing.bedrooms) parts.push(`${listing.bedrooms} KT`);
  if (listing.bathrooms) parts.push(`${listing.bathrooms} KM`);
  return parts.length > 0 ? parts.join(" / ") : null;
}

/** "Kebayoran Baru, Jakarta Selatan" or "Jakarta Selatan". */
function locationSegment(listing: CaptionListing): string {
  const city = cityDisplayName(listing.cityName);
  return listing.districtName ? `${listing.districtName}, ${city}` : city;
}

/** "LT 120 m² | LB 90 m² | SHM" — null when nothing is known. */
function specsLine(listing: CaptionListing): string | null {
  const parts: string[] = [];
  if (listing.landAreaM2) parts.push(`LT ${listing.landAreaM2} m²`);
  if (listing.buildingAreaM2) parts.push(`LB ${listing.buildingAreaM2} m²`);
  const certificate = listing.certificate
    ? CERTIFICATE_CAPTION_LABELS[listing.certificate]
    : undefined;
  if (certificate) parts.push(certificate);
  return parts.length > 0 ? parts.join(" | ") : null;
}

function priceText(listing: CaptionListing): string {
  return `${formatRupiahShort(listing.priceIdr)}${listingPriceSuffix(
    listing.priceUnit,
    listing.purpose,
    listing.rentPeriod,
  )}`;
}

/**
 * Cuts `text` to at most `max` chars at a word boundary, appending an
 * ellipsis. Returns `text` unchanged when it already fits. A non-positive
 * budget (possible when a fixed part like the URL alone exceeds the
 * platform limit) degrades to the bare ellipsis instead of slicing with a
 * negative index and returning arbitrary text. Exported for unit tests.
 */
export function truncateAtWord(text: string, max: number): string {
  if (max <= 0) return ELLIPSIS;
  if (text.length <= max) return text;
  const slice = text.slice(0, max - ELLIPSIS.length);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > 0 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}${ELLIPSIS}`;
}

function descriptionExcerpt(listing: CaptionListing): string | null {
  const normalized = listing.description.replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  return truncateAtWord(normalized, DESCRIPTION_EXCERPT_MAX);
}

function hashtags(listing: CaptionListing): string {
  const purposeTag = listing.purpose === "SEWA" ? "rumahdisewa" : "rumahdijual";
  const cityTag = slugify(cityDisplayName(listing.cityName)).replace(/-/g, "");
  const typeTag = listing.propertyType.toLowerCase();
  return `#${purposeTag} #properti #${cityTag} #${typeTag}`;
}

/**
 * The base multi-line template. Blocks (separated by blank lines):
 *   1. header  — headline, optional specs line, price line
 *   2. description excerpt (droppable)
 *   3. hashtags (droppable)
 *
 * No listing URL: every platform here either strips links from captions or
 * penalises their reach, and the link was costing caption budget on the two
 * tightest platforms (X at 280, Threads at 500) for no click-through.
 * Interested buyers are directed to WhatsApp by the overlay instead.
 */
function baseBlocks(listing: CaptionListing): {
  header: string;
  excerpt: string | null;
  tags: string;
} {
  const purpose = PURPOSE_CAPTION_LABELS[listing.purpose];
  const type = PROPERTY_TYPE_LABELS[listing.propertyType];
  const rooms = roomsSegment(listing);
  const headline = `${purpose} ${type}${rooms ? ` ${rooms}` : ""} di ${locationSegment(listing)}`;
  const specs = specsLine(listing);
  const header = [headline, specs, `Harga: ${priceText(listing)}`]
    .filter((line): line is string => line !== null)
    .join("\n");
  return { header, excerpt: descriptionExcerpt(listing), tags: hashtags(listing) };
}

function joinBlocks(blocks: (string | null)[]): string {
  return blocks
    .filter((block): block is string => block !== null && block.length > 0)
    .join("\n\n");
}

/**
 * Fits the base template into `limit` by degrading gracefully: drop the
 * description first, then the hashtags, and finally truncate the header.
 *
 * Simpler than it was: the URL line used to be pinned through every step
 * because it had to survive truncation intact, which also meant the header
 * budget had to be computed around it.
 */
function fitBaseCaption(listing: CaptionListing, limit: number): string {
  const { header, excerpt, tags } = baseBlocks(listing);

  const full = joinBlocks([header, excerpt, tags]);
  if (full.length <= limit) return full;

  const withoutExcerpt = joinBlocks([header, tags]);
  if (withoutExcerpt.length <= limit) return withoutExcerpt;

  if (header.length <= limit) return header;

  return truncateAtWord(header, limit);
}

/**
 * Compact single-line Twitter/X variant:
 * "Dijual Rumah di Jakarta Selatan — Rp 1,5 M. #properti".
 */
function twitterCaption(listing: CaptionListing, limit: number): string {
  const purpose = PURPOSE_CAPTION_LABELS[listing.purpose];
  const type = PROPERTY_TYPE_LABELS[listing.propertyType];
  const city = cityDisplayName(listing.cityName);
  const head = `${purpose} ${type} di ${city} — ${priceText(listing)}.`;

  const full = `${head} #properti`;
  if (full.length <= limit) return full;
  if (head.length <= limit) return head;
  return truncateAtWord(head, limit);
}

/** Platform-fitted caption. Guaranteed ≤ CAPTION_LIMITS[platform]. */
export function composeCaption(
  listing: CaptionListing,
  platform: SocialPlatform,
): string {
  const limit = CAPTION_LIMITS[platform];
  if (platform === "TWITTER") return twitterCaption(listing, limit);
  return fitBaseCaption(listing, limit);
}

const YOUTUBE_TITLE_MAX = 100;

/** "Dijual Rumah 3 KT di Kebayoran Baru - Rp 1,5 M", hard-capped at 100. */
export function youtubeTitle(listing: CaptionListing): string {
  const purpose = PURPOSE_CAPTION_LABELS[listing.purpose];
  const type = PROPERTY_TYPE_LABELS[listing.propertyType];
  const location = listing.districtName ?? cityDisplayName(listing.cityName);
  const price = priceText(listing);
  const rooms =
    listing.propertyType !== "TANAH" && listing.bedrooms
      ? ` ${listing.bedrooms} KT`
      : "";

  const full = `${purpose} ${type}${rooms} di ${location} - ${price}`;
  if (full.length <= YOUTUBE_TITLE_MAX) return full;

  const withoutRooms = `${purpose} ${type} di ${location} - ${price}`;
  if (withoutRooms.length <= YOUTUBE_TITLE_MAX) return withoutRooms;

  return truncateAtWord(withoutRooms, YOUTUBE_TITLE_MAX);
}
