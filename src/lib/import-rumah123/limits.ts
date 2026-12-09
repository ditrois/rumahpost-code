// Bounds for the Rumah123 importer. Chosen so a single server-action
// invocation (which runs under a serverless-style request timeout) always
// finishes, rather than trying to process an unbounded upload.

/**
 * Matched to the producer, not picked independently. The ditrois exporter
 * that writes these ZIPs (Rumah123ExportBuilder::MAX_ZIP_BYTES) packs
 * properties into `partNN_of_NN` files up to 70 MB, so any smaller cap here
 * rejects a normal export part outright — an import limit below the export
 * chunk size makes the common case unimportable. Observed density is roughly
 * 6 MB per property, so one part is on the order of ten properties.
 */
export const MAX_ZIP_BYTES = 70 * 1024 * 1024;

/** Combined "rumah" + "tanah" data rows per ZIP. Each row does a handful of
 * DB round-trips and N Cloudinary uploads, so this keeps worst-case import
 * time bounded even on a slow connection. */
export const MAX_ROWS_PER_IMPORT = 300;

/** Matches the manual listing form's cap (`listingSchema` in
 * src/lib/validators/listing.ts) so imported listings behave identically to
 * hand-created ones — extra files in a row's photo folder beyond this are
 * skipped (sorted by filename), not treated as an error. */
export const MAX_PHOTOS_PER_LISTING = 20;

/** Matches the manual photo uploader's per-file cap (photo-uploader.tsx). */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
