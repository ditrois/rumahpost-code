import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ListingForm } from "@/app/(dashboard)/dashboard/iklan/listing-form";
import { ReshareButton } from "@/app/(dashboard)/dashboard/posting/reshare-button";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { RESHARE_COOLDOWN_MS } from "@/lib/social/autopost";
import type { ListingFormInput } from "@/lib/validators/listing";

export const metadata: Metadata = {
  title: "Edit Iklan",
};

function toFormValue(value: number | null): string {
  return value === null ? "" : String(value);
}

/**
 * "Posting Ulang" disabled state for PUBLISHED listings: needs a connected
 * channel and respects the 24 h per-listing cooldown (the reshare action
 * re-checks both authoritatively).
 */
async function reshareDisabledReasonFor(
  agentId: string,
  listingId: string,
): Promise<string | null> {
  const [connectedCount, latestJob] = await Promise.all([
    db.socialAccount.count({ where: { agentId, status: "CONNECTED" } }),
    db.autopostJob.findFirst({
      where: { listingId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  if (connectedCount === 0) {
    return "Hubungkan channel sosial media untuk memposting ulang.";
  }
  if (
    latestJob &&
    latestJob.createdAt.getTime() > Date.now() - RESHARE_COOLDOWN_MS
  ) {
    return "Tunggu 24 jam antar posting ulang";
  }
  return null;
}

export default async function EditIklanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  const { id } = await params;
  const listing = await db.listing.findUnique({
    where: { id },
    include: { photos: { orderBy: { sortOrder: "asc" } } },
  });
  if (!listing || listing.agentId !== session.user.id) notFound();

  const reshareDisabledReason =
    listing.status === "PUBLISHED"
      ? await reshareDisabledReasonFor(session.user.id, listing.id)
      : null;

  const defaultValues: ListingFormInput = {
    title: listing.title,
    description: listing.description,
    purpose: listing.purpose,
    rentPeriod: listing.rentPeriod ?? "",
    propertyType: listing.propertyType,
    priceIdr: listing.priceIdr.toString(),
    priceUnit: listing.priceUnit as ListingFormInput["priceUnit"],
    bedrooms: toFormValue(listing.bedrooms),
    bathrooms: toFormValue(listing.bathrooms),
    floors: toFormValue(listing.floors),
    landAreaM2: toFormValue(listing.landAreaM2),
    buildingAreaM2: toFormValue(listing.buildingAreaM2),
    facingDirections:
      listing.facingDirections as ListingFormInput["facingDirections"],
    roadWidthM: toFormValue(listing.roadWidthM),
    roadAccess: listing.roadAccess as ListingFormInput["roadAccess"],
    isCorner:
      listing.isCorner === null ? "" : listing.isCorner ? "YA" : "TIDAK",
    frontageWidthM: toFormValue(listing.frontageWidthM),
    landLengthM: toFormValue(listing.landLengthM),
    electricityVa: toFormValue(listing.electricityVa),
    waterSource: listing.waterSource as ListingFormInput["waterSource"],
    carportCapacity: toFormValue(listing.carportCapacity),
    landZone: listing.landZone as ListingFormInput["landZone"],
    sellingPoints: listing.sellingPoints,
    additionalBenefits: listing.additionalBenefits,
    videoUrl: listing.videoUrl ?? "",
    certificate: listing.certificate ?? "",
    provinceId: listing.provinceId,
    cityId: listing.cityId,
    districtId: listing.districtId ?? "",
    villageId: listing.villageId ?? "",
    address: listing.address,
    latitude: toFormValue(listing.latitude),
    longitude: toFormValue(listing.longitude),
    photos: listing.photos.map((photo) => ({
      cloudinaryPublicId: photo.cloudinaryPublicId,
      secureUrl: photo.secureUrl,
      width: photo.width,
      height: photo.height,
    })),
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">
            Edit Iklan
          </h1>
          {listing.status === "PUBLISHED" && (
            <ReshareButton
              listingId={listing.id}
              disabledReason={reshareDisabledReason}
            />
          )}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          URL iklan:{" "}
          <span data-testid="listing-slug" className="font-medium text-foreground">
            /properti/{listing.slug}
          </span>
        </p>
      </div>
      <ListingForm
        mode="edit"
        listingId={listing.id}
        agentId={session.user.id}
        defaultValues={defaultValues}
        canPublish={listing.status !== "PUBLISHED" && listing.status !== "SOLD"}
      />
    </div>
  );
}
