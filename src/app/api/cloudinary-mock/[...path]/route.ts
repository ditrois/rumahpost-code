import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { loadImage } from "@napi-rs/canvas";

// Dev-only Cloudinary mock for credential-free local demos. Enable with
// DEV_CLOUDINARY_MOCK=1 and point the base-url overrides at it:
//   NEXT_PUBLIC_CLOUDINARY_BASE_URL=http://localhost:3000/api/cloudinary-mock
//   CLOUDINARY_DELIVERY_BASE_URL=http://localhost:3000/api/cloudinary-mock
// Without the flag every route answers 404 (same guard as zernio-mock).
//
// Uploads (browser photo/proof uploads and the SDK video upload) land in
// .cloudinary-mock/ (gitignored) keyed by a generated public_id that keeps
// the `folder` field; delivery serves the stored bytes back, ignoring
// transform and `s--…--` signature segments. Upload signatures are NOT
// validated: signUploadParams still signs with the (dummy)
// CLOUDINARY_API_SECRET and the clients forward the params unchanged, so the
// real request shape is preserved end to end.

type RouteContext = { params: Promise<{ path: string[] }> };

const STORAGE_DIR = path.join(process.cwd(), ".cloudinary-mock");
const RESOURCE_TYPES = ["image", "video"] as const;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
};

interface StoredMeta {
  contentType: string;
  width: number;
  height: number;
  resourceType: string;
}

function mockEnabled(): boolean {
  return process.env.DEV_CLOUDINARY_MOCK === "1";
}

function notFound(): Response {
  return Response.json({ error: { message: "Not found" } }, { status: 404 });
}

/** public_id segments we generate/accept: word chars and dashes only. */
function isSafeId(publicId: string): boolean {
  return publicId.split("/").every((segment) => /^[\w-]+$/.test(segment));
}

/** POST /v1_1/:cloud/:resourceType/upload — multipart direct upload. */
export async function POST(request: Request, context: RouteContext) {
  if (!mockEnabled()) return notFound();
  const { path: segments } = await context.params;

  const [v1, , resourceType, action] = segments;
  if (
    segments.length !== 4 ||
    v1 !== "v1_1" ||
    action !== "upload" ||
    !RESOURCE_TYPES.includes(resourceType as (typeof RESOURCE_TYPES)[number])
  ) {
    return notFound();
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof Blob)) {
    return Response.json(
      { error: { message: "Missing file" } },
      { status: 400 },
    );
  }
  const folder = String(form.get("folder") ?? "").trim();
  const publicId = folder
    ? `${folder}/${randomBytes(6).toString("hex")}`
    : randomBytes(6).toString("hex");
  if (!isSafeId(publicId)) {
    return Response.json(
      { error: { message: "Invalid folder" } },
      { status: 400 },
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const contentType =
    file.type || (resourceType === "video" ? "video/mp4" : "image/jpeg");

  // Real Cloudinary reports intrinsic dimensions; decode images cheaply via
  // @napi-rs/canvas (videos get 0x0 — nothing downstream reads them).
  let width = 0;
  let height = 0;
  if (resourceType === "image") {
    try {
      const image = await loadImage(bytes);
      width = image.width;
      height = image.height;
    } catch {
      return Response.json(
        { error: { message: "Invalid image file" } },
        { status: 400 },
      );
    }
  }

  const meta: StoredMeta = { contentType, width, height, resourceType };
  const target = path.join(STORAGE_DIR, publicId);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(`${target}.bin`, bytes);
  await writeFile(`${target}.json`, JSON.stringify(meta));

  // secure_url points back at this mock's delivery route on the same origin.
  const origin = new URL(request.url).origin;
  const extension = EXTENSIONS[contentType] ?? "bin";
  const cloud = segments[1];
  return Response.json({
    public_id: publicId,
    secure_url: `${origin}/api/cloudinary-mock/${cloud}/${resourceType}/upload/v1/${publicId}.${extension}`,
    width,
    height,
    resource_type: resourceType,
  });
}

/**
 * GET /:cloud/:resourceType/:deliveryType/…/:publicId — delivery. Transform
 * ("c_fill,w_600,…"), signature ("s--…--"), and version ("v1") segments are
 * skipped; the rest is the public_id (optional extension stripped).
 */
export async function GET(_request: Request, context: RouteContext) {
  if (!mockEnabled()) return notFound();
  const { path: segments } = await context.params;

  const [, resourceType, deliveryType, ...rest] = segments;
  if (
    segments.length < 4 ||
    !RESOURCE_TYPES.includes(resourceType as (typeof RESOURCE_TYPES)[number]) ||
    !["upload", "authenticated"].includes(deliveryType)
  ) {
    return notFound();
  }

  const idSegments = rest.filter(
    (segment) =>
      !segment.includes(",") && // transform chain
      !/^s--[\w-]+--$/.test(segment) && // authenticated-delivery signature
      !/^v\d+$/.test(segment), // version
  );
  if (idSegments.length === 0) return notFound();
  // Generated ids never contain dots, so anything after "." is an extension.
  idSegments[idSegments.length - 1] =
    idSegments[idSegments.length - 1].split(".")[0];
  const publicId = idSegments.join("/");
  if (!isSafeId(publicId)) return notFound();

  const target = path.join(STORAGE_DIR, publicId);
  try {
    const [bytes, metaRaw] = await Promise.all([
      readFile(`${target}.bin`),
      readFile(`${target}.json`, "utf8"),
    ]);
    const meta = JSON.parse(metaRaw) as StoredMeta;
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": meta.contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return notFound();
  }
}
