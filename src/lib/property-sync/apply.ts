import type { Certificate, Prisma, PropertyType } from "@prisma/client";

import { getActivePlan } from "@/lib/billing";
import { cloudinary } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { resolveLocation } from "@/lib/import-rumah123/location";
import { buildListingSlug } from "@/lib/listing-slug";
import { logger } from "@/lib/logger";
import { SOURCE_SYSTEM } from "@/lib/property-sync/connection";
import type {
  RejectionReason,
  SyncPayload,
  SyncProperty,
  SyncResponse,
} from "@/lib/property-sync/payload";
import { selectWithinQuota } from "@/lib/property-sync/ranking";
import { downloadToBuffer } from "@/lib/social/download-image";

// Applies a sync payload to one connection's listings.
//
// Field ownership (see the contract): listing CONTENT is property's and is
// overwritten every sync; posting schedule, channels, media format, overlay
// and watermark are RumahPost's and are never touched here. That rule is
// what makes sync safe to run daily.

const PHOTO_FOLDER = "listing-sync";

interface Applied {
  sourcePropertyId: string;
  listingId: string;
}

/**
 * Resolves the BPS ids for a property, or null when it cannot be placed.
 *
 * A listing in the wrong regency is worse than one that failed to sync, so
 * an unresolvable location rejects the property rather than guessing.
 */
async function resolveIds(property: SyncProperty) {
  const resolved = await resolveLocation({
    province: property.location.province,
    city: property.location.city,
    district: property.location.district ?? null,
    village: property.location.village ?? null,
  });
  return resolved.ok ? resolved.location : null;
}

