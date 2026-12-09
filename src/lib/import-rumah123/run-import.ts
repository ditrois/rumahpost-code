import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";
import { buildAddress, normalizeLocationParts, parseLocationLine, resolveLocation } from "@/lib/import-rumah123/location";
import { MAX_ROWS_PER_IMPORT, MAX_ZIP_BYTES } from "@/lib/import-rumah123/limits";
import { uploadRowPhotos } from "@/lib/import-rumah123/photos";
import { mapRow } from "@/lib/import-rumah123/row-mapper";
import { parseSpecBlock } from "@/lib/import-rumah123/spec-block";
import { RUMAH123_SHEETS } from "@/lib/import-rumah123/types";
import type { ImportRumah123Result, RawRow, RowReport, Rumah123Sheet } from "@/lib/import-rumah123/types";
import { loadRumah123Zip, Rumah123ImportError } from "@/lib/import-rumah123/zip";
import { buildListingSlug } from "@/lib/listing-slug";
import { logger } from "@/lib/logger";
import { requireActiveSubscription, SubscriptionRequiredError } from "@/lib/subscription";
import { readSheetRows } from "@/lib/import-rumah123/workbook";

const NO_PHOTOS_REASON = "Tidak ada foto ditemukan untuk baris ini; disimpan sebagai draf.";
const QUOTA_REASON =
  "Kuota iklan aktif pada paket langganan Anda sudah penuh; disimpan sebagai draf.";
const NO_LOCATION_LINE_REASON =
  'Baris kedua deskripsi tidak berisi format lokasi yang dikenali ("... di <lokasi>").';

/**
 * Imports a Rumah123 mass-upload ZIP for one agent. Plain module (not
 * "use server") per the pattern in src/lib/posting/config.ts: every export of
 * a "use server" file is a reachable POST endpoint, and this function takes
 * an unauthenticated `agentId` — the only sanctioned caller is the
 * session-authenticated action in src/actions/import-rumah123.ts.
 *
 * Whole-import failures (bad ZIP, no active subscription, implausible size)
 * reject with `{ ok: false, error }` and create nothing. Otherwise every row
 * is attempted independently and always produces a report entry — a bad row
 * never aborts the rest of the import (see the per-row try/catch below).
 */
