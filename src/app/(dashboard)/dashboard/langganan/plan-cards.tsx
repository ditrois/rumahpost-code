"use client";

import { Check } from "lucide-react";
import { useState, useTransition } from "react";

import { choosePlan, previewDiscount } from "@/actions/billing";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface PlanCardData {
  code: string;
  name: string;
  priceIdr: number;
  maxActiveListings: number;
  maxChannels: number;
  postsPerDay: number;
}

const RECOMMENDED_CODE = "pro";

export function PlanCards({
  plans,
  disabled,
}: {
  plans: PlanCardData[];
  disabled: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [discountInput, setDiscountInput] = useState("");
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [applied, setApplied] = useState<{
    code: string;
    /** Per plan code — a code may be limited to one plan. */
    byPlan: Record<string, { discountIdr: number; priceAfterDiscountIdr: number }>;
  } | null>(null);
  const [checking, setChecking] = useState(false);

  function choose(code: string) {
    setError(null);
    setPendingCode(code);
    startTransition(async () => {
      // The typed code is sent, not the previewed price: the server prices
      // the purchase itself.
      const result = await choosePlan(code, applied ? applied.code : null);
      if (!result.ok) setError(result.error);
    });
  }

  async function applyDiscount() {
    setDiscountError(null);
    setApplied(null);
    if (!discountInput.trim()) {
      setDiscountError("Masukkan kode diskon terlebih dahulu.");
      return;
    }
    setChecking(true);
    try {
      // Checked against every plan so each card can show its own price — a
      // code may be restricted to one plan, and the others must say so
      // rather than showing a discount that will not apply.
      const results = await Promise.all(
        plans.map(async (plan) => ({
          plan: plan.code,
          result: await previewDiscount(plan.code, discountInput),
        })),
      );
      const usable = results.filter((entry) => entry.result.ok);
      if (usable.length === 0) {
        const first = results[0]?.result;
        setDiscountError(
          first && !first.ok ? first.error : "Kode diskon tidak berlaku.",
        );
        return;
      }
      const byPlan: Record<
        string,
        { discountIdr: number; priceAfterDiscountIdr: number }
      > = {};
      for (const entry of usable) {
        if (!entry.result.ok) continue;
        byPlan[entry.plan] = {
          discountIdr: entry.result.discountIdr,
          priceAfterDiscountIdr: entry.result.priceAfterDiscountIdr,
        };
      }
      setApplied({ code: discountInput.trim().toUpperCase(), byPlan });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {disabled && (
        <p className="text-sm text-muted-foreground">
          Selesaikan pembayaran yang sedang berjalan sebelum memilih paket
          baru.
        </p>
      )}
      <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
        <Label htmlFor="discount-code">Kode Diskon</Label>
        <div className="flex gap-2">
          <Input
            id="discount-code"
            value={discountInput}
            placeholder="Masukkan kode"
            className="max-w-56 uppercase"
            onChange={(event) => {
              setDiscountInput(event.target.value);
              setApplied(null);
              setDiscountError(null);
            }}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={applyDiscount}
            disabled={checking || disabled}
          >
            {checking ? "Memeriksa…" : "Gunakan"}
          </Button>
        </div>
        {discountError && (
          <p className="text-sm text-destructive">{discountError}</p>
        )}
        {applied && (
          <p className="text-sm text-brand">
            Kode {applied.code} diterapkan.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => {
          const recommended = plan.code === RECOMMENDED_CODE;
          const features = [
            `${plan.maxActiveListings} iklan aktif`,
            `${plan.maxChannels} channel sosial media`,
            "Posting otomatis ke semua channel",
            `${plan.postsPerDay}x posting otomatis per hari`,
            "Statistik posting",
          ];
          return (
            <Card
              key={plan.code}
              className={cn(
                "relative flex flex-col",
                recommended && "border-brand shadow-md ring-1 ring-brand/40",
              )}
            >
              {recommended && (
                <div className="absolute top-0 right-4 -translate-y-1/2">
                  <Badge variant="brand" className="shadow-sm">
                    Rekomendasi
                  </Badge>
                </div>
              )}
              <CardHeader>
                <CardTitle className="text-base">{plan.name}</CardTitle>
              </CardHeader>
              <CardContent className="flex-1">
                <p className="font-heading text-2xl font-extrabold tracking-tight tabular-nums">
                  {formatRupiah(
                    applied?.byPlan[plan.code]?.priceAfterDiscountIdr ??
                      plan.priceIdr,
                  )}
                  <span className="text-sm font-normal text-muted-foreground">
                    /bulan
                  </span>
                </p>
                {applied &&
                  (applied.byPlan[plan.code] ? (
                    // Original, discount and final shown separately — the
                    // agent needs to see what the code was worth, not just a
                    // smaller number.
                    <p className="text-sm text-muted-foreground">
                      <span className="line-through">
                        {formatRupiah(plan.priceIdr)}
                      </span>{" "}
                      <span className="font-semibold text-brand">
                        &minus;{formatRupiah(applied.byPlan[plan.code]!.discountIdr)}
                      </span>
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Kode {applied.code} tidak berlaku untuk paket ini.
                    </p>
                  ))}
                <ul className="mt-4 flex flex-col gap-2 text-sm">
                  {features.map((feature) => (
                    <li key={feature} className="flex items-center gap-2">
                      <Check className="size-4 shrink-0 text-brand" />
                      <span className="text-muted-foreground">{feature}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter>
                <Button
                  className="w-full"
                  variant={recommended ? "default" : "outline"}
                  disabled={disabled || isPending}
                  onClick={() => choose(plan.code)}
                >
                  {isPending && pendingCode === plan.code
                    ? "Memproses..."
                    : "Pilih Paket"}
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
