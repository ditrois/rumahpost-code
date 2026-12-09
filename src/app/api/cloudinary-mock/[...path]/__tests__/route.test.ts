import { createCanvas } from "@napi-rs/canvas";
import { describe, it, expect, afterEach, vi } from "vitest";

import { GET, POST } from "../route";

function context(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

function uploadRequest(pngBytes: Buffer): Request {
  const form = new FormData();
  form.append(
    "file",
    new File([new Uint8Array(pngBytes)], "foto.png", { type: "image/png" }),
  );
  form.append("folder", "listings/agent_1");
  form.append("api_key", "1234567890");
  form.append("timestamp", "1700000000");
  form.append("signature", "not-validated-by-the-mock");
  return new Request(
    "http://localhost:3000/api/cloudinary-mock/v1_1/demo-lokal/image/upload",
    { method: "POST", body: form },
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("cloudinary-mock guard", () => {
  it("answers 404 on every route when DEV_CLOUDINARY_MOCK is unset", async () => {
    vi.stubEnv("DEV_CLOUDINARY_MOCK", "");
    const post = await POST(
      uploadRequest(createCanvas(2, 3).toBuffer("image/png")),
      context(["v1_1", "demo-lokal", "image", "upload"]),
    );
    expect(post.status).toBe(404);

    const get = await GET(
      new Request("http://localhost:3000/api/cloudinary-mock/x"),
      context(["demo-lokal", "image", "upload", "v1", "whatever"]),
    );
    expect(get.status).toBe(404);
  });
});

describe("cloudinary-mock upload + delivery (DEV_CLOUDINARY_MOCK=1)", () => {
  it("stores an upload and serves it back, ignoring transform segments", async () => {
    vi.stubEnv("DEV_CLOUDINARY_MOCK", "1");
    const pngBytes = createCanvas(2, 3).toBuffer("image/png");

    const post = await POST(
      uploadRequest(pngBytes),
      context(["v1_1", "demo-lokal", "image", "upload"]),
    );
    expect(post.status).toBe(200);
    const uploaded = (await post.json()) as {
      public_id: string;
      secure_url: string;
      width: number;
      height: number;
      resource_type: string;
    };
    expect(uploaded.public_id).toMatch(/^listings\/agent_1\/[0-9a-f]{12}$/);
    expect(uploaded.secure_url).toContain(
      "http://localhost:3000/api/cloudinary-mock/demo-lokal/image/upload/v1/",
    );
    expect(uploaded).toMatchObject({
      width: 2,
      height: 3,
      resource_type: "image",
    });

    // Delivery with a listingImageUrl-style transform chain.
    const idSegments = uploaded.public_id.split("/");
    const get = await GET(
      new Request("http://localhost:3000/api/cloudinary-mock/x"),
      context([
        "demo-lokal",
        "image",
        "upload",
        "c_fill,w_600,h_450,g_auto,f_auto,q_auto",
        ...idSegments,
      ]),
    );
    expect(get.status).toBe(200);
    expect(get.headers.get("Content-Type")).toBe("image/png");
    expect(Buffer.from(await get.arrayBuffer())).toEqual(pngBytes);

    // Authenticated delivery: the s--…-- signature segment is skipped too.
    const authenticated = await GET(
      new Request("http://localhost:3000/api/cloudinary-mock/x"),
      context(["demo-lokal", "image", "authenticated", "s--AbCd1234--", ...idSegments]),
    );
    expect(authenticated.status).toBe(200);
  });

  it("404s for an unknown public_id", async () => {
    vi.stubEnv("DEV_CLOUDINARY_MOCK", "1");
    const get = await GET(
      new Request("http://localhost:3000/api/cloudinary-mock/x"),
      context(["demo-lokal", "image", "upload", "v1", "listings", "nope"]),
    );
    expect(get.status).toBe(404);
  });
});
