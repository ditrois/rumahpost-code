import { z } from "zod";

// Mirrors of the Prisma enums, kept as string literals so this module (and the
// client-side form using it) never imports @prisma/client.
export const LISTING_PURPOSES = ["JUAL", "SEWA"] as const;
export const RENT_PERIODS = ["PER_BULAN", "PER_TAHUN"] as const;
export const PROPERTY_TYPES = ["RUMAH", "APARTEMEN", "TANAH", "RUKO"] as const;
export const CERTIFICATES = ["SHM", "HGB", "HP", "GIRIK", "LAINNYA"] as const;
export const PRICE_UNITS = ["GLOBAL", "PER_ARE"] as const;
export const FACING_DIRECTIONS = [
  "UTARA",
  "TIMUR_LAUT",
  "TIMUR",
  "TENGGARA",
  "SELATAN",
  "BARAT_DAYA",
  "BARAT",
  "BARAT_LAUT",
] as const;
export const ROAD_ACCESS_OPTIONS = ["MOBIL", "MOTOR", "JALAN_SETAPAK"] as const;
export const WATER_SOURCES = ["PDAM", "SUMUR"] as const;
export const LAND_ZONES = ["KUNING", "HIJAU", "PINK", "MERAH", "UNGU", "BIRU"] as const;

/**
 * Optional integer entered as text: "" -> undefined, otherwise must be a
 * whole number within [min, max].
 */
