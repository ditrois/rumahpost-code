import { db } from "@/lib/db";

// Rumah123 mass-upload rows carry no usable region code: `id area` is a
// rumah123-internal district code with no relation to BPS/Kemendagri, the
// codes the rest of RumahPost is seeded with (see prisma/seed-wilayah.ts).
// Location survives only as prose baked into the description's SECOND line,
// e.g. "Dijual Rumah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali" — leaf to
// root after the " di " marker. This module turns that sentence back into
// BPS-scoped ids: `parseLocationLine`/`normalizeLocationParts`/`buildAddress`
// are pure (unit-tested without a database); `resolveLocation` is the only
// impure step, matching hierarchically (province -> city -> district ->
// village) so repeated names elsewhere in Indonesia can't be mismatched.

export interface RawLocationParts {
  village: string | null;
  /** Still carries its "Kec." prefix — normalizeLocationParts strips it. */
  district: string | null;
  /** Still carries its "Kab."/"Kota" prefix. */
  city: string | null;
  province: string | null;
}

export interface NormalizedLocationParts {
  village: string | null;
  district: string | null;
  city: string | null;
  province: string | null;
}

export interface ResolvedLocation {
  provinceId: string;
  cityId: string;
  districtId: string | null;
  villageId: string | null;
}

export type LocationResolution =
  | { ok: true; location: ResolvedLocation }
  | { ok: false; reason: string };

const LOCATION_MARKER = " di ";
const KEC_PREFIX = /^kec\.?\s+/i;
const KAB_PREFIX = /^kab\.?\s+/i;
/**
 * Regency/city segments appear both abbreviated and spelled out: the source
 * location tree stores "Kab. Gianyar" for some regencies and "Kabupaten
 * Gianyar" for others, because the names are hand-entered per node.
 */
const CITY_PREFIX = /^(kabupaten|kab\.?|kota)\s+/i;
/** How a location line opens, e.g. "Dijual Tanah di …". */
const LOCATION_LEAD = /^(dijual|disewakan)\b/i;

/**
 * Parses one candidate line into raw (still-prefixed) parts.
 *
 * Everything after " di " is the location chain walked leaf-to-root, so the
 * province is always last and the city immediately precedes it. Prefixes are
 * used as an anchor when present but are NOT required: real exports contain
 * chains like "Sukawati, Sukawati, Kabupaten Gianyar, Bali" where the
 * district carries no "Kec." at all, so anything that insisted on the
 * prefixes would reject a perfectly good row.
 */
function parseCandidate(line: string): RawLocationParts | null {
  const markerIndex = line.indexOf(LOCATION_MARKER);
  if (markerIndex === -1) return null;

  const remainder = line
    .slice(markerIndex + LOCATION_MARKER.length)
    .replace(/\.+\s*$/, "")
    .trim();
  const parts = remainder
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  // Province + city are the minimum a row must resolve to.
  if (parts.length < 2) return null;

  let cityIndex = parts.findIndex((part) => CITY_PREFIX.test(part));
  // No prefix anywhere (or one on the final segment, which would leave no
  // province): fall back to position, which the leaf-to-root order fixes.
  if (cityIndex === -1 || cityIndex === parts.length - 1) cityIndex = parts.length - 2;

  const province = parts[cityIndex + 1] ?? null;
  if (!province) return null;

  // An explicit "Kec." wins; otherwise the district is simply the segment
  // below the city, and the village the one below that.
  const explicitDistrict = parts.findIndex((part) => KEC_PREFIX.test(part));
  const districtIndex = explicitDistrict !== -1 ? explicitDistrict : cityIndex - 1;
  const district = districtIndex >= 0 ? (parts[districtIndex] ?? null) : null;
  const villageIndex = districtIndex - 1;
  const village = villageIndex >= 0 ? (parts[villageIndex] ?? null) : null;

  return { village, district, city: parts[cityIndex]!, province };
}

/**
 * Finds and parses the location line inside a listing description.
 *
 * The exporter builds the description from sections joined by a BLANK line
 * (title, then location, then specs), so the location is not simply the
 * second line — reading a fixed index lands on the blank separator. Rather
 * than depend on that spacing surviving the xlsx round-trip, this scans the
 * non-empty lines and takes the first that parses.
 *
 * Line 0 is skipped: it is the title, and titles routinely contain " di "
 * themselves ("Tanah 1 Are di Selatan Pasar Sukawati, Gianyar"), which would
 * otherwise parse into a location that does not exist. The exception is a
 * first line that opens like a location line, which is what a property with
 * no title produces.
 */
