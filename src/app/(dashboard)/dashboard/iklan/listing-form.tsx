"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, FormProvider, useForm, useWatch } from "react-hook-form";

import {
  createListing,
  publishListing,
  updateListing,
} from "@/actions/listings";
import { LocationFields } from "@/app/(dashboard)/dashboard/iklan/location-fields";
import { PhotoUploader } from "@/app/(dashboard)/dashboard/iklan/photo-uploader";
import { VideoUploader } from "@/app/(dashboard)/dashboard/iklan/video-uploader";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import {
  listingSchema,
  FACING_DIRECTIONS,
  type ListingFormInput,
  type ListingInput,
} from "@/lib/validators/listing";

const PROPERTY_TYPE_ITEMS = [
  { value: "RUMAH", label: "Rumah" },
  { value: "APARTEMEN", label: "Apartemen" },
  { value: "TANAH", label: "Tanah" },
  { value: "RUKO", label: "Ruko" },
];

const RENT_PERIOD_ITEMS = [
  { value: "PER_BULAN", label: "per Bulan" },
  { value: "PER_TAHUN", label: "per Tahun" },
];

const CERTIFICATE_ITEMS = [
  { value: null, label: "Tidak ada" },
  { value: "SHM", label: "SHM (Sertifikat Hak Milik)" },
  { value: "HGB", label: "HGB (Hak Guna Bangunan)" },
  { value: "HP", label: "HP (Hak Pakai)" },
  { value: "GIRIK", label: "Girik" },
  { value: "LAINNYA", label: "Lainnya" },
];

const PRICE_UNIT_ITEMS = [
  { value: "GLOBAL", label: "Harga Total" },
  { value: "PER_ARE", label: "Harga per Are" },
];

const FACING_DIRECTION_LABELS: Record<
  (typeof FACING_DIRECTIONS)[number],
  string
> = {
  UTARA: "Utara",
  TIMUR_LAUT: "Timur Laut",
  TIMUR: "Timur",
  TENGGARA: "Tenggara",
  SELATAN: "Selatan",
  BARAT_DAYA: "Barat Daya",
  BARAT: "Barat",
  BARAT_LAUT: "Barat Laut",
};

const ROAD_ACCESS_ITEMS = [
  { value: null, label: "Belum tahu" },
  { value: "MOBIL", label: "Mobil" },
  { value: "MOTOR", label: "Motor" },
  { value: "JALAN_SETAPAK", label: "Jalan setapak" },
];

const BOOLEAN_ITEMS = [
  { value: null, label: "Belum tahu" },
  { value: "YA", label: "Ya" },
  { value: "TIDAK", label: "Tidak" },
];

const WATER_SOURCE_ITEMS = [
  { value: null, label: "Belum tahu" },
  { value: "PDAM", label: "PDAM" },
  { value: "SUMUR", label: "Air sumur" },
];

const LAND_ZONE_ITEMS = [
  { value: null, label: "Belum tahu" },
  { value: "KUNING", label: "Kuning" },
  { value: "HIJAU", label: "Hijau" },
  { value: "PINK", label: "Pink" },
  { value: "MERAH", label: "Merah" },
  { value: "UNGU", label: "Ungu" },
  { value: "BIRU", label: "Biru" },
];

const EMPTY_VALUES: ListingFormInput = {
  title: "",
  description: "",
  purpose: "JUAL",
  rentPeriod: "",
  propertyType: "",
  priceIdr: "",
  priceUnit: "GLOBAL",
  bedrooms: "",
  bathrooms: "",
  floors: "",
  landAreaM2: "",
  buildingAreaM2: "",
  facingDirections: [],
  roadWidthM: "",
  roadAccess: "",
  isCorner: "",
  frontageWidthM: "",
  landLengthM: "",
  electricityVa: "",
  waterSource: "",
  carportCapacity: "",
  landZone: "",
  sellingPoints: [],
  additionalBenefits: [],
  videoUrl: "",
  certificate: "",
  provinceId: "",
  cityId: "",
  districtId: "",
  villageId: "",
  address: "",
  latitude: "",
  longitude: "",
  photos: [],
};

