"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  PROPERTY_TYPE_SLUGS,
  PROPERTY_TYPE_BY_SLUG,
  PROPERTY_TYPE_LABELS,
} from "@/lib/listing-display";
import { cn } from "@/lib/utils";

const SELECT_CLASS =
  "h-12 w-full rounded-xl border border-input bg-background px-3.5 text-sm font-medium text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export interface CityOption {
  slug: string;
  name: string;
}

/**
 * Hero search: purpose tabs + tipe + kota, navigating to the matching
 * browse path (/jual|sewa/[tipe][/[kota]]). Client-side because the target
 * is a path, not query params.
 */
export function HomeSearchForm({ cities }: { cities: CityOption[] }) {
  const router = useRouter();
  const [purpose, setPurpose] = useState<"jual" | "sewa">("jual");
  const [tipe, setTipe] = useState("rumah");
  const [kota, setKota] = useState("");

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        router.push(`/${purpose}/${tipe}${kota ? `/${kota}` : ""}`);
      }}
      className="w-full max-w-2xl rounded-2xl bg-card p-2.5 shadow-lg"
    >
      <fieldset className="flex gap-1 p-1">
        <legend className="sr-only">Tujuan</legend>
        {(["jual", "sewa"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setPurpose(value)}
            aria-pressed={purpose === value}
            className={cn(
              "flex-1 rounded-lg px-4 py-2.5 text-sm font-bold transition-colors sm:flex-none sm:px-6",
              purpose === value
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {value === "jual" ? "Dijual" : "Disewa"}
          </button>
        ))}
      </fieldset>
      <div className="flex flex-col gap-2 p-1 sm:flex-row">
        <select
          aria-label="Tipe Properti"
          value={tipe}
          onChange={(event) => setTipe(event.target.value)}
          className={cn(SELECT_CLASS, "sm:flex-1")}
        >
          {PROPERTY_TYPE_SLUGS.map((slug) => (
            <option key={slug} value={slug}>
              {PROPERTY_TYPE_LABELS[PROPERTY_TYPE_BY_SLUG[slug]]}
            </option>
          ))}
        </select>
        <select
          aria-label="Kota/Kabupaten"
          value={kota}
          onChange={(event) => setKota(event.target.value)}
          className={cn(SELECT_CLASS, "sm:flex-1")}
        >
          <option value="">Semua Kota</option>
          {cities.map((city) => (
            <option key={city.slug} value={city.slug}>
              {city.name}
            </option>
          ))}
        </select>
        <Button type="submit" size="lg" className="h-12 sm:px-8">
          <Search className="size-4" />
          Cari
        </Button>
      </div>
    </form>
  );
}
