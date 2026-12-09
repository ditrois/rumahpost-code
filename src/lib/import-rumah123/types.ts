// Shared types for the Rumah123 mass-upload ZIP importer. Split out so
// location.ts, row-mapper.ts, photos.ts and run-import.ts can reference the
// same shapes without a circular import.

export const RUMAH123_SHEETS = ["rumah", "tanah"] as const;
export type Rumah123Sheet = (typeof RUMAH123_SHEETS)[number];

/** One raw data row keyed by its (trimmed, lower-cased) column header. */
export type RawRow = Record<string, string>;

export type RowOutcome = "published" | "draft" | "failed";

export interface RowReport {
  sheet: Rumah123Sheet;
  /** The row's "no" column — also the ZIP folder name for its photos. */
  no: string;
  title: string | null;
  outcome: RowOutcome;
  listingId?: string;
  /** Failure cause, or an informational note for a row imported as DRAFT. */
  reason?: string;
}

export interface ImportSummary {
  totalRows: number;
  published: number;
  draft: number;
  failed: number;
}

export interface ImportReport {
  summary: ImportSummary;
  rows: RowReport[];
}

export type ImportRumah123Result =
  | { ok: true; report: ImportReport }
  | { ok: false; error: string };
