"use server";

import { revalidatePath } from "next/cache";

import { requireAgent } from "@/lib/agent-guard";
import { db } from "@/lib/db";
import { buildListingSlug } from "@/lib/listing-slug";
import { safeAction } from "@/lib/safe-action";
import {
  assertPublishQuota,
  QuotaExceededError,
  requireActiveSubscription,
  SubscriptionRequiredError,
} from "@/lib/subscription";
import {
  listingSchema,
  type ListingFormInput,
  type ListingInput,
} from "@/lib/validators/listing";

export type ListingActionResult =
  | { ok: true; id?: string }
  | { ok: false; error: string };

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";
const NOT_FOUND_ERROR = "Iklan tidak ditemukan.";

async function findOwnedListing(id: string, agentId: string) {
  const listing = await db.listing.findUnique({
    where: { id },
    select: {
      id: true,
      agentId: true,
      slug: true,
      status: true,
      publishedAt: true,
    },
  });
  if (!listing || listing.agentId !== agentId) return null;
  return listing;
}

/** Refreshes the ISR'd public pages that render this listing. */
function revalidatePublicPages(slug: string) {
  revalidatePath("/");
  revalidatePath(`/properti/${slug}`);
}

/** Ensures cityId belongs to provinceId and districtId (if set) to cityId. */
async function wilayahError(data: ListingInput): Promise<string | null> {
  const city = await db.city.findUnique({
    where: { id: data.cityId },
    select: { provinceId: true },
  });
  if (!city || city.provinceId !== data.provinceId) {
    return "Kota/kabupaten tidak sesuai dengan provinsi yang dipilih.";
  }
  if (data.districtId) {
    const district = await db.district.findUnique({
      where: { id: data.districtId },
      select: { cityId: true },
    });
    if (!district || district.cityId !== data.cityId) {
      return "Kecamatan tidak sesuai dengan kota/kabupaten yang dipilih.";
    }
  }
  if (data.villageId) {
    const village = await db.village.findUnique({
      where: { id: data.villageId },
      select: { districtId: true },
    });
    if (!village || village.districtId !== data.districtId) {
      return "Desa/kelurahan tidak sesuai dengan kecamatan yang dipilih.";
    }
  }
  return null;
}

/** Maps validated input to Listing columns (shared by create and update). */
function listingData(data: ListingInput) {
  const isLand = data.propertyType === "TANAH";
  return {
    title: data.title,
    description: data.description,
    purpose: data.purpose,
    rentPeriod: data.rentPeriod,
    propertyType: data.propertyType,
    priceIdr: BigInt(data.priceIdr),
    priceUnit: data.priceUnit,
    // TANAH has no building: keep only land area.
    bedrooms: isLand ? null : (data.bedrooms ?? null),
    bathrooms: isLand ? null : (data.bathrooms ?? null),
    floors: isLand ? null : (data.floors ?? null),
    landAreaM2: data.landAreaM2 ?? null,
    buildingAreaM2: isLand ? null : (data.buildingAreaM2 ?? null),
    facingDirections: data.facingDirections,
    roadWidthM: data.roadWidthM ?? null,
    roadAccess: data.roadAccess,
    isCorner: data.isCorner,
    frontageWidthM: data.frontageWidthM ?? null,
    landLengthM: data.landLengthM ?? null,
    electricityVa: isLand ? null : (data.electricityVa ?? null),
    waterSource: isLand ? null : data.waterSource,
    carportCapacity: isLand ? null : (data.carportCapacity ?? null),
    landZone: isLand ? data.landZone : null,
    sellingPoints: data.sellingPoints,
    additionalBenefits: data.additionalBenefits,
    videoUrl: data.videoUrl,
    certificate: data.certificate,
    provinceId: data.provinceId,
    cityId: data.cityId,
    districtId: data.districtId,
    villageId: data.villageId,
    address: data.address,
    latitude: data.latitude ?? null,
    longitude: data.longitude ?? null,
  };
}

async function createListingInner(
  input: ListingFormInput,
): Promise<ListingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const parsed = listingSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }
  const locationError = await wilayahError(parsed.data);
  if (locationError) return { ok: false, error: locationError };

  const listing = await db.listing.create({
    data: {
      agentId: agent.agentId,
      slug: buildListingSlug(parsed.data.title),
      ...listingData(parsed.data),
      photos: {
        create: parsed.data.photos.map((photo, index) => ({
          ...photo,
          sortOrder: index,
          isCover: index === 0,
        })),
      },
    },
    select: { id: true },
  });

  revalidatePath("/dashboard/iklan");
  return { ok: true, id: listing.id };
}

export const createListing = safeAction(
  "action.listings.create",
  createListingInner,
);