function address(property: SyncProperty): string {
  return [
    property.location.village,
    property.location.district ? `Kec. ${property.location.district}` : null,
    property.location.city,
    property.location.province,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * Copies photos into RumahPost's Cloudinary, reusing what is already there.
 *
 * A photo is re-fetched only when its upstream URL changed, so the daily
 * full sync of untouched properties costs no bandwidth. Hotlinking was
 * rejected because the display layer resolves photos by cloudinaryPublicId,
 * not secureUrl — see the contract.
 */
async function syncPhotos(
  listingId: string,
  agentId: string,
  photos: SyncProperty["photos"],
): Promise<void> {
  const existing = await db.listingPhoto.findMany({
    where: { listingId },
    select: { id: true, sourceUrl: true },
  });
  const bySourceUrl = new Map(
    existing
      .filter((photo) => photo.sourceUrl)
      .map((photo) => [photo.sourceUrl!, photo]),
  );

  // Fetched a few at a time. The first full sync moved ~700 photos and took
  // ~14 minutes strictly sequentially, far past property's 120s client
  // timeout — which is what made it retry and duplicate the whole run. Kept
  // low deliberately: the point is to hide per-request latency, not to
  // hammer the source with every agent's backlog at once.
  const PHOTO_CONCURRENCY = 6;

  const keptIds: (string | null)[] = new Array(photos.length).fill(null);
  let nextIndex = 0;

  async function copyNext(): Promise<void> {
    for (;;) {
      const index = nextIndex++;
      const photo = photos[index];
      if (!photo) return;

      const reusable = bySourceUrl.get(photo.url);
      if (reusable) {
        await db.listingPhoto.update({
          where: { id: reusable.id },
          data: { sortOrder: photo.sortOrder, isCover: photo.isCover },
        });
        keptIds[index] = reusable.id;
        continue;
      }

      const buffer = await downloadToBuffer(photo.url);
      const uploaded = await cloudinary.uploader.upload(
        `data:image/jpeg;base64,${buffer.toString("base64")}`,
        { folder: `${PHOTO_FOLDER}/${agentId}`, resource_type: "image" },
      );
      const created = await db.listingPhoto.create({
        data: {
          listingId,
          cloudinaryPublicId: uploaded.public_id,
          secureUrl: uploaded.secure_url,
          sourceUrl: photo.url,
          width: uploaded.width ?? 0,
          height: uploaded.height ?? 0,
          sortOrder: photo.sortOrder,
          isCover: photo.isCover,
        },
      });
      keptIds[index] = created.id;
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(PHOTO_CONCURRENCY, photos.length) }, copyNext),
  );

  // Photos dropped upstream are removed from the listing. Their Cloudinary
  // assets are left to the same reclamation pass that handles the rest —
  // deleting here would risk removing an asset a render is mid-upload on.
  await db.listingPhoto.deleteMany({
    where: {
      listingId,
      id: { notIn: keptIds.filter((id): id is string => id !== null) },
    },
  });
}

function listingData(
  property: SyncProperty,
  location: NonNullable<Awaited<ReturnType<typeof resolveIds>>>,
): Prisma.ListingUncheckedUpdateInput {
  return {
    title: property.title,
    description: property.description,
    purpose: property.purpose,
    propertyType: property.propertyType as PropertyType,
    priceIdr: BigInt(property.priceIdr),
    priceUnit: property.priceUnit,
    bedrooms: property.specs.bedrooms ?? null,
    bathrooms: property.specs.bathrooms ?? null,
    landAreaM2: property.specs.landAreaM2 ?? null,
    buildingAreaM2: property.specs.buildingAreaM2 ?? null,
    floors: property.specs.floors ?? null,
    facingDirections: property.specs.facingDirections,
    roadWidthM: property.specs.roadWidthM ?? null,
    roadAccess: property.specs.roadAccess,
    isCorner: property.specs.isCorner ?? null,
    frontageWidthM: property.specs.frontageWidthM ?? null,
    landLengthM: property.specs.landLengthM ?? null,
    electricityVa: property.specs.electricityVa ?? null,
    waterSource: property.specs.waterSource,
    carportCapacity: property.specs.carportCapacity ?? null,
    // listingSchema allows a land zone only on TANAH; honouring that here
    // keeps a synced listing editable in the form afterwards.
    landZone: property.propertyType === "TANAH" ? property.specs.landZone : null,
    sellingPoints: property.sellingPoints,
    additionalBenefits: property.additionalBenefits,
    certificate: (property.specs.certificate as Certificate | null) ?? null,
    provinceId: location.provinceId,
    cityId: location.cityId,
    districtId: location.districtId,
    villageId: location.villageId,
    address: address(property),
    latitude: property.latitude ?? null,
    longitude: property.longitude ?? null,
    videoUrl: property.videoUrl ?? null,
    // Persisted so ranking never depends on what happened to be in the last
    // payload — see the schema comment.
    sourceStatus: property.status,
    sourcePriority: property.priority ?? null,
    sourceVerifiedAt: property.verifiedAt ? new Date(property.verifiedAt) : null,
    sourceUpdatedAt: property.updatedAt ? new Date(property.updatedAt) : null,
  };
}

/**
 * Upserts one property. Returns null when it cannot be represented.
 *
 * Status is deliberately NOT set here: it is decided later by the quota
 * ranking, which needs the whole set before it can say what is live.
 */
async function upsertProperty(
  agentId: string,
  property: SyncProperty,
): Promise<{ listingId: string } | { reason: RejectionReason }> {
  if (property.photos.length === 0) return { reason: "NO_PHOTOS" };

  const location = await resolveIds(property);
  if (!location) return { reason: "LOCATION_UNRESOLVED" };

  const key = {
    agentId_sourceSystem_sourcePropertyId: {
      agentId,
      sourceSystem: SOURCE_SYSTEM,
      sourcePropertyId: property.sourcePropertyId,
    },
  };
  const data = listingData(property, location);

  const listing = await db.listing.upsert({
    where: key,
    update: data,
    create: {
      ...(data as Prisma.ListingUncheckedCreateInput),
      agentId,
      sourceSystem: SOURCE_SYSTEM,
      sourcePropertyId: property.sourcePropertyId,
      slug: buildListingSlug(property.title),
      status: "DRAFT",
    },
    select: { id: true },
  });

  await syncPhotos(listing.id, agentId, property.photos);
  return { listingId: listing.id };
}

/**
 * Applies a whole payload: upsert, then re-run the quota ranking over
 * everything this connection owns.
 *
 * The ranking always runs across ALL synced listings, not just the ones in
 * this payload — a partial sync that promotes one property still has to
 * displace whichever listing it outranks.
 */
export async function applySync(
  agentId: string,
  payload: SyncPayload,
): Promise<SyncResponse> {
  const rejected: SyncResponse["rejected"] = [];
  const applied: Applied[] = [];

  for (const property of payload.properties) {
    try {
      const result = await upsertProperty(agentId, property);
      if ("reason" in result) {
        rejected.push({
          sourcePropertyId: property.sourcePropertyId,
          reason: result.reason,
        });
        continue;
      }
      applied.push({
        sourcePropertyId: property.sourcePropertyId,
        listingId: result.listingId,
      });
    } catch (error) {
      // One bad property must not fail the batch; property surfaces the
      // rejection so the user can fix the source record.
      logger.error("property_sync.property_failed", {
        agentId,
        sourcePropertyId: property.sourcePropertyId,
        error,
      });
      rejected.push({
        sourcePropertyId: property.sourcePropertyId,
        reason: "LOCATION_UNRESOLVED",
      });
    }
  }

  // A full sync archives anything it omits; a partial one says nothing
  // about what it did not mention, so those keep their stored status.
  if (payload.mode === "full") {
    await db.listing.updateMany({
      where: {
        agentId,
        sourceSystem: SOURCE_SYSTEM,
        sourcePropertyId: { notIn: payload.properties.map((p) => p.sourcePropertyId) },
      },
      data: { sourceStatus: "Archived" },
    });
  }
  // A property RumahPost could not represent must not hold a slot.
  if (rejected.length > 0) {
    await db.listing.updateMany({
      where: {
        agentId,
        sourceSystem: SOURCE_SYSTEM,
        sourcePropertyId: { in: rejected.map((row) => row.sourcePropertyId) },
      },
      data: { sourceStatus: "Archived" },
    });
  }

  const { selected, archived, plan } = await reconcileAgentListings(agentId);

  return {
    synced: applied.length,
    selected,
    archived,
    rejected,
    plan,
  };
}

/**
 * Re-runs the quota ranking over everything this agent has synced, using the
 * stored ranking inputs rather than a payload.
 *
 * Called after a sync, and directly when a subscription changes: a downgrade
 * must not leave the agent posting more listings than they pay for until
 * property happens to push again, which could be a day away.
 */
export async function reconcileAgentListings(agentId: string): Promise<{
  selected: number;
  archived: number;
  plan: SyncResponse["plan"];
}> {
  const plan = await getActivePlan(agentId);
  const owned = await db.listing.findMany({
    where: { agentId, sourceSystem: SOURCE_SYSTEM },
    select: {
      id: true,
      sourcePropertyId: true,
      sourceStatus: true,
      sourcePriority: true,
      sourceVerifiedAt: true,
      sourceUpdatedAt: true,
    },
  });

  const { selected, archived } = selectWithinQuota(
    owned.map((listing) => ({
      listingId: listing.id,
      sourcePropertyId: listing.sourcePropertyId ?? listing.id,
      status: listing.sourceStatus ?? "Archived",
      priority: listing.sourcePriority,
      verifiedAt: listing.sourceVerifiedAt?.toISOString() ?? null,
      updatedAt: listing.sourceUpdatedAt?.toISOString() ?? null,
    })),
    plan?.maxActiveListings ?? 0,
  );

  await db.listing.updateMany({
    where: { id: { in: selected.map((row) => row.listingId) } },
    data: { status: "PUBLISHED", publishedAt: new Date() },
  });
  // Archived, never deleted: the posting history is what the agent's stats
  // are built from.
  await db.listing.updateMany({
    where: { id: { in: archived.map((row) => row.listingId) } },
    data: { status: "ARCHIVED" },
  });

  return {
    selected: selected.length,
    archived: archived.length,
    plan: plan
      ? { code: plan.code, maxActiveListings: plan.maxActiveListings }
      : null,
  };
}
