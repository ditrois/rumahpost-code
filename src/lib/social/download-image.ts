// Fetches a listing photo into memory for overlay compositing.
//
// Deliberately not the streaming downloader in src/lib/video/download.ts:
// that writes to a temp file for ffmpeg, which needs a path. Canvas needs a
// Buffer, and a photo is small enough to hold in memory — but only if the
// size is actually bounded, hence the cap below rather than a bare
// arrayBuffer() on whatever the URL returns.

/** Matches the manual uploader's per-file cap. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const DOWNLOAD_TIMEOUT_MS = 30_000;

export async function downloadToBuffer(url: string): Promise<Buffer> {
  if (!url.startsWith("https://")) {
    throw new Error(`Image URL must be https: ${url}`);
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Image download failed (${response.status}): ${url}`);
  }

  // Trust the header when present, but still measure: a wrong or missing
  // Content-Length must not become an unbounded read.
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes: ${url}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes: ${url}`);
  }
  if (buffer.byteLength === 0) {
    throw new Error(`Image is empty: ${url}`);
  }
  return buffer;
}