export async function importRumah123For(
  agentId: string,
  zipBuffer: Buffer,
): Promise<ImportRumah123Result> {
  if (zipBuffer.byteLength === 0) {
    return { ok: false, error: "File ZIP kosong atau tidak dapat dibaca." };
  }
  if (zipBuffer.byteLength > MAX_ZIP_BYTES) {
    return {
      ok: false,
      error: `Ukuran file ZIP melebihi batas ${Math.floor(MAX_ZIP_BYTES / (1024 * 1024))} MB. Pecah ekspor Rumah123 menjadi beberapa bagian yang lebih kecil.`,
    };
  }

  try {
    await requireActiveSubscription(agentId);
  } catch (error) {
    if (error instanceof SubscriptionRequiredError) return { ok: false, error: error.message };
    throw error;
  }
  const plan = await getActivePlan(agentId);
  if (!plan) {
    return { ok: false, error: "Langganan aktif diperlukan untuk mengimpor iklan." };
  }

  let zip;
  try {
    zip = await loadRumah123Zip(zipBuffer);
  } catch (error) {
    if (error instanceof Rumah123ImportError) return { ok: false, error: error.message };
    throw error;
  }

  const rowsBySheet = new Map<Rumah123Sheet, RawRow[]>();
  let totalRows = 0;
  for (const sheet of RUMAH123_SHEETS) {
    const rows = await readSheetRows(zip.workbookBuffer, sheet);
    rowsBySheet.set(sheet, rows);
    totalRows += rows.length;
  }

  if (totalRows === 0) {
    return {
      ok: false,
      error: "Tidak ada baris data ditemukan pada sheet 'rumah' maupun 'tanah'.",
    };
  }
  if (totalRows > MAX_ROWS_PER_IMPORT) {
    return {
      ok: false,
      error: `Jumlah baris (${totalRows}) melebihi batas ${MAX_ROWS_PER_IMPORT} per impor. Pecah file ekspor menjadi beberapa bagian.`,
    };
  }

  let publishedCount = await db.listing.count({ where: { agentId, status: "PUBLISHED" } });
  const rows: RowReport[] = [];

  for (const sheet of RUMAH123_SHEETS) {
    for (const raw of rowsBySheet.get(sheet) ?? []) {
      const no = raw["no"]?.trim() || "?";
      const rawTitle = raw["judul iklan"]?.trim() || null;
      try {
        const mapped = mapRow(sheet, raw);
        if ("error" in mapped) {
          rows.push({ sheet, no, title: rawTitle, outcome: "failed", reason: mapped.error });
          continue;
        }
        const { row } = mapped;

        const rawLocation = parseLocationLine(row.description);
        if (!rawLocation) {
          rows.push({ sheet, no, title: row.title, outcome: "failed", reason: NO_LOCATION_LINE_REASON });
          continue;
        }
        const normalizedLocation = normalizeLocationParts(rawLocation);
        const resolved = await resolveLocation(normalizedLocation);
        if (!resolved.ok) {
          rows.push({ sheet, no, title: row.title, outcome: "failed", reason: resolved.reason });
          continue;
        }

        // The template has no columns for certificate, road access, zone,
        // selling points and the rest — the exporter folds them into the
        // description instead, so they are read back out of the prose.
        const details = parseSpecBlock(row.description, row.propertyType);

        const photoFiles = await zip.photosFor(sheet, row.no);
        const uploadedPhotos = await uploadRowPhotos(agentId, photoFiles, row.coverBasename);

        const hasPhoto = uploadedPhotos.length > 0;
        const underQuota = publishedCount < plan.maxActiveListings;
        const willPublish = hasPhoto && underQuota;

        const listing = await db.listing.create({
          data: {
            agentId,
            slug: buildListingSlug(row.title),
            title: row.title,
            description: row.description,
            purpose: row.purpose,
            rentPeriod: row.rentPeriod,
            propertyType: row.propertyType,
            priceIdr: row.priceIdr,
            bedrooms: row.bedrooms,
            bathrooms: row.bathrooms,
            floors: row.floors,
            landAreaM2: row.landAreaM2,
            buildingAreaM2: row.buildingAreaM2,
            // The `sertifikat` COLUMN is always blank (the exporter says so
            // outright), but the value survives in the description's spec
            // block, which is where this comes from.
            certificate: details.certificate,
            priceUnit: details.priceUnit,
            roadAccess: details.roadAccess,
            isCorner: details.isCorner,
            landZone: details.landZone,
            waterSource: details.waterSource,
            facingDirections: details.facingDirections,
            roadWidthM: details.roadWidthM,
            frontageWidthM: details.frontageWidthM,
            landLengthM: details.landLengthM,
            electricityVa: details.electricityVa,
            carportCapacity: details.carportCapacity,
            sellingPoints: details.sellingPoints,
            provinceId: resolved.location.provinceId,
            cityId: resolved.location.cityId,
            districtId: resolved.location.districtId,
            villageId: resolved.location.villageId,
            address: buildAddress(normalizedLocation),
            // Not in the ZIP.
            latitude: null,
            longitude: null,
            status: willPublish ? "PUBLISHED" : "DRAFT",
            publishedAt: willPublish ? new Date() : null,
            photos: {
              create: uploadedPhotos.map((photo) => ({
                cloudinaryPublicId: photo.cloudinaryPublicId,
                secureUrl: photo.secureUrl,
                width: photo.width,
                height: photo.height,
                sortOrder: photo.sortOrder,
                isCover: photo.isCover,
              })),
            },
          },
          select: { id: true },
        });

        if (willPublish) publishedCount += 1;

        rows.push({
          sheet,
          no,
          title: row.title,
          outcome: willPublish ? "published" : "draft",
          listingId: listing.id,
          reason: willPublish ? undefined : !hasPhoto ? NO_PHOTOS_REASON : QUOTA_REASON,
        });
      } catch (error) {
        logger.error("import_rumah123.row_failed", { agentId, sheet, no, error });
        rows.push({
          sheet,
          no,
          title: rawTitle,
          outcome: "failed",
          reason: "Terjadi kesalahan tak terduga saat memproses baris ini.",
        });
      }
    }
  }

  const summary = {
    totalRows,
    published: rows.filter((r) => r.outcome === "published").length,
    draft: rows.filter((r) => r.outcome === "draft").length,
    failed: rows.filter((r) => r.outcome === "failed").length,
  };

  return { ok: true, report: { summary, rows } };
}
