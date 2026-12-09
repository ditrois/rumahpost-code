import { NextResponse } from "next/server";

import type { ImageOverlayTemplate } from "@prisma/client";

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatRupiahShort, listingPriceSuffix } from "@/lib/format";
import { composeOverlayImage, OVERLAY_TEMPLATES } from "@/lib/image/listing-overlay";
import { cityDisplayName } from "@/lib/listing-display";
import { canUseAgentFeatures } from "@/lib/role-access";
import { downloadToBuffer } from "@/lib/social/download-image";

// Renders a template preview with the REAL renderer rather than a mocked-up
// picture of one. A preview drawn by different code drifts from the output
// the moment either changes, and the agent only finds out after a post.
//
// Uses the agent's own most recent listing photo so the preview shows their
// actual photography, falling back to a plain panel when they have none.

export const dynamic = "force-dynamic";

const PREVIEW_WIDTH = 720;
const PREVIEW_HEIGHT = 900;

function isTemplate(value: string): value is ImageOverlayTemplate {
  return (OVERLAY_TEMPLATES as readonly string[]).includes(value);
}

/** A flat panel, for an agent with no photos yet. */
async function placeholderPhoto(): Promise<Buffer> {
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT);
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 0, PREVIEW_HEIGHT);
  gradient.addColorStop(0, "#4b6a5c");
  gradient.addColorStop(1, "#26332d");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
  return canvas.encode("jpeg", 88);
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user || !canUseAgentFeatures(session.user.role)) {
    return NextResponse.json({ error: "Tidak diizinkan" }, { status: 403 });
  }
  const agentId = session.user.id;

  const template = new URL(request.url).searchParams.get("template") ?? "";
  if (!isTemplate(template)) {
    return NextResponse.json({ error: "Template tidak dikenal" }, { status: 400 });
  }

  const [listing, config, profile] = await Promise.all([
    db.listing.findFirst({
      where: { agentId, photos: { some: {} } },
      orderBy: { createdAt: "desc" },
      include: {
        city: { select: { name: true } },
        district: { select: { name: true } },
        photos: { orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }], take: 1 },
      },
    }),
    db.agentPostingConfig.findUnique({
      where: { agentId },
      select: { hidePrice: true, watermarkText: true },
    }),
    db.agentProfile.findUnique({
      where: { userId: agentId },
      select: { whatsappPhone: true },
    }),
  ]);

  let photo: Buffer;
  try {
    const url = listing?.photos[0]?.secureUrl;
    photo = url ? await downloadToBuffer(url) : await placeholderPhoto();
  } catch {
    // A broken or slow photo must not break the settings page.
    photo = await placeholderPhoto();
  }

  const price =
    listing && !config?.hidePrice
      ? `${formatRupiahShort(listing.priceIdr)}${listingPriceSuffix(
          listing.priceUnit,
          listing.purpose,
          listing.rentPeriod,
        )}`
      : config?.hidePrice
        ? null
        : "Rp 1,5 M";

  const image = await composeOverlayImage(photo, template, {
    title: listing?.title ?? "Contoh Iklan Properti Anda",
    priceText: price,
    locationText: listing
      ? listing.district
        ? `${listing.district.name}, ${cityDisplayName(listing.city.name)}`
        : cityDisplayName(listing.city.name)
      : "Kebayoran Baru, Jakarta Selatan",
    specsText: listing
      ? [
          listing.landAreaM2 ? `LT ${listing.landAreaM2} m²` : null,
          listing.buildingAreaM2 ? `LB ${listing.buildingAreaM2} m²` : null,
        ]
          .filter(Boolean)
          .join(" | ") || null
      : "LT 120 m² | LB 90 m²",
    whatsappNumber: profile?.whatsappPhone ?? null,
    watermark: config?.watermarkText ?? null,
  });

  return new NextResponse(new Uint8Array(image), {
    headers: {
      "Content-Type": "image/jpeg",
      // Per-agent content behind auth: never cached by a shared proxy.
      "Cache-Control": "private, max-age=60",
    },
  });
}
