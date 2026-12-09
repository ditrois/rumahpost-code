import { z } from "zod";

// Wire format for POST /api/integrations/property/sync.
//
// Vocabularies are RumahPost's, translated by property (see the contract).
// Validating strictly here means an unmapped value surfaces as a rejected
// property with a reason, rather than silently becoming bad data.

const PROPERTY_TYPES = ["RUMAH", "APARTEMEN", "TANAH", "RUKO"] as const;
const PURPOSES = ["JUAL", "SEWA"] as const;
const PRICE_UNITS = ["GLOBAL", "PER_ARE"] as const;
const CERTIFICATES = ["SHM", "HGB", "HP", "GIRIK", "LAINNYA"] as const;
const ROAD_ACCESS = ["MOBIL", "MOTOR", "JALAN_SETAPAK"] as const;
const WATER_SOURCES = ["PDAM", "SUMUR"] as const;
const LAND_ZONES = ["KUNING", "HIJAU", "PINK", "MERAH", "UNGU", "BIRU"] as const;
const FACING = [
  "UTARA",
  "TIMUR_LAUT",
  "TIMUR",
  "TENGGARA",
  "SELATAN",
  "BARAT_DAYA",
  "BARAT",
  "BARAT_LAUT",
] as const;

/**
 * An unrecognised enum value drops that FIELD and keeps the property, rather
 * than failing it — the same rule the ZIP importer follows. A new road-access
 * value in property must not make a listing vanish from RumahPost.
 */
function lenientEnum<T extends readonly [string, ...string[]]>(values: T) {
  return z
    .string()
    .nullish()
    .transform((value) =>
      value && (values as readonly string[]).includes(value) ? value : null,
    );
}

const specsSchema = z.object({
  landAreaM2: z.number().int().nonnegative().nullish(),
  buildingAreaM2: z.number().int().nonnegative().nullish(),
  bedrooms: z.number().int().nonnegative().nullish(),
  bathrooms: z.number().int().nonnegative().nullish(),
  floors: z.number().int().nonnegative().nullish(),
  carportCapacity: z.number().int().nonnegative().nullish(),
  electricityVa: z.number().int().nonnegative().nullish(),
  waterSource: lenientEnum(WATER_SOURCES),
  facingDirections: z
    .array(z.string())
    .nullish()
    .transform((values) =>
      (values ?? []).filter((value) =>
        (FACING as readonly string[]).includes(value),
      ),
    ),
  roadWidthM: z.number().nonnegative().nullish(),
  roadAccess: lenientEnum(ROAD_ACCESS),
  frontageWidthM: z.number().nonnegative().nullish(),
  landLengthM: z.number().nonnegative().nullish(),
  isCorner: z.boolean().nullish(),
  landZone: lenientEnum(LAND_ZONES),
  certificate: lenientEnum(CERTIFICATES),
});

const photoSchema = z.object({
  url: z.string().url().startsWith("https://", "Photo URL must be https"),
  sortOrder: z.number().int().nonnegative(),
  isCover: z.boolean(),
});

export const propertySchema = z.object({
  sourcePropertyId: z.string().min(1).max(64),
  status: z.string().min(1),
  priority: z.string().nullish(),
  verifiedAt: z.string().nullish(),
  updatedAt: z.string().nullish(),

  title: z.string().min(1).max(200),
  description: z.string().default(""),
  purpose: z.enum(PURPOSES),
  propertyType: z.enum(PROPERTY_TYPES),
  priceIdr: z.number().int().positive(),
  priceUnit: z.enum(PRICE_UNITS).default("GLOBAL"),

  location: z.object({
    province: z.string().min(1),
    city: z.string().min(1),
    district: z.string().nullish(),
    village: z.string().nullish(),
  }),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),

  specs: specsSchema,
  sellingPoints: z.array(z.string()).max(10).default([]),
  additionalBenefits: z.array(z.string()).max(10).default([]),
  // Cap matches listingSchema, so a synced listing can be edited by hand
  // afterwards without the form rejecting it.
  photos: z.array(photoSchema).max(20).default([]),
  videoUrl: z.string().url().nullish(),
});

export const syncPayloadSchema = z.object({
  mode: z.enum(["full", "partial"]),
  properties: z.array(propertySchema).max(500),
});

export type SyncProperty = z.infer<typeof propertySchema>;
export type SyncPayload = z.infer<typeof syncPayloadSchema>;

/** Why a property was kept out of RumahPost entirely. */
export type RejectionReason =
  | "LOCATION_UNRESOLVED"
  | "NO_PHOTOS"
  | "INVALID_PRICE"
  | "UNSUPPORTED_PROPERTY_TYPE";

export interface SyncResponse {
  synced: number;
  selected: number;
  archived: number;
  rejected: { sourcePropertyId: string; reason: RejectionReason }[];
  plan: { code: string; maxActiveListings: number } | null;
}
