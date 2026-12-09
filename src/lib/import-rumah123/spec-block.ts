import { parseNumeric } from "@/lib/import-rumah123/numeric";
import type { PropertyType } from "@/lib/import-rumah123/row-mapper";
import {
  FACING_DIRECTIONS,
  LAND_ZONES,
  ROAD_ACCESS_OPTIONS,
  WATER_SOURCES,
} from "@/lib/validators/listing";

import type { Certificate } from "@prisma/client";

// Recovers the listing detail fields that the mass-upload format has no
// column for.
//
// The rumah123 template carries only a dozen columns, so the exporter folds
// everything else into the description as a bulleted spec block
// (Rumah123ExportBuilder::buildSpecLines), then a "Keunggulan:" block of
// selling points. Certificate is the clearest example: the sheet's
// `sertifikat` column is written blank on purpose, yet "- Sertifikat: SHM"
// sits right there in the prose. Without this parser an imported listing
// loses every detail an agent would otherwise have filled in by hand.
//
// Values are matched against the same vocabularies the manual listing form
// uses (src/lib/validators/listing.ts) and anything unrecognised is dropped
// rather than guessed — a wrong zone or road access on a published listing
// is worse than an empty one.

export interface SpecDetails {
  priceUnit: "GLOBAL" | "PER_ARE";
  certificate: Certificate | null;
  roadAccess: string | null;
  isCorner: boolean | null;
  landZone: string | null;
  waterSource: string | null;
  facingDirections: string[];
  roadWidthM: number | null;
  frontageWidthM: number | null;
  landLengthM: number | null;
  electricityVa: number | null;
  carportCapacity: number | null;
  sellingPoints: string[];
}

/** Matches the manual form's caps (`stringListField`). */
const MAX_SELLING_POINTS = 10;
const MAX_SELLING_POINT_LENGTH = 200;

const SELLING_POINTS_HEADING = /^keunggulan:?$/i;
/** "- Label: value" */
const LABELLED = /^[-•]\s*([^:]+):\s*(.+)$/;
/** "- Posisi Hook" — a flag line with no value. */
const HOOK_FLAG = /^[-•]\s*posisi\s+hook\s*$/i;
const BULLET = /^[-•]\s*(.+)$/;

/**
 * "Timur Laut" -> "TIMUR_LAUT", "Jalan Setapak" -> "JALAN_SETAPAK".
 * Only used to look values up in a fixed vocabulary, never stored raw.
 */
function toToken(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[.\-/]+/g, " ")
    .replace(/\s+/g, "_");
}

function fromVocabulary(value: string, allowed: readonly string[]): string | null {
  const token = toToken(value);
  return allowed.includes(token) ? token : null;
}

/**
 * A number the manual form would accept. Out-of-range values are dropped
 * instead of clamped: the form would have rejected them outright, and a
 * silently clamped figure reads as though the agent entered it.
 */
function boundedNumber(value: string, min: number, max: number): number | null {
  const parsed = parseNumeric(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

function boundedInt(value: string, min: number, max: number): number | null {
  const parsed = boundedNumber(value, min, max);
  return parsed === null ? null : Math.round(parsed);
}

export function parseSpecBlock(description: string, propertyType: PropertyType): SpecDetails {
  const details: SpecDetails = {
    priceUnit: "GLOBAL",
    certificate: null,
    roadAccess: null,
    isCorner: null,
    landZone: null,
    waterSource: null,
    facingDirections: [],
    roadWidthM: null,
    frontageWidthM: null,
    landLengthM: null,
    electricityVa: null,
    carportCapacity: null,
    sellingPoints: [],
  };

  const lines = description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  // Spec lines and selling points are both "- ..." bullets; the "Keunggulan:"
  // heading is the only thing separating them.
  const headingIndex = lines.findIndex((line) => SELLING_POINTS_HEADING.test(line));
  const specLines = headingIndex === -1 ? lines : lines.slice(0, headingIndex);
  const sellingLines = headingIndex === -1 ? [] : lines.slice(headingIndex + 1);

  const isLand = propertyType === "TANAH";

  for (const line of specLines) {
    if (HOOK_FLAG.test(line)) {
      details.isCorner = true;
      continue;
    }

    const match = LABELLED.exec(line);
    if (!match) continue;
    const label = toToken(match[1]!);
    const value = match[2]!.trim();

    switch (label) {
      case "HARGA":
        // "- Harga: Rp 400.000.000 (Rp 400.000.000 per are)". Per-are pricing
        // is land-only in the manual form, so it is not applied elsewhere.
        if (isLand && /per\s+are/i.test(value)) details.priceUnit = "PER_ARE";
        break;
      case "SERTIFIKAT":
        // The exporter only ever writes SHM, but read the value rather than
        // assuming it, so a hand-edited sheet is not silently mislabelled.
        if (toToken(value) === "SHM") details.certificate = "SHM";
        break;
      case "AKSES_JALAN":
        details.roadAccess = fromVocabulary(value, ROAD_ACCESS_OPTIONS);
        break;
      case "ZONA":
        if (isLand) details.landZone = fromVocabulary(value, LAND_ZONES);
        break;
      case "SUMBER_AIR":
        details.waterSource = fromVocabulary(value, WATER_SOURCES);
        break;
      case "HADAP":
        details.facingDirections = value
          .split(",")
          .map((part) => fromVocabulary(part, FACING_DIRECTIONS))
          .filter((part): part is string => part !== null);
        break;
      case "LEBAR_JALAN":
        details.roadWidthM = boundedNumber(value, 0.1, 100);
        break;
      case "LEBAR_DEPAN":
        details.frontageWidthM = boundedNumber(value, 0.1, 10_000);
        break;
      case "PANJANG":
        details.landLengthM = boundedNumber(value, 0.1, 10_000);
        break;
      case "DAYA_LISTRIK":
        details.electricityVa = boundedInt(value, 0, 10_000_000);
        break;
      case "CARPORT":
        details.carportCapacity = boundedInt(value, 0, 100);
        break;
      default:
        break;
    }
  }

  // The exporter merges selling_points and benefit_tambahan into this one
  // block, so they cannot be told apart again — everything lands in
  // sellingPoints rather than being split on a guess.
  for (const line of sellingLines) {
    const match = BULLET.exec(line);
    if (!match) continue;
    const point = match[1]!.trim();
    if (!point || point.length > MAX_SELLING_POINT_LENGTH) continue;
    details.sellingPoints.push(point);
    if (details.sellingPoints.length === MAX_SELLING_POINTS) break;
  }

  return details;
}
