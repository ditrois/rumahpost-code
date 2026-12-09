import JSZip from "jszip";

import type { Rumah123Sheet } from "@/lib/import-rumah123/types";

/** Raised for whole-ZIP problems (bad archive, missing template) — never
 * for a single row, which always degrades to a per-row report entry instead. */
export class Rumah123ImportError extends Error {}

export interface ZipPhotoFile {
  /** Basename only, e.g. "cover.jpg" (matched against "gambar cover utama"). */
  filename: string;
  buffer: Buffer;
}

export interface LoadedRumah123Zip {
  workbookBuffer: Buffer;
  /** Photo files under `<sheet>/<no>/`, in ZIP entry order. */
  photosFor: (sheet: Rumah123Sheet, no: string) => Promise<ZipPhotoFile[]>;
}

/**
 * Opens a rumah123 mass-upload ZIP: `mass_upload_template.xlsx` at the root,
 * plus `rumah/<no>/*` and `tanah/<no>/*` photo folders (folder name == the
 * row's "no" column). Throws Rumah123ImportError for anything that makes the
 * whole archive unusable; individual rows are never rejected here.
 */
export async function loadRumah123Zip(buffer: Buffer): Promise<LoadedRumah123Zip> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Rumah123ImportError("File yang diunggah bukan ZIP yang valid atau berkas rusak.");
  }

  const xlsxEntry = Object.values(zip.files).find(
    (entry) => !entry.dir && entry.name.toLowerCase().endsWith(".xlsx"),
  );
  if (!xlsxEntry) {
    throw new Rumah123ImportError(
      "Tidak menemukan file template .xlsx (mass_upload_template.xlsx) di dalam ZIP.",
    );
  }
  const workbookBuffer = await xlsxEntry.async("nodebuffer");

  async function photosFor(sheet: Rumah123Sheet, no: string): Promise<ZipPhotoFile[]> {
    const prefix = `${sheet}/${no}/`;
    const entries = Object.values(zip.files).filter(
      (entry) =>
        !entry.dir &&
        entry.name.startsWith(prefix) &&
        !entry.name.slice(prefix.length).includes("/"),
    );
    const files: ZipPhotoFile[] = [];
    for (const entry of entries) {
      const filename = entry.name.slice(prefix.length);
      if (!filename) continue;
      files.push({ filename, buffer: await entry.async("nodebuffer") });
    }
    return files;
  }

  return { workbookBuffer, photosFor };
}