function optionalIntField(label: string, min: number, max: number) {
  return z
    .string()
    .optional()
    .transform((value, ctx) => {
      const trimmed = value?.trim();
      if (!trimmed) return undefined;
      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        ctx.addIssue({
          code: "custom",
          message: `${label} harus bilangan bulat antara ${min} dan ${max}`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

/** Optional decimal entered as text: "" -> undefined, otherwise bounded. */
function optionalNumberField(label: string, min: number, max: number) {
  return z
    .string()
    .optional()
    .transform((value, ctx) => {
      const trimmed = value?.trim().replace(",", ".");
      if (!trimmed) return undefined;
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
        ctx.addIssue({
          code: "custom",
          message: `${label} harus berupa angka antara ${min} dan ${max}`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

function optionalBooleanField(label: string) {
  return z
    .string()
    .nullish()
    .transform((value, ctx) => {
      if (!value) return null;
      if (value === "YA") return true;
      if (value === "TIDAK") return false;
      ctx.addIssue({ code: "custom", message: `${label} tidak valid` });
      return z.NEVER;
    });
}

function stringListField(label: string) {
  return z
    .array(z.string())
    .max(10, `${label} maksimal 10 item`)
    .transform((items) => items.map((item) => item.trim()).filter(Boolean))
    .refine((items) => items.every((item) => item.length <= 200), {
      message: `Setiap ${label.toLowerCase()} maksimal 200 karakter`,
    });
}

const optionalVideoUrlField = z
  .string()
  .nullish()
  .transform((value) => (value?.trim() ? value.trim() : null))
  .pipe(z.url("URL video tidak valid").nullable());

/** Optional coordinate entered as text: "" -> undefined, else in range. */
function coordinateField(label: string, min: number, max: number) {
  return z
    .string()
    .optional()
    .transform((value, ctx) => {
      const trimmed = value?.trim();
      if (!trimmed) return undefined;
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
        ctx.addIssue({
          code: "custom",
          message: `${label} harus berada di antara ${min} dan ${max}`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

/** Optional enum from a select where "" means unset; unset stores null. */
function optionalEnumField<const T extends readonly [string, ...string[]]>(
  values: T,
  message: string,
) {
  return z
    .string()
    .nullish()
    .transform((value) => (value ? value : null))
    .pipe(z.enum(values, message).nullable());
}

const priceIdrField = z
  .string("Harga wajib diisi")
  .transform((value, ctx) => {
    // Tolerate id-ID thousand separators, but only when the dots form real
    // groups of three ("1.500.000.000") — a lone dot is a decimal, not valid.
    const compact = value.trim().replace(/\s/g, "");
    const digits = /^\d{1,3}(\.\d{3})+$/.test(compact)
      ? compact.replace(/\./g, "")
      : compact;
    if (!digits) {
      ctx.addIssue({ code: "custom", message: "Harga wajib diisi" });
      return z.NEVER;
    }
    if (!/^\d+$/.test(digits)) {
      ctx.addIssue({
        code: "custom",
        message: "Harga harus berupa angka bulat",
      });
      return z.NEVER;
    }
    const parsed = Number(digits);
    if (parsed <= 0) {
      ctx.addIssue({ code: "custom", message: "Harga harus lebih dari 0" });
      return z.NEVER;
    }
    if (parsed > 1e15) {
      ctx.addIssue({
        code: "custom",
        message: "Harga melebihi batas maksimum",
      });
      return z.NEVER;
    }
    return parsed;
  });

/**
 * Hostname, or null when the value is not a parseable URL.
 *
 * Zod keeps running refinements after an earlier check has already failed, so
 * a bare `new URL(value)` inside one throws on malformed input — which made
 * `safeParse` itself throw instead of returning a failure, turning a bad photo
 * URL into a 500 rather than a validation error.
 */
function hostnameOf(value: string): string | null {
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

export const listingPhotoSchema = z.object({
  cloudinaryPublicId: z.string().min(1, "Foto tidak valid"),
  secureUrl: z
    .url("URL foto tidak valid")
    .refine((value) => hostnameOf(value) === "res.cloudinary.com", {
      message: "URL foto harus berasal dari Cloudinary",
    }),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const listingSchema = z
  .object({
    title: z
      .string("Judul wajib diisi")
      .trim()
      .min(10, "Judul minimal 10 karakter")
      .max(100, "Judul maksimal 100 karakter"),
    description: z
      .string("Deskripsi wajib diisi")
      .trim()
      .min(30, "Deskripsi minimal 30 karakter")
      .max(5000, "Deskripsi maksimal 5000 karakter"),
    purpose: z.enum(LISTING_PURPOSES, "Tujuan iklan wajib dipilih"),
    rentPeriod: optionalEnumField(RENT_PERIODS, "Periode sewa tidak valid"),
    propertyType: z
      .string("Tipe properti wajib dipilih")
      .min(1, "Tipe properti wajib dipilih")
      .pipe(z.enum(PROPERTY_TYPES, "Tipe properti tidak valid")),
    priceIdr: priceIdrField,
    priceUnit: z.enum(PRICE_UNITS, "Satuan harga tidak valid").default("GLOBAL"),
    bedrooms: optionalIntField("Kamar tidur", 0, 50),
    bathrooms: optionalIntField("Kamar mandi", 0, 50),
    floors: optionalIntField("Jumlah lantai", 0, 50),
    landAreaM2: optionalIntField("Luas tanah", 1, 1_000_000),
    buildingAreaM2: optionalIntField("Luas bangunan", 1, 1_000_000),
    facingDirections: z
      .array(z.enum(FACING_DIRECTIONS, "Arah hadap tidak valid"))
      .max(8, "Arah hadap maksimal 8")
      .default([]),
    roadWidthM: optionalNumberField("Lebar jalan", 0.1, 100),
    roadAccess: optionalEnumField(ROAD_ACCESS_OPTIONS, "Akses jalan tidak valid"),
    isCorner: optionalBooleanField("Pilihan hook"),
    frontageWidthM: optionalNumberField("Lebar depan", 0.1, 10_000),
    landLengthM: optionalNumberField("Panjang tanah", 0.1, 10_000),
    electricityVa: optionalIntField("Daya listrik", 0, 10_000_000),
    waterSource: optionalEnumField(WATER_SOURCES, "Sumber air tidak valid"),
    carportCapacity: optionalIntField("Jumlah carport", 0, 100),
    landZone: optionalEnumField(LAND_ZONES, "Zona tanah tidak valid"),
    sellingPoints: stringListField("Selling points").default([]),
    additionalBenefits: stringListField("Benefit tambahan").default([]),
    videoUrl: optionalVideoUrlField,
    certificate: optionalEnumField(CERTIFICATES, "Sertifikat tidak valid"),
    provinceId: z
      .string("Provinsi wajib dipilih")
      .min(1, "Provinsi wajib dipilih"),
    cityId: z
      .string("Kota/kabupaten wajib dipilih")
      .min(1, "Kota/kabupaten wajib dipilih"),
    districtId: z
      .string()
      .nullish()
      .transform((value) => (value?.trim() ? value.trim() : null)),
    villageId: z
      .string()
      .nullish()
      .transform((value) => (value?.trim() ? value.trim() : null)),
    address: z
      .string("Alamat wajib diisi")
      .trim()
      .min(10, "Alamat minimal 10 karakter")
      .max(500, "Alamat maksimal 500 karakter"),
    latitude: coordinateField("Latitude", -90, 90),
    longitude: coordinateField("Longitude", -180, 180),
    photos: z.array(listingPhotoSchema).max(20, "Maksimal 20 foto"),
  })
  .superRefine((data, ctx) => {
    if (data.purpose === "SEWA" && data.rentPeriod === null) {
      ctx.addIssue({
        code: "custom",
        path: ["rentPeriod"],
        message: "Periode sewa wajib dipilih untuk iklan sewa",
      });
    }
    if (data.purpose === "JUAL" && data.rentPeriod !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["rentPeriod"],
        message: "Periode sewa hanya untuk iklan sewa",
      });
    }
    if (data.propertyType !== "TANAH" && data.priceUnit === "PER_ARE") {
      ctx.addIssue({
        code: "custom",
        path: ["priceUnit"],
        message: "Harga per are hanya tersedia untuk tanah",
      });
    }
    if (data.propertyType !== "TANAH" && data.landZone !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["landZone"],
        message: "Zona tanah hanya tersedia untuk properti tanah",
      });
    }
    if ((data.latitude === undefined) !== (data.longitude === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [data.latitude === undefined ? "latitude" : "longitude"],
        message: "Latitude dan longitude harus diisi bersamaan",
      });
    }
  });

/** Raw form values (react-hook-form field types). */
export type ListingFormInput = z.input<typeof listingSchema>;
/** Parsed values the server actions receive after validation. */
export type ListingInput = z.output<typeof listingSchema>;
export type ListingPhotoInput = z.infer<typeof listingPhotoSchema>;
