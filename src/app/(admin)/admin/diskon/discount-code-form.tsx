"use client";

import { Check } from "lucide-react";
import { useState, useTransition } from "react";

import {
  saveDiscountCode,
  setDiscountCodeActive,
  type DiscountCodeInput,
} from "@/actions/discount-codes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface PlanOption {
  id: string;
  name: string;
}

const EMPTY: DiscountCodeInput = {
  code: "",
  name: "",
  type: "PERCENTAGE",
  value: 10,
  maxDiscountIdr: "",
  planId: "",
  appliesTo: "BOTH",
  startsAt: "",
  endsAt: "",
  maxRedemptions: "",
  maxPerAgent: "",
  isActive: true,
};

export function DiscountCodeForm({ plans }: { plans: PlanOption[] }) {
  const [values, setValues] = useState<DiscountCodeInput>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function set<K extends keyof DiscountCodeInput>(
    key: K,
    value: DiscountCodeInput[K],
  ) {
    setSaved(false);
    setValues((current) => ({ ...current, [key]: value }));
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await saveDiscountCode(values);
      if (result.ok) {
        setValues(EMPTY);
        setSaved(true);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="font-heading text-lg font-bold tracking-tight">
        Tambah Kode Diskon
      </h2>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Kode" htmlFor="dc-code">
          <Input
            id="dc-code"
            value={values.code}
            className="uppercase"
            placeholder="HEMAT10"
            onChange={(event) => set("code", event.target.value)}
          />
        </Field>

        <Field label="Nama internal" htmlFor="dc-name">
          <Input
            id="dc-name"
            value={values.name}
            placeholder="Promo Agustus"
            onChange={(event) => set("name", event.target.value)}
          />
        </Field>

        <Field label="Tipe" htmlFor="dc-type">
          <Select
            id="dc-type"
            value={values.type}
            onChange={(value) => set("type", value as DiscountCodeInput["type"])}
            options={[
              { value: "PERCENTAGE", label: "Persentase (%)" },
              { value: "FIXED", label: "Nominal tetap (Rp)" },
            ]}
          />
        </Field>

        <Field
          label={values.type === "PERCENTAGE" ? "Nilai (%)" : "Nilai (Rp)"}
          htmlFor="dc-value"
        >
          <Input
            id="dc-value"
            type="number"
            value={String(values.value)}
            onChange={(event) => set("value", Number(event.target.value))}
          />
        </Field>

        {values.type === "PERCENTAGE" && (
          <Field label="Maks. diskon (Rp)" htmlFor="dc-max">
            <Input
              id="dc-max"
              type="number"
              value={values.maxDiscountIdr}
              placeholder="Kosong = tanpa batas"
              onChange={(event) => set("maxDiscountIdr", event.target.value)}
            />
          </Field>
        )}

        <Field label="Paket" htmlFor="dc-plan">
          <Select
            id="dc-plan"
            value={values.planId}
            onChange={(value) => set("planId", value)}
            options={[
              { value: "", label: "Semua paket" },
              ...plans.map((plan) => ({ value: plan.id, label: plan.name })),
            ]}
          />
        </Field>

        <Field label="Berlaku untuk" htmlFor="dc-applies">
          <Select
            id="dc-applies"
            value={values.appliesTo}
            onChange={(value) =>
              set("appliesTo", value as DiscountCodeInput["appliesTo"])
            }
            options={[
              { value: "BOTH", label: "Baru & perpanjangan" },
              { value: "NEW", label: "Pembelian baru" },
              { value: "RENEWAL", label: "Perpanjangan" },
            ]}
          />
        </Field>

        <Field label="Mulai" htmlFor="dc-starts">
          <Input
            id="dc-starts"
            type="date"
            value={values.startsAt}
            onChange={(event) => set("startsAt", event.target.value)}
          />
        </Field>

        <Field label="Berakhir" htmlFor="dc-ends">
          <Input
            id="dc-ends"
            type="date"
            value={values.endsAt}
            onChange={(event) => set("endsAt", event.target.value)}
          />
        </Field>

        <Field label="Batas total" htmlFor="dc-max-total">
          <Input
            id="dc-max-total"
            type="number"
            value={values.maxRedemptions}
            placeholder="Kosong = tanpa batas"
            onChange={(event) => set("maxRedemptions", event.target.value)}
          />
        </Field>

        <Field label="Batas per agen" htmlFor="dc-max-agent">
          <Input
            id="dc-max-agent"
            type="number"
            value={values.maxPerAgent}
            placeholder="Kosong = tanpa batas"
            onChange={(event) => set("maxPerAgent", event.target.value)}
          />
        </Field>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center gap-3">
        <Button onClick={submit} disabled={pending}>
          {pending ? "Menyimpan…" : "Simpan Kode"}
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

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function Select({
  id,
  value,
  onChange,
  options,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/** Enable/disable toggle. Codes are never deleted — see the action. */
export function DiscountCodeToggle({
  id,
  isActive,
  code,
}: {
  id: string;
  isActive: boolean;
  code: string;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant={isActive ? "secondary" : "default"}
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await setDiscountCodeActive(id, !isActive);
        })
      }
    >
      {isActive ? "Nonaktifkan" : "Aktifkan"}
      <span className="sr-only"> kode {code}</span>
    </Button>
  );
}
