"use client";

import { Check, Info } from "lucide-react";
import { useState, useTransition } from "react";

import type { SocialPlatform } from "@prisma/client";

import { savePlatformFormats } from "@/actions/platform-format";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  TEMPLATE_DESCRIPTIONS,
  TEMPLATE_LABELS,
} from "@/lib/image/overlay-templates";
import { isVideoOnly } from "@/lib/social/media-format";
import { PLATFORM_META } from "@/lib/social/platforms";

type MediaFormat = "VIDEO" | "IMAGE";
type OverlayTemplate = "NONE" | "MINIMAL" | "BARIS_BAWAH" | "DETAIL_PROPERTI";

export interface PlatformFormatRow {
  platform: SocialPlatform;
  displayName: string;
  mediaFormat: MediaFormat;
  overlayTemplate: OverlayTemplate;
}

const IMAGE_TEMPLATES: OverlayTemplate[] = [
  "NONE",
  "MINIMAL",
  "BARIS_BAWAH",
  "DETAIL_PROPERTI",
];

export function PlatformFormatForm({ initial }: { initial: PlatformFormatRow[] }) {
  const [rows, setRows] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(platform: SocialPlatform, patch: Partial<PlatformFormatRow>) {
    setSaved(false);
    setRows((current) =>
      current.map((row) =>
        row.platform === platform ? { ...row, ...patch } : row,
      ),
    );
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await savePlatformFormats({
        formats: rows.map((row) => ({
          platform: row.platform,
          mediaFormat: row.mediaFormat,
          overlayTemplate: row.overlayTemplate,
        })),
      });
      if (result.ok) setSaved(true);
      else setError(result.error);
    });
  }

  if (rows.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
        Hubungkan channel sosial media terlebih dahulu untuk mengatur format
        posting per platform.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        {rows.map((row) => {
          const meta = PLATFORM_META[row.platform];
          const locked = isVideoOnly(row.platform);
          return (
            <div
              key={row.platform}
              className="rounded-xl border border-border bg-card p-4 shadow-sm"
              data-testid={`platform-format-${row.platform.toLowerCase()}`}
            >
              <div className="flex items-center gap-3">
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${meta.iconClass}`}
                >
                  {meta.abbr}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-foreground">
                    {meta.label}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {row.displayName}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`format-${row.platform}`}>Format Media</Label>
                  <select
                    id={`format-${row.platform}`}
                    className="h-10 rounded-lg border border-border bg-background px-3 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                    value={row.mediaFormat}
                    disabled={locked}
                    onChange={(event) =>
                      update(row.platform, {
                        mediaFormat: event.target.value as MediaFormat,
                      })
                    }
                  >
                    <option value="VIDEO">Video yang dihasilkan</option>
                    <option value="IMAGE">Gambar properti</option>
                  </select>
                  {locked && (
                    // Explained, not silently swapped: the issue asks for a
                    // clear reason when a platform cannot take a format.
                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {meta.label} hanya menerima video, jadi pilihan gambar
                      tidak tersedia.
                    </p>
                  )}
                </div>

                {row.mediaFormat === "IMAGE" && !locked && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`overlay-${row.platform}`}>
                      Desain Overlay
                    </Label>
                    <select
                      id={`overlay-${row.platform}`}
                      className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
                      value={row.overlayTemplate}
                      onChange={(event) =>
                        update(row.platform, {
                          overlayTemplate: event.target.value as OverlayTemplate,
                        })
                      }
                    >
                      {IMAGE_TEMPLATES.map((template) => (
                        <option key={template} value={template}>
                          {TEMPLATE_LABELS[template]}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-muted-foreground">
                      {TEMPLATE_DESCRIPTIONS[row.overlayTemplate]}
                    </p>
                    {/* Rendered by the real renderer, so the preview cannot
                        drift from what actually gets posted.
                        next/image is deliberately not used: this is a
                        per-agent, auth-gated JPEG generated on demand, so
                        the optimiser has nothing to cache and would only add
                        a hop. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/overlay-preview?template=${row.overlayTemplate}`}
                      alt={`Pratinjau overlay ${TEMPLATE_LABELS[row.overlayTemplate]}`}
                      className="mt-1 w-full max-w-56 rounded-lg border border-border"
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center gap-3">
        <Button onClick={submit} disabled={pending}>
          {pending ? "Menyimpan…" : "Simpan Format"}
        </Button>
        {saved && (
          <span className="flex items-center gap-1.5 text-sm text-brand">
            <Check className="size-4" aria-hidden />
            Tersimpan.
          </span>
        )}
      </div>
    </div>
  );
}