export function parseLocationLine(description: string): RawLocationParts | null {
  const lines = description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const candidates = LOCATION_LEAD.test(lines[0]!) ? lines : lines.slice(1);
  for (const line of candidates) {
    const parsed = parseCandidate(line);
    if (parsed) return parsed;
  }
  return null;
}

/** Expands "Kab." -> "Kabupaten" and strips "Kec."; "Kota" is left as-is. */
function normalizeCityName(raw: string): string {
  const trimmed = raw.trim();
  return KAB_PREFIX.test(trimmed)
    ? `Kabupaten ${trimmed.replace(KAB_PREFIX, "").trim()}`
    : trimmed;
}

/**
 * Canonicalises raw parsed parts to match the seeded wilayah naming
 * (prisma/seed-wilayah.ts title-cases the source data but keeps the
 * "Kota"/"Kabupaten" prefix on City.name, and District/Village names carry no
 * prefix at all).
 */
export function normalizeLocationParts(raw: RawLocationParts): NormalizedLocationParts {
  return {
    village: raw.village?.trim() || null,
    district: raw.district ? raw.district.replace(KEC_PREFIX, "").trim() : null,
    city: raw.city ? normalizeCityName(raw.city) : null,
    province: raw.province?.trim() || null,
  };
}

/**
 * Human-readable address derived from the normalized location line (the ZIP
 * has no separate address field) — leaf to root, comma-separated, re-adding
 * "Kec." for readability since District.name itself carries no prefix.
 */
export function buildAddress(normalized: NormalizedLocationParts): string {
  const segments: string[] = [];
  if (normalized.village) segments.push(normalized.village);
  if (normalized.district) segments.push(`Kec. ${normalized.district}`);
  if (normalized.city) segments.push(normalized.city);
  if (normalized.province) segments.push(normalized.province);
  return segments.join(", ");
}

/**
 * Hierarchical match against the seeded wilayah tables: province by name,
 * then city scoped to that province, then district scoped to that city, then
 * village scoped to that district. District/village names repeat all over
 * Indonesia (e.g. many villages are named "Saba"), so an unscoped match would
 * silently pick the wrong one — city and below are always queried within
 * their parent's id.
 *
 * Only province + city are mandatory: a row that resolves those two but not
 * the district/village still imports (with districtId/villageId left null),
 * matching the "resolve to at least a province and city" rule. Failing to
 * find the district or village inside the matched city is NOT an error.
 */
export async function resolveLocation(
  normalized: NormalizedLocationParts,
): Promise<LocationResolution> {
  if (!normalized.province) {
    return { ok: false, reason: "Baris lokasi pada deskripsi tidak berisi nama provinsi." };
  }
  const province = await db.province.findFirst({
    where: { name: { equals: normalized.province, mode: "insensitive" } },
    select: { id: true },
  });
  if (!province) {
    return { ok: false, reason: `Provinsi "${normalized.province}" tidak ditemukan.` };
  }

  if (!normalized.city) {
    return {
      ok: false,
      reason: "Baris lokasi pada deskripsi tidak berisi nama kota/kabupaten.",
    };
  }
  const city = await db.city.findFirst({
    where: { provinceId: province.id, name: { equals: normalized.city, mode: "insensitive" } },
    select: { id: true },
  });
  if (!city) {
    return {
      ok: false,
      reason: `Kota/kabupaten "${normalized.city}" tidak ditemukan di provinsi "${normalized.province}".`,
    };
  }

  let districtId: string | null = null;
  if (normalized.district) {
    const district = await db.district.findFirst({
      where: { cityId: city.id, name: { equals: normalized.district, mode: "insensitive" } },
      select: { id: true },
    });
    districtId = district?.id ?? null;
  }

  let villageId: string | null = null;
  if (normalized.village && districtId) {
    const village = await db.village.findFirst({
      where: { districtId, name: { equals: normalized.village, mode: "insensitive" } },
      select: { id: true },
    });
    villageId = village?.id ?? null;
  }

  return { ok: true, location: { provinceId: province.id, cityId: city.id, districtId, villageId } };
}
