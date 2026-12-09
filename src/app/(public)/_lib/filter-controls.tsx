// Server-rendered controls for the GET filter forms (no client JS needed).

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BrowseFilters } from "@/lib/listing-query";
import { cn } from "@/lib/utils";

export const NATIVE_SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm font-medium text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export interface SelectOption {
  value: string;
  label: string;
}

export function SelectField({
  id,
  label,
  defaultValue,
  placeholder,
  options,
  name = id,
}: {
  id: string;
  label: string;
  defaultValue: string;
  placeholder: string;
  options: SelectOption[];
  name?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue}
        className={cn(NATIVE_SELECT_CLASS)}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const KAMAR_OPTIONS: SelectOption[] = [1, 2, 3, 4, 5].map((n) => ({
  value: String(n),
  label: `${n}+`,
}));

const URUTKAN_OPTIONS: SelectOption[] = [
  { value: "harga-terendah", label: "Harga Terendah" },
  { value: "harga-tertinggi", label: "Harga Tertinggi" },
];

/** Filters shared by the browse pages and /cari: price range, kamar, sort. */
export function SharedFilterFields({ filters }: { filters: BrowseFilters }) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <Label htmlFor="harga-min">Harga Minimum (Rp)</Label>
        <Input
          id="harga-min"
          name="harga-min"
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="0"
          defaultValue={filters["harga-min"] ?? ""}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="harga-max">Harga Maksimum (Rp)</Label>
        <Input
          id="harga-max"
          name="harga-max"
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="Tanpa batas"
          defaultValue={filters["harga-max"] ?? ""}
        />
      </div>
      <SelectField
        id="kamar"
        label="Kamar Tidur"
        defaultValue={filters.kamar !== undefined ? String(filters.kamar) : ""}
        placeholder="Semua"
        options={KAMAR_OPTIONS}
      />
      <SelectField
        id="urutkan"
        label="Urutkan"
        defaultValue={filters.urutkan === "terbaru" ? "" : filters.urutkan}
        placeholder="Terbaru"
        options={URUTKAN_OPTIONS}
      />
    </>
  );
}
