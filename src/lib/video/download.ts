import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { unlink } from "node:fs/promises";
import { finished } from "node:stream/promises";

// The one place remote media is pulled to disk.
//
// Every wait here is bounded on purpose: this happens BEFORE any ffmpeg
// timeout can help, so an unbounded fetch would stall a render forever while
// holding a worker slot. Up to 10 downloads run concurrently per render, so
// responses are streamed rather than buffered.

/** Deadline for one download. */
const DOWNLOAD_TIMEOUT_MS = 30_000;
/** Hard ceiling per file; 10 can be in flight at once. */
export const MAX_MEDIA_BYTES = 64 * 1024 * 1024;

/**
 * Downloads `url` to `destination`, resolving only once the bytes are
 * flushed and the file handle is closed.
 *
 * Awaiting the stream matters: WriteStream.close() only calls end(), and the
 * flush finishes on a later event-loop turn — resolving before that hands
 * ffmpeg a truncated file. A failed download leaves no partial file behind.
 */
export async function downloadToFile(
  url: string,
  destination: string,
): Promise<void> {
  // https only, matching the retired render-slideshow.ts. Tests intercept
  // with msw rather than relaxing this.
  if (!url.startsWith("https://")) {
    throw new Error(`Media URL must be https: ${url}`);
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Media download failed (${response.status}): ${url}`);
  }
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_MEDIA_BYTES) {
    throw new Error(`Media too large (${declared} bytes): ${url}`);
  }
  if (!response.body) throw new Error(`Media response had no body: ${url}`);

  // Manual pump rather than stream.pipeline: content-length can lie, so the
  // cap is checked against bytes actually received, before each write.
  const reader = response.body.getReader();
  const file = createWriteStream(destination);

  // Attached BEFORE the pump starts, and kept for the stream's whole life.
  // An 'error' emitted while the loop is awaiting reader.read() would
  // otherwise reach an EventEmitter with no 'error' listener and become an
  // uncaught exception — killing the worker process and every concurrent
  // render with it, not just this download. `finished()` below only covers
  // the window after end(), and events.once() only covers its own await.
  // ENOSPC on a full worker disk is the realistic trigger.
  let streamError: Error | undefined;
  file.on("error", (error: Error) => {
    streamError = error;
  });

  let received = 0;
  try {
    for (;;) {
      if (streamError) throw streamError;
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_MEDIA_BYTES) {
        throw new Error(`Media exceeds ${MAX_MEDIA_BYTES} bytes: ${url}`);
      }
      // Honour backpressure: without it the writable's queue grows to the
      // whole file when the socket outruns the disk, so "streamed" would buy
      // no memory bound at all. events.once() rejects if the stream errors
      // while we wait, so this cannot hang on a dead stream.
      if (!file.write(value)) await once(file, "drain");
    }
    if (streamError) throw streamError;
    file.end();
    // Resolves once the bytes are flushed AND the fd is closed — resolving
    // earlier would hand ffmpeg a truncated file.
    await finished(file);
  } catch (error) {
    file.destroy();
    // Release the socket instead of waiting for the abort deadline.
    await reader.cancel().catch(() => undefined);
    await unlink(destination).catch(() => undefined);
    throw error;
  }
}
