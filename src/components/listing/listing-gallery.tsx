"use client";

/* eslint-disable @next/next/no-img-element -- Cloudinary already serves f_auto/q_auto-optimized images; next/image would double-optimize and break intercepted URLs in E2E. */

import { useState } from "react";

import { cn } from "@/lib/utils";

export interface GalleryPhoto {
  /** gallery-preset delivery URL (main image). */
  mainUrl: string;
  /** card-preset delivery URL (thumbnail strip). */
  thumbUrl: string;
}

/**
 * Detail-page photo gallery: hero image (eagerly loaded, it is the LCP) with
 * a thumbnail strip that swaps the main image. URLs are prebuilt server-side.
 */
export function ListingGallery({
  photos,
  title,
}: {
  photos: GalleryPhoto[];
  title: string;
}) {
  const [active, setActive] = useState(0);

  if (photos.length === 0) {
    return (
      <div className="flex aspect-4/3 w-full items-center justify-center rounded-xl bg-muted text-muted-foreground">
        Tanpa foto
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-xl bg-muted">
        <img
          src={photos[active].mainUrl}
          alt={title}
          width={1600}
          height={1200}
          loading="eager"
          className="aspect-4/3 w-full object-contain"
        />
      </div>
      {photos.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {photos.map((photo, index) => (
            <button
              key={photo.thumbUrl}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`Lihat foto ${index + 1}`}
              aria-pressed={index === active}
              className={cn(
                "shrink-0 overflow-hidden rounded-lg border-2",
                index === active ? "border-primary" : "border-transparent",
              )}
            >
              <img
                src={photo.thumbUrl}
                alt={`${title} — foto ${index + 1}`}
                width={600}
                height={450}
                loading="lazy"
                className="aspect-4/3 h-16 w-auto object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
