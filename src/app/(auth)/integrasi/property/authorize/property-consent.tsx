"use client";

import { Check, ShieldCheck } from "lucide-react";
import { useState, useTransition } from "react";

import { approvePropertyConnection } from "@/actions/property-connect";
import { Button } from "@/components/ui/button";

/**
 * Names exactly what the connection will and will not do before the agent
 * approves it. "Grant access?" with no detail is not consent.
 */
export function PropertyConsent({
  agentName,
  planName,
  maxActiveListings,
  redirectUri,
  state,
  sourceUserId,
}: {
  agentName: string;
  planName: string | null;
  maxActiveListings: number;
  redirectUri: string;
  state: string;
  sourceUserId: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function approve() {
    setError(null);
    startTransition(async () => {
      const result = await approvePropertyConnection({
        redirectUri,
        state,
        sourceUserId,
      });
      if (result.ok) window.location.href = result.redirectTo;
      else setError(result.error);
    });
  }

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 p-8">
      <div className="flex flex-col gap-2">
        <span className="flex size-11 items-center justify-center rounded-full bg-brand-tint text-brand">
          <ShieldCheck className="size-5" aria-hidden />
        </span>
        <h1 className="font-heading text-xl font-extrabold tracking-tight">
          Hubungkan Devi Property
        </h1>
        <p className="text-sm text-muted-foreground">
          Masuk sebagai <strong className="text-foreground">{agentName}</strong>.
          Devi Property tidak pernah menerima kata sandi RumahPost Anda.
        </p>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-sm">
        <p className="font-semibold text-foreground">Yang akan dilakukan:</p>
        <ul className="flex flex-col gap-1.5 text-muted-foreground">
          <li className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
            Menyalin properti Anda dari Devi Property menjadi iklan RumahPost.
          </li>
          <li className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
            Memilih otomatis hingga{" "}
            <strong className="text-foreground">
              {maxActiveListings} iklan aktif
            </strong>
            {planName ? ` sesuai paket ${planName}` : ""} berdasarkan prioritas.
          </li>
          <li className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
            Memperbarui iklan saat properti sumber berubah.
          </li>
        </ul>

        <p className="mt-2 font-semibold text-foreground">
          Yang tidak akan tersentuh:
        </p>
        <ul className="flex flex-col gap-1.5 text-muted-foreground">
          <li>Jadwal posting, channel sosial media, format, dan overlay Anda.</li>
          <li>Data privat properti (detail privat, harga nett, komisi).</li>
          <li>Riwayat posting — iklan yang keluar dari pilihan diarsipkan.</li>
        </ul>
      </div>

      {maxActiveListings === 0 && (
        <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
          Anda belum punya langganan aktif, jadi belum ada iklan yang bisa
          diterbitkan. Koneksi tetap bisa dibuat dan akan aktif setelah
          berlangganan.
        </p>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex gap-3">
        <Button onClick={approve} disabled={pending}>
          {pending ? "Menghubungkan…" : "Hubungkan"}
        </Button>
        <Button variant="secondary" onClick={() => window.history.back()}>
          Batal
        </Button>
      </div>
    </div>
  );
}
