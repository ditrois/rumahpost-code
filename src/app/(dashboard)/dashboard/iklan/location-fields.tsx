"use client";

import { useEffect, useState } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ListingFormInput } from "@/lib/validators/listing";

interface WilayahOption {
  id: string;
  name: string;
  slug: string;
}

function useWilayahOptions(url: string | null): WilayahOption[] {
  const [fetched, setFetched] = useState<{
    url: string;
    options: WilayahOption[];
  } | null>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    fetch(url)
      .then((response) => (response.ok ? response.json() : []))
      .catch(() => [])
      .then((options: WilayahOption[]) => {
        if (!cancelled) setFetched({ url, options });
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  // Derive instead of clearing state in the effect: results for a previous
  // url (e.g. cities of the previously selected province) are ignored.
  return fetched?.url === url ? fetched.options : [];
}

/** Cascading provinsi → kota → kecamatan selects backed by /api/wilayah. */
export function LocationFields() {
  const {
    control,
    setValue,
    formState: { errors },
  } = useFormContext<ListingFormInput>();
  const provinceId = useWatch({ control, name: "provinceId" });
  const cityId = useWatch({ control, name: "cityId" });
  const districtId = useWatch({ control, name: "districtId" });

  const provinces = useWilayahOptions("/api/wilayah/provinces");
  const cities = useWilayahOptions(
    provinceId ? `/api/wilayah/cities?provinceId=${provinceId}` : null,
  );
  const districts = useWilayahOptions(
    cityId ? `/api/wilayah/districts?cityId=${cityId}` : null,
  );
  const villages = useWilayahOptions(
    districtId ? `/api/wilayah/villages?districtId=${districtId}` : null,
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="provinceId">Provinsi</Label>
        <Controller
          name="provinceId"
          control={control}
          render={({ field }) => (
            <Select
              items={provinces.map((province) => ({
                value: province.id,
                label: province.name,
              }))}
              value={field.value || null}
              onValueChange={(value) => {
                field.onChange(value ?? "");
                setValue("cityId", "");
                setValue("districtId", "");
                setValue("villageId", "");
              }}
            >
              <SelectTrigger
                id="provinceId"
                className="w-full"
                aria-invalid={!!errors.provinceId}
              >
                <SelectValue placeholder="Pilih provinsi" />
              </SelectTrigger>
              <SelectContent>
                {provinces.map((province) => (
                  <SelectItem key={province.id} value={province.id}>
                    {province.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        {errors.provinceId && (
          <p className="text-sm text-destructive">
            {errors.provinceId.message}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="cityId">Kota/Kabupaten</Label>
        <Controller
          name="cityId"
          control={control}
          render={({ field }) => (
            <Select
              items={cities.map((city) => ({
                value: city.id,
                label: city.name,
              }))}
              value={field.value || null}
              onValueChange={(value) => {
                field.onChange(value ?? "");
                setValue("districtId", "");
                setValue("villageId", "");
              }}
              disabled={!provinceId}
            >
              <SelectTrigger
                id="cityId"
                className="w-full"
                aria-invalid={!!errors.cityId}
              >
                <SelectValue placeholder="Pilih kota/kabupaten" />
              </SelectTrigger>
              <SelectContent>
                {cities.map((city) => (
                  <SelectItem key={city.id} value={city.id}>
                    {city.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        {errors.cityId && (
          <p className="text-sm text-destructive">{errors.cityId.message}</p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="districtId">Kecamatan (opsional)</Label>
        <Controller
          name="districtId"
          control={control}
          render={({ field }) => (
            <Select
              items={districts.map((district) => ({
                value: district.id,
                label: district.name,
              }))}
              value={field.value || null}
              onValueChange={(value) => {
                field.onChange(value ?? "");
                setValue("villageId", "");
              }}
              disabled={!cityId}
            >
              <SelectTrigger id="districtId" className="w-full">
                <SelectValue placeholder="Pilih kecamatan" />
              </SelectTrigger>
              <SelectContent>
                {districts.map((district) => (
                  <SelectItem key={district.id} value={district.id}>
                    {district.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="villageId">Desa/Kelurahan (opsional)</Label>
        <Controller
          name="villageId"
          control={control}
          render={({ field }) => (
            <Select
              items={villages.map((village) => ({
                value: village.id,
                label: village.name,
              }))}
              value={field.value || null}
              onValueChange={(value) => field.onChange(value ?? "")}
              disabled={!districtId}
            >
              <SelectTrigger id="villageId" className="w-full">
                <SelectValue placeholder="Pilih desa/kelurahan" />
              </SelectTrigger>
              <SelectContent>
                {villages.map((village) => (
                  <SelectItem key={village.id} value={village.id}>
                    {village.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>
    </div>
  );
}
