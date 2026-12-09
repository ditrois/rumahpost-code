import type { NextConfig } from "next";

// Report-Only for now: enforcing a CSP mid-flight on the public pages is
// risky (inline JSON-LD scripts, Next inline runtime). Watch the reports,
// then tighten (nonce'd script-src, enforce mode) in a follow-up.
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "img-src 'self' https://res.cloudinary.com data:",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Nothing on the site is meant to be framed.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/(.*)", headers: SECURITY_HEADERS }];
  },
  experimental: {
    serverActions: {
      // Default is 1 MB. The Rumah123 import action (src/actions/import-
      // rumah123.ts) posts a whole mass-upload ZIP as multipart body. This
      // must stay ABOVE the importer's own MAX_ZIP_BYTES (70 MB, matched to
      // the exporter's part size — src/lib/import-rumah123/limits.ts), with
      // room for multipart framing: if the body limit were the lower of the
      // two, an oversized upload would die as an opaque request error
      // instead of the importer's explicit "too large" message.
      bodySizeLimit: "80mb",
    },
  },
  // ffmpeg-static and ffprobe-static BOTH resolve their binary path from
  // __dirname at require time; bundling either inlines a bogus path. Left
  // bundled, ffprobe-static compiled down to
  //   path.join("/ROOT/node_modules/ffprobe-static", "bin", platform, arch)
  // — the build-time placeholder, frozen into the output — so every ffprobe
  // call in production failed with ENOENT. isPlayableAudio() catches and
  // returns false, so this surfaced as "not a playable audio file" against a
  // perfectly valid bundled MP3, and no reel could ever render.
  // @napi-rs/canvas loads a native .node addon and must stay external too.
  // ExcelJS is also Node-only. Its patched ZIP reader lazily supports optional
  // S3 clients; bundling it eagerly resolves that unused optional dependency.
  serverExternalPackages: ["ffmpeg-static", "ffprobe-static", "@napi-rs/canvas", "exceljs"],
  // The vendored overlay font (src/lib/video/overlay.ts) and the bundled
  // fallback BGM track (src/lib/video/bgm.ts) are both loaded at runtime
  // from process.cwd(), so the tracer can't see them — include them
  // explicitly for the worker route that renders listing reels.
  outputFileTracingIncludes: {
    "/api/jobs/process": ["./assets/fonts/**", "./assets/audio/**"],
  },
};

export default nextConfig;
