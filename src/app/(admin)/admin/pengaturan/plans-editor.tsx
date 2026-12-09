"use client";

import { useState, useTransition } from "react";

import { updatePlan } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface EditablePlan {
  id: string;
  code: string;
  name: string;
  priceIdr: number;
  maxActiveListings: number;
  maxChannels: number;
  postsPerDay: number;
  isActive: boolean;
}

export function PlansEditor({ plans }: { plans: EditablePlan[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-muted/60 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <th className="px-4 py-3 font-semibold">Kode</th>
            <th className="px-4 py-3 font-semibold">Nama</th>
            <th className="px-4 py-3 font-semibold">Harga (Rp)</th>
            <th className="px-4 py-3 font-semibold">Iklan Aktif</th>
            <th className="px-4 py-3 font-semibold">Channel</th>
            <th className="px-4 py-3 font-semibold">Posting/Hari</th>
            <th className="px-4 py-3 font-semibold">Aktif</th>
            <th className="px-4 py-3 font-semibold">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {plans.map((plan) => (
            <PlanRow key={plan.id} plan={plan} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PlanRow({ plan }: { plan: EditablePlan }) {
  const [name, setName] = useState(plan.name);
  const [priceIdr, setPriceIdr] = useState(String(plan.priceIdr));
  const [maxActiveListings, setMaxActiveListings] = useState(
    String(plan.maxActiveListings),
  );
  const [maxChannels, setMaxChannels] = useState(String(plan.maxChannels));
  const [postsPerDay, setPostsPerDay] = useState(String(plan.postsPerDay));
  const [isActive, setIsActive] = useState(plan.isActive);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await updatePlan(plan.id, {
        name,
        priceIdr: Number(priceIdr),
        maxActiveListings: Number(maxActiveListings),
        maxChannels: Number(maxChannels),
        postsPerDay: Number(postsPerDay),
        isActive,
      });
      if (!result.ok) {
        setError(result.error);
      } else {
        setSaved(true);
      }
    });
  }

  return (
    <tr className="border-t border-border align-top">
      <td className="px-4 py-3">
        <span className="inline-flex items-center rounded-md bg-admin-tint px-2 py-0.5 font-mono text-xs font-semibold text-admin">
          {plan.code}
        </span>
      </td>
      <td className="px-4 py-3">
        <Input
          aria-label={`Nama paket ${plan.code}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="min-w-24"
        />
      </td>
      <td className="px-4 py-3">
        <Input
          aria-label={`Harga paket ${plan.code}`}
          inputMode="numeric"
          value={priceIdr}
          onChange={(event) => setPriceIdr(event.target.value)}
          className="min-w-28 tabular-nums"
        />
      </td>
      <td className="px-4 py-3">
        <Input
          aria-label={`Kuota iklan paket ${plan.code}`}
          inputMode="numeric"
          value={maxActiveListings}
          onChange={(event) => setMaxActiveListings(event.target.value)}
          className="min-w-16 tabular-nums"
        />
      </td>
      <td className="px-4 py-3">
        <Input
          aria-label={`Kuota channel paket ${plan.code}`}
          inputMode="numeric"
          value={maxChannels}
          onChange={(event) => setMaxChannels(event.target.value)}
          className="min-w-16 tabular-nums"
        />
      </td>
      <td className="px-4 py-3">
        <Input
          aria-label={`Posting per hari paket ${plan.code}`}
          inputMode="numeric"
          value={postsPerDay}
          onChange={(event) => setPostsPerDay(event.target.value)}
          className="min-w-16 tabular-nums"
        />
      </td>
      <td className="px-4 py-3">
        <input
          type="checkbox"
          aria-label={`Paket ${plan.code} aktif`}
          checked={isActive}
          onChange={(event) => setIsActive(event.target.checked)}
          className="size-4 accent-admin"
        />
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-col gap-1">
          <Button size="sm" disabled={isPending} onClick={save}>
            Simpan
          </Button>
          {saved && (
            <span className="text-xs font-semibold text-success">
              Tersimpan.
            </span>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
      </td>
    </tr>
  );
}