async function updateListingInner(
  id: string,
  input: ListingFormInput,
): Promise<ListingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;
  const listing = await findOwnedListing(id, agent.agentId);
  if (!listing) return { ok: false, error: NOT_FOUND_ERROR };

  const parsed = listingSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }
  const locationError = await wilayahError(parsed.data);
  if (locationError) return { ok: false, error: locationError };

  await db.$transaction(async (tx) => {
    // Slug intentionally unchanged on title edits — public URLs stay stable.
    await tx.listing.update({ where: { id }, data: listingData(parsed.data) });

    // Diff the photo set by Cloudinary publicId: keep/update, insert, delete.
    const existing = await tx.listingPhoto.findMany({
      where: { listingId: id },
      select: {
        id: true,
        cloudinaryPublicId: true,
        sortOrder: true,
        isCover: true,
      },
    });
    const byPublicId = new Map(
      existing.map((photo) => [photo.cloudinaryPublicId, photo]),
    );
    const keptIds: string[] = [];
    for (const [index, photo] of parsed.data.photos.entries()) {
      const isCover = index === 0;
      const current = byPublicId.get(photo.cloudinaryPublicId);
      if (current) {
        keptIds.push(current.id);
        if (current.sortOrder !== index || current.isCover !== isCover) {
          await tx.listingPhoto.update({
            where: { id: current.id },
            data: { sortOrder: index, isCover },
          });
        }
      } else {
        await tx.listingPhoto.create({
          data: { listingId: id, ...photo, sortOrder: index, isCover },
        });
      }
    }
    // DB rows only — Cloudinary asset GC is out of scope.
    await tx.listingPhoto.deleteMany({
      where: { listingId: id, id: { notIn: keptIds } },
    });
  });

  revalidatePath("/dashboard/iklan");
  revalidatePublicPages(listing.slug);
  return { ok: true, id };
}

export const updateListing = safeAction(
  "action.listings.update",
  updateListingInner,
);

async function publishListingInner(id: string): Promise<ListingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;
  const listing = await findOwnedListing(id, agent.agentId);
  if (!listing) return { ok: false, error: NOT_FOUND_ERROR };
  if (listing.status === "SOLD") {
    return {
      ok: false,
      error: "Iklan yang sudah terjual tidak dapat diterbitkan kembali.",
    };
  }

  try {
    await requireActiveSubscription(agent.agentId);
    await assertPublishQuota(agent.agentId);
  } catch (error) {
    if (
      error instanceof SubscriptionRequiredError ||
      error instanceof QuotaExceededError
    ) {
      return { ok: false, error: error.message };
    }
    throw error;
  }

  const photoCount = await db.listingPhoto.count({ where: { listingId: id } });
  if (photoCount === 0) {
    return {
      ok: false,
      error: "Tambahkan minimal 1 foto sebelum menerbitkan iklan.",
    };
  }

  await db.listing.update({
    where: { id },
    data: {
      status: "PUBLISHED",
      // Keep the original publish date on re-publish.
      publishedAt: listing.publishedAt ?? new Date(),
    },
  });

  revalidatePath("/dashboard/iklan");
  revalidatePublicPages(listing.slug);
  return { ok: true, id };
}

export const publishListing = safeAction(
  "action.listings.publish",
  publishListingInner,
);

async function setStatus(
  id: string,
  status: "DRAFT" | "SOLD" | "ARCHIVED",
): Promise<ListingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;
  const listing = await findOwnedListing(id, agent.agentId);
  if (!listing) return { ok: false, error: NOT_FOUND_ERROR };

  await db.listing.update({ where: { id }, data: { status } });
  revalidatePath("/dashboard/iklan");
  revalidatePublicPages(listing.slug);
  return { ok: true, id };
}

export const unpublishListing = safeAction(
  "action.listings.unpublish",
  async (id: string): Promise<ListingActionResult> => setStatus(id, "DRAFT"),
);

export const markSold = safeAction(
  "action.listings.mark_sold",
  async (id: string): Promise<ListingActionResult> => setStatus(id, "SOLD"),
);

export const archiveListing = safeAction(
  "action.listings.archive",
  async (id: string): Promise<ListingActionResult> => setStatus(id, "ARCHIVED"),
);

async function deleteListingInner(id: string): Promise<ListingActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;
  const listing = await findOwnedListing(id, agent.agentId);
  if (!listing) return { ok: false, error: NOT_FOUND_ERROR };

  if (listing.status !== "DRAFT" && listing.status !== "ARCHIVED") {
    return {
      ok: false,
      error: "Hanya iklan draf atau yang diarsipkan yang dapat dihapus.",
    };
  }

  // Photo rows cascade; Cloudinary assets are not deleted (GC out of scope).
  await db.listing.delete({ where: { id } });
  revalidatePath("/dashboard/iklan");
  revalidatePublicPages(listing.slug);
  return { ok: true };
}

export const deleteListing = safeAction(
  "action.listings.delete",
  deleteListingInner,
);
