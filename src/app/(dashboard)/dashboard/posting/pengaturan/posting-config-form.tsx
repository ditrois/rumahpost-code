"use client";

import { Check } from "lucide-react";
import { useState, useTransition } from "react";

import { savePostingConfig } from "@/actions/posting-config";
import type { PostingConfigInput } from "@/lib/posting/config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

const TIMEZONES = [
  { value: "Asia/Jakarta", label: "WIB — Jakarta (GMT+7)" },
  { value: "Asia/Makassar", label: "WITA — Makassar (GMT+8)" },
  { value: "Asia/Jayapura", label: "WIT — Jayapura (GMT+9)" },
] as const;

const ANY_CATEGORY = "__any__";

export interface PostingConfigFormValues {
  isActive: boolean;
  postsPerDay: number;
  timezone: string;
  watermarkText: string;
  hidePrice: boolean;
  audioCategory: string;
}

export function PostingConfigForm({
  initial,
  maxPostsPerDay,
  audioCategories,
}: {
  initial: PostingConfigFormValues;
  maxPostsPerDay: number;
  audioCategories: string[];
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  function setValue<K extends keyof PostingConfigFormValues>(
    key: K,
    value: PostingConfigFormValues[K],
  ) {
    setSaved(false);
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await savePostingConfig({
        isActive: values.isActive,
        postsPerDay: values.postsPerDay,
        // The <Select> only ever offers the three valid timezones (see
        // TIMEZONES above); the server re-validates with the same zod enum
        // regardless, so this cast is just bridging the plain-string form
        // state to the action's literal-union input type.
        timezone: values.timezone as PostingConfigInput["timezone"],
        watermarkText: values.watermarkText.trim() || null,
        hidePrice: values.hidePrice,
        audioCategory: values.audioCategory.trim() || null,
      });
      if (!result.ok) {
        setError(result.error);
      } else {
        setSaved(true);
      }
    });
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-semibold text-foreground">Posting otomatis</p>
          <p className="text-xs text-muted-foreground">
            Saat aktif, iklan Anda diposting sesuai jadwal harian.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={values.isActive}
          aria-label="Posting otomatis"
          onClick={() => setValue("isActive", !values.isActive)}
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
            values.isActive ? "bg-brand" : "bg-muted",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 size-5 rounded-full bg-white shadow-sm transition-all",
              values.isActive ? "left-[22px]" : "left-0.5",
            )}
          />
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="posting-posts-per-day">
            Posting per hari (maks. {maxPostsPerDay})
          </Label>
          <Input
            id="posting-posts-per-day"
            type="number"
            inputMode="numeric"
            min={0}
            max={maxPostsPerDay}
            value={values.postsPerDay}
            onChange={(event) =>
              setValue(
                "postsPerDay",
                Math.max(
                  0,
                  Math.min(
                    maxPostsPerDay,
                    Number.parseInt(event.target.value, 10) || 0,
                  ),
                ),
              )
            }
          />
          <p className="text-xs text-muted-foreground">
            Iklan aktif dipilih bergiliran untuk mengisi jadwal harian.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="posting-timezone">Zona Waktu</Label>
          <Select
            value={values.timezone}
            onValueChange={(value) => setValue("timezone", value as string)}
          >
            <SelectTrigger id="posting-timezone" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIMEZONES.map((tz) => (
                <SelectItem key={tz.value} value={tz.value}>
                  {tz.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="posting-watermark">Teks Watermark</Label>
          <Input
            id="posting-watermark"
            value={values.watermarkText}
            maxLength={40}
            placeholder="mis. rumahpost.com/agen-anda"
            onChange={(event) => setValue("watermarkText", event.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="posting-audio-category">Kategori Musik</Label>
          <Select
            value={values.audioCategory || ANY_CATEGORY}
            onValueChange={(value) =>
              setValue(
                "audioCategory",
                value === ANY_CATEGORY ? "" : (value as string),
              )
            }
          >
            <SelectTrigger id="posting-audio-category" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_CATEGORY}>Semua kategori</SelectItem>
              {audioCategories.map((category) => (
                <SelectItem key={category} value={category}>
                  {category}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-semibold text-foreground">Sembunyikan harga</p>
          <p className="text-xs text-muted-foreground">
            Harga tidak ditampilkan pada video posting.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={values.hidePrice}
          aria-label="Sembunyikan harga"
          onClick={() => setValue("hidePrice", !values.hidePrice)}
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
            values.hidePrice ? "bg-brand" : "bg-muted",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 size-5 rounded-full bg-white shadow-sm transition-all",
              values.hidePrice ? "left-[22px]" : "left-0.5",
            )}
          />
        </button>
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={isPending}>
          {isPending ? "Menyimpan..." : "Simpan Pengaturan"}
        </Button>
        {saved && (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-success">
            <Check className="size-4" aria-hidden />
            Tersimpan.
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
