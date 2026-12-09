"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";

import { updateAppSettings } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const BANK_FIELDS = [
  { key: "bank_name", label: "Nama Bank", placeholder: "mis. BCA" },
  {
    key: "bank_account_number",
    label: "Nomor Rekening",
    placeholder: "mis. 1234567890",
  },
  {
    key: "bank_account_holder",
    label: "Nama Pemilik Rekening",
    placeholder: "mis. PT RumahPost",
  },
] as const;

type SettingsValues = Record<
  | (typeof BANK_FIELDS)[number]["key"]
  | "qris_image_url"
  | "autopost_enabled",
  string
>;

export function SettingsForm({ initial }: { initial: SettingsValues }) {
  const [values, setValues] = useState<SettingsValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const autopostEnabled = values.autopost_enabled !== "false";

  function setValue(key: keyof SettingsValues, value: string) {
    setSaved(false);
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await updateAppSettings(values);
      if (!result.ok) {
        setError(result.error);
      } else {
        setSaved(true);
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-5">
      {/* Payment instructions */}
      <Card className="p-5">
        <h2 className="text-base font-bold tracking-tight text-foreground">
          Instruksi Pembayaran
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {BANK_FIELDS.map((field) => (
            <div key={field.key} className="flex flex-col gap-2">
              <Label htmlFor={`setting-${field.key}`}>{field.label}</Label>
              <Input
                id={`setting-${field.key}`}
                value={values[field.key]}
                placeholder={field.placeholder}
                onChange={(event) => setValue(field.key, event.target.value)}
              />
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="setting-qris_image_url">URL Gambar QRIS</Label>
          <div className="flex items-start gap-4">
            <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1.5">
              {values.qris_image_url ? (
                // Arbitrary admin-supplied URL; next/image proxying adds nothing
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={values.qris_image_url}
                  alt="Pratinjau QRIS"
                  className="size-full object-contain"
                />
              ) : (
                <span className="px-1 text-center text-[11px] text-muted-foreground">
                  Pratinjau QRIS
                </span>
              )}
            </div>
            <Input
              id="setting-qris_image_url"
              value={values.qris_image_url}
              placeholder="https://…"
              onChange={(event) =>
                setValue("qris_image_url", event.target.value)
              }
            />
          </div>
        </div>
      </Card>

      {/* System controls */}
      <Card className="p-5">
        <h2 className="text-base font-bold tracking-tight text-foreground">
          Kontrol Sistem
        </h2>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-semibold text-foreground">
              Auto-posting sosmed
            </p>
            <p className="text-xs text-muted-foreground">
              Posting otomatis ke sosial media saat iklan tayang.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autopostEnabled}
            aria-label="Auto-posting sosmed"
            onClick={() =>
              setValue("autopost_enabled", autopostEnabled ? "false" : "true")
            }
            className={cn(
              "relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              autopostEnabled ? "bg-admin" : "bg-muted",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 size-5 rounded-full bg-white shadow-sm transition-all",
                autopostEnabled ? "left-[22px]" : "left-0.5",
              )}
            />
          </button>
        </div>
      </Card>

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