function StringListEditor({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string[];
  onChange: (items: string[]) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      {value.map((item, index) => (
        <div key={index} className="flex gap-2">
          <Input
            value={item}
            placeholder={placeholder}
            onChange={(event) => {
              const next = [...value];
              next[index] = event.target.value;
              onChange(next);
            }}
          />
          <Button
            type="button"
            variant="ghost"
            onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
          >
            Hapus
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={value.length >= 10}
        onClick={() => onChange([...value, ""])}
      >
        Tambah
      </Button>
    </div>
  );
}

type ListingFormProps = { agentId: string } & (
  | { mode: "create" }
  | {
      mode: "edit";
      listingId: string;
      defaultValues: ListingFormInput;
      canPublish: boolean;
    }
);

export function ListingForm(props: ListingFormProps) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<ListingFormInput, unknown, ListingInput>({
    resolver: zodResolver(listingSchema),
    defaultValues: props.mode === "edit" ? props.defaultValues : EMPTY_VALUES,
  });
  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = form;

  const purpose = useWatch({ control, name: "purpose" });
  const propertyType = useWatch({ control, name: "propertyType" });
  const priceRaw = useWatch({ control, name: "priceIdr" }) ?? "";
  const priceDigits = priceRaw.replace(/\D/g, "");
  const pricePreview = priceDigits ? formatRupiah(Number(priceDigits)) : null;
  const isLand = propertyType === "TANAH";

  // The resolver output is not sent to the server — actions re-validate the
  // raw input with the same schema, so we submit getValues() verbatim.
  const submitWith = (publish: boolean) =>
    handleSubmit(async () => {
      setServerError(null);
      const raw = getValues();
      const saved =
        props.mode === "create"
          ? await createListing(raw)
          : await updateListing(props.listingId, raw);
      if (!saved.ok) {
        setServerError(saved.error);
        return;
      }
      if (publish) {
        const listingId = props.mode === "edit" ? props.listingId : saved.id;
        const published = listingId
          ? await publishListing(listingId)
          : { ok: false as const, error: "Iklan tidak ditemukan." };
        if (!published.ok) {
          setServerError(published.error);
          return;
        }
      }
      router.push("/dashboard/iklan");
    });

  return (
    <FormProvider {...form}>
      <form onSubmit={submitWith(false)} className="flex flex-col gap-6" noValidate>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Informasi Iklan</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="title">Judul</Label>
              <Input
                id="title"
                aria-invalid={!!errors.title}
                placeholder="Contoh: Rumah Minimalis 2 Lantai di Kemang"
                {...register("title")}
              />
              {errors.title && (
                <p className="text-sm text-destructive">{errors.title.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="description">Deskripsi</Label>
              <Textarea
                id="description"
                rows={6}
                aria-invalid={!!errors.description}
                placeholder="Jelaskan keunggulan properti, kondisi, dan lingkungan sekitar"
                {...register("description")}
              />
              {errors.description && (
                <p className="text-sm text-destructive">
                  {errors.description.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label>Tujuan</Label>
              <Controller
                name="purpose"
                control={control}
                render={({ field }) => (
                  <RadioGroup
                    value={field.value}
                    onValueChange={(value) => {
                      field.onChange(value);
                      if (value === "JUAL") setValue("rentPeriod", "");
                    }}
                    className="flex w-auto gap-6"
                  >
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="JUAL" id="purpose-jual" />
                      <Label htmlFor="purpose-jual">Dijual</Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="SEWA" id="purpose-sewa" />
                      <Label htmlFor="purpose-sewa">Disewa</Label>
                    </div>
                  </RadioGroup>
                )}
              />
            </div>

            {purpose === "SEWA" && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="rentPeriod">Periode Sewa</Label>
                <Controller
                  name="rentPeriod"
                  control={control}
                  render={({ field }) => (
                    <Select
                      items={RENT_PERIOD_ITEMS}
                      value={field.value || null}
                      onValueChange={(value) => field.onChange(value ?? "")}
                    >
                      <SelectTrigger
                        id="rentPeriod"
                        className="w-full sm:w-60"
                        aria-invalid={!!errors.rentPeriod}
                      >
                        <SelectValue placeholder="Pilih periode sewa" />
                      </SelectTrigger>
                      <SelectContent>
                        {RENT_PERIOD_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.rentPeriod && (
                  <p className="text-sm text-destructive">
                    {errors.rentPeriod.message}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Label htmlFor="propertyType">Tipe Properti</Label>
              <Controller
                name="propertyType"
                control={control}
                render={({ field }) => (
                  <Select
                    items={PROPERTY_TYPE_ITEMS}
                    value={field.value || null}
                    onValueChange={(value) => {
                      field.onChange(value ?? "");
                      if (value !== "TANAH") {
                        setValue("priceUnit", "GLOBAL");
                        setValue("landZone", "");
                      }
                    }}
                  >
                    <SelectTrigger
                      id="propertyType"
                      className="w-full sm:w-60"
                      aria-invalid={!!errors.propertyType}
                    >
                      <SelectValue placeholder="Pilih tipe properti" />
                    </SelectTrigger>
                    <SelectContent>
                      {PROPERTY_TYPE_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.propertyType && (
                <p className="text-sm text-destructive">
                  {errors.propertyType.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="priceIdr">
                Harga{purpose === "SEWA" ? " Sewa" : ""} (Rp)
              </Label>
              <Input
                id="priceIdr"
                inputMode="numeric"
                aria-invalid={!!errors.priceIdr}
                placeholder="1500000000"
                {...register("priceIdr")}
              />
              {pricePreview && (
                <p className="font-heading text-lg font-extrabold tracking-tight text-brand tabular-nums">
                  {pricePreview}
                </p>
              )}
              {errors.priceIdr && (
                <p className="text-sm text-destructive">
                  {errors.priceIdr.message}
                </p>
              )}
            </div>

            {isLand && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="priceUnit">Satuan Harga</Label>
                <Controller
                  name="priceUnit"
                  control={control}
                  render={({ field }) => (
                    <Select
                      items={PRICE_UNIT_ITEMS}
                      value={field.value}
                      onValueChange={(value) => field.onChange(value ?? "GLOBAL")}
                    >
                      <SelectTrigger id="priceUnit" className="w-full sm:w-60">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRICE_UNIT_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.priceUnit && (
                  <p className="text-sm text-destructive">
                    {errors.priceUnit.message}
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Detail Properti</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-3">
              {!isLand && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="bedrooms">Kamar Tidur</Label>
                  <Input
                    id="bedrooms"
                    inputMode="numeric"
                    aria-invalid={!!errors.bedrooms}
                    {...register("bedrooms")}
                  />
                  {errors.bedrooms && (
                    <p className="text-sm text-destructive">
                      {errors.bedrooms.message}
                    </p>
                  )}
                </div>
              )}
              {!isLand && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="bathrooms">Kamar Mandi</Label>
                  <Input
                    id="bathrooms"
                    inputMode="numeric"
                    aria-invalid={!!errors.bathrooms}
                    {...register("bathrooms")}
                  />
                  {errors.bathrooms && (
                    <p className="text-sm text-destructive">
                      {errors.bathrooms.message}
                    </p>
                  )}
                </div>
              )}
              {!isLand && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="floors">Jumlah Lantai</Label>
                  <Input
                    id="floors"
                    inputMode="numeric"
                    aria-invalid={!!errors.floors}
                    {...register("floors")}
                  />
                  {errors.floors && (
                    <p className="text-sm text-destructive">
                      {errors.floors.message}
                    </p>
                  )}
                </div>
              )}
              <div className="flex flex-col gap-2">
                <Label htmlFor="landAreaM2">Luas Tanah (m&sup2;)</Label>
                <Input
                  id="landAreaM2"
                  inputMode="numeric"
                  aria-invalid={!!errors.landAreaM2}
                  {...register("landAreaM2")}
                />
                {errors.landAreaM2 && (
                  <p className="text-sm text-destructive">
                    {errors.landAreaM2.message}
                  </p>
                )}
              </div>
              {!isLand && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="buildingAreaM2">Luas Bangunan (m&sup2;)</Label>
                  <Input
                    id="buildingAreaM2"
                    inputMode="numeric"
                    aria-invalid={!!errors.buildingAreaM2}
                    {...register("buildingAreaM2")}
                  />
                  {errors.buildingAreaM2 && (
                    <p className="text-sm text-destructive">
                      {errors.buildingAreaM2.message}
                    </p>
                  )}
                </div>
              )}
              <div className="flex flex-col gap-2">
                <Label htmlFor="certificate">Sertifikat (opsional)</Label>
                <Controller
                  name="certificate"
                  control={control}
                  render={({ field }) => (
                    <Select
                      items={CERTIFICATE_ITEMS}
                      value={field.value || null}
                      onValueChange={(value) => field.onChange(value ?? "")}
                    >
                      <SelectTrigger id="certificate" className="w-full">
                        <SelectValue placeholder="Pilih sertifikat" />
                      </SelectTrigger>
                      <SelectContent>
                        {CERTIFICATE_ITEMS.map((item) => (
                          <SelectItem key={item.label} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Spesifikasi Tambahan</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <Controller
              name="facingDirections"
              control={control}
              render={({ field }) => (
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-sm font-medium">Hadap ke</legend>
                  <div className="grid gap-2 sm:grid-cols-4">
                    {FACING_DIRECTIONS.map((direction) => {
                      const directions = field.value ?? [];
                      return (
                      <label
                        key={direction}
                        className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={directions.includes(direction)}
                          onChange={(event) =>
                            field.onChange(
                              event.target.checked
                                ? [...directions, direction]
                                : directions.filter((value) => value !== direction),
                            )
                          }
                        />
                        {FACING_DIRECTION_LABELS[direction]}
                      </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="roadWidthM">Lebar Jalan (m)</Label>
                <Input
                  id="roadWidthM"
                  inputMode="decimal"
                  aria-invalid={!!errors.roadWidthM}
                  placeholder="4"
                  {...register("roadWidthM")}
                />
                {errors.roadWidthM && (
                  <p className="text-sm text-destructive">
                    {errors.roadWidthM.message}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="roadAccess">Akses Jalan</Label>
                <Controller
                  name="roadAccess"
                  control={control}
                  render={({ field }) => (
                    <Select
                      items={ROAD_ACCESS_ITEMS}
                      value={field.value || null}
                      onValueChange={(value) => field.onChange(value ?? "")}
                    >
                      <SelectTrigger id="roadAccess" className="w-full">
                        <SelectValue placeholder="Pilih akses jalan" />
                      </SelectTrigger>
                      <SelectContent>
                        {ROAD_ACCESS_ITEMS.map((item) => (
                          <SelectItem key={item.label} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="isCorner">Hook</Label>
                <Controller
                  name="isCorner"
                  control={control}
                  render={({ field }) => (
                    <Select
                      items={BOOLEAN_ITEMS}
                      value={field.value || null}
                      onValueChange={(value) => field.onChange(value ?? "")}
                    >
                      <SelectTrigger id="isCorner" className="w-full">
                        <SelectValue placeholder="Pilih status hook" />
                      </SelectTrigger>
                      <SelectContent>
                        {BOOLEAN_ITEMS.map((item) => (
                          <SelectItem key={item.label} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="frontageWidthM">Lebar Depan (m)</Label>
                <Input
                  id="frontageWidthM"
                  inputMode="decimal"
                  aria-invalid={!!errors.frontageWidthM}
                  placeholder="10"
                  {...register("frontageWidthM")}
                />
                {errors.frontageWidthM && (
                  <p className="text-sm text-destructive">
                    {errors.frontageWidthM.message}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="landLengthM">Panjang Tanah (m)</Label>
                <Input
                  id="landLengthM"
                  inputMode="decimal"
                  aria-invalid={!!errors.landLengthM}
                  placeholder="20"
                  {...register("landLengthM")}
                />
                {errors.landLengthM && (
                  <p className="text-sm text-destructive">
                    {errors.landLengthM.message}
                  </p>
                )}
              </div>
              {isLand && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="landZone">Zona Tanah</Label>
                  <Controller
                    name="landZone"
                    control={control}
                    render={({ field }) => (
                      <Select
                        items={LAND_ZONE_ITEMS}
                        value={field.value || null}
                        onValueChange={(value) => field.onChange(value ?? "")}
                      >
                        <SelectTrigger id="landZone" className="w-full">
                          <SelectValue placeholder="Pilih zona tanah" />
                        </SelectTrigger>
                        <SelectContent>
                          {LAND_ZONE_ITEMS.map((item) => (
                            <SelectItem key={item.label} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              )}
              {!isLand && (
                <>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="electricityVa">Daya Listrik (VA)</Label>
                    <Input
                      id="electricityVa"
                      inputMode="numeric"
                      aria-invalid={!!errors.electricityVa}
                      placeholder="2200"
                      {...register("electricityVa")}
                    />
                    {errors.electricityVa && (
                      <p className="text-sm text-destructive">
                        {errors.electricityVa.message}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="waterSource">Sumber Air</Label>
                    <Controller
                      name="waterSource"
                      control={control}
                      render={({ field }) => (
                        <Select
                          items={WATER_SOURCE_ITEMS}
                          value={field.value || null}
                          onValueChange={(value) => field.onChange(value ?? "")}
                        >
                          <SelectTrigger id="waterSource" className="w-full">
                            <SelectValue placeholder="Pilih sumber air" />
                          </SelectTrigger>
                          <SelectContent>
                            {WATER_SOURCE_ITEMS.map((item) => (
                              <SelectItem key={item.label} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="carportCapacity">Jumlah Carport</Label>
                    <Input
                      id="carportCapacity"
                      inputMode="numeric"
                      aria-invalid={!!errors.carportCapacity}
                      placeholder="1"
                      {...register("carportCapacity")}
                    />
                    {errors.carportCapacity && (
                      <p className="text-sm text-destructive">
                        {errors.carportCapacity.message}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Detail Pemasaran</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Controller
              name="sellingPoints"
              control={control}
              render={({ field }) => (
                <StringListEditor
                  label="Selling Points"
                  placeholder="Contoh: 2 menit dari Stadion Dipta"
                  value={field.value ?? []}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              name="additionalBenefits"
              control={control}
              render={({ field }) => (
                <StringListEditor
                  label="Benefit Tambahan"
                  placeholder="Contoh: Gratis AC"
                  value={field.value ?? []}
                  onChange={field.onChange}
                />
              )}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Lokasi</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <LocationFields />
            <div className="flex flex-col gap-2">
              <Label htmlFor="address">Alamat</Label>
              <Textarea
                id="address"
                rows={3}
                aria-invalid={!!errors.address}
                placeholder="Nama jalan, nomor, dan patokan terdekat"
                {...register("address")}
              />
              {errors.address && (
                <p className="text-sm text-destructive">
                  {errors.address.message}
                </p>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="latitude">Latitude (opsional)</Label>
                <Input
                  id="latitude"
                  inputMode="decimal"
                  aria-invalid={!!errors.latitude}
                  placeholder="-6.2607"
                  {...register("latitude")}
                />
                {errors.latitude && (
                  <p className="text-sm text-destructive">
                    {errors.latitude.message}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="longitude">Longitude (opsional)</Label>
                <Input
                  id="longitude"
                  inputMode="decimal"
                  aria-invalid={!!errors.longitude}
                  placeholder="106.8138"
                  {...register("longitude")}
                />
                {errors.longitude && (
                  <p className="text-sm text-destructive">
                    {errors.longitude.message}
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Foto</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Controller
              name="photos"
              control={control}
              render={({ field }) => (
                <PhotoUploader
                  value={field.value}
                  onChange={field.onChange}
                  agentId={props.agentId}
                />
              )}
            />
            {errors.photos && (
              <p className="text-sm text-destructive">{errors.photos.message}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Video Properti</CardTitle>
          </CardHeader>
          <CardContent>
            <Controller
              name="videoUrl"
              control={control}
              render={({ field }) => (
                <VideoUploader
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  agentId={props.agentId}
                />
              )}
            />
            {errors.videoUrl && (
              <p className="mt-2 text-sm text-destructive">
                {errors.videoUrl.message}
              </p>
            )}
          </CardContent>
        </Card>

        {serverError && (
          <p role="alert" className="text-sm text-destructive">
            {serverError}
          </p>
        )}

        <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-3 border-t border-border bg-background/90 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting
              ? "Menyimpan..."
              : props.mode === "create"
                ? "Simpan Draf"
                : "Simpan Perubahan"}
          </Button>
          {props.mode === "edit" && props.canPublish && (
            <Button
              type="button"
              variant="secondary"
              disabled={isSubmitting}
              onClick={submitWith(true)}
            >
              Terbitkan
            </Button>
          )}
        </div>
      </form>
    </FormProvider>
  );
}
