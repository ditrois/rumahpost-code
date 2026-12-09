import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  cloudinary,
  destroyAssetById,
  destroyAssetByUrl,
  listingImageUrl,
  publicIdFromDeliveryUrl,
  signedProofUrl,
  signUploadParams,
} from "../cloudinary";

beforeEach(() => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "demo-cloud");
  vi.stubEnv("CLOUDINARY_API_KEY", "1234567890");
  vi.stubEnv("CLOUDINARY_API_SECRET", "env-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("signUploadParams()", () => {
  it("computes the exact SDK signature for a fixed secret and timestamp", () => {
    const result = signUploadParams(
      { folder: "listings/test", timestamp: 1700000000 },
      "shhh-test-secret",
    );
    // sha1("folder=listings/test&timestamp=1700000000shhh-test-secret")
    expect(result.signature).toBe("8d5a6d93d86e7162024747cb249baea43a59643c");
  });

  it("passes through folder, timestamp, and env credentials", () => {
    const result = signUploadParams(
      { folder: "listings/abc", timestamp: 1700000000 },
      "shhh-test-secret",
    );
    expect(result).toMatchObject({
      folder: "listings/abc",
      timestamp: 1700000000,
      apiKey: "1234567890",
      cloudName: "demo-cloud",
    });
  });

  it("signs with CLOUDINARY_API_SECRET by default", () => {
    const withEnvSecret = signUploadParams({
      folder: "listings/test",
      timestamp: 1700000000,
    });
    const explicit = signUploadParams(
      { folder: "listings/test", timestamp: 1700000000 },
      "env-secret",
    );
    expect(withEnvSecret.signature).toBe(explicit.signature);
  });

  it("changes the signature when the folder changes", () => {
    const a = signUploadParams(
      { folder: "listings/a", timestamp: 1700000000 },
      "shhh-test-secret",
    );
    const b = signUploadParams(
      { folder: "listings/b", timestamp: 1700000000 },
      "shhh-test-secret",
    );
    expect(a.signature).not.toBe(b.signature);
  });

  it("marks payment-proof uploads as authenticated (private) and signs it", () => {
    const result = signUploadParams(
      { folder: "payment-proofs/user_1", timestamp: 1700000000 },
      "shhh-test-secret",
    );
    expect(result.type).toBe("authenticated");
    // The signature covers `type` — dropping the field client-side would
    // break the upload instead of silently making the asset public.
    const withoutType = signUploadParams(
      { folder: "listings/user_1", timestamp: 1700000000 },
      "shhh-test-secret",
    );
    expect(result.signature).not.toBe(withoutType.signature);
  });

  it("keeps listing uploads public (no type param)", () => {
    const result = signUploadParams(
      { folder: "listings/abc", timestamp: 1700000000 },
      "shhh-test-secret",
    );
    expect(result.type).toBeUndefined();
  });
});

describe("signedProofUrl()", () => {
  it("builds an authenticated delivery URL with the s-- signature component", () => {
    const url = signedProofUrl("payment-proofs/user_1/bukti");
    expect(url).toContain(
      "https://res.cloudinary.com/demo-cloud/image/authenticated/s--",
    );
    expect(url).toMatch(/\/s--[\w-]{8}--\//);
    expect(url).toContain("payment-proofs/user_1/bukti");
  });

  it("changes the signature for a different publicId", () => {
    const signatureOf = (url: string) => url.match(/s--([\w-]{8})--/)?.[1];
    expect(signatureOf(signedProofUrl("payment-proofs/user_1/a"))).not.toBe(
      signatureOf(signedProofUrl("payment-proofs/user_1/b")),
    );
  });

  it("honors CLOUDINARY_DELIVERY_BASE_URL, keeping path and signature", () => {
    const before = signedProofUrl("payment-proofs/user_1/bukti");
    vi.stubEnv(
      "CLOUDINARY_DELIVERY_BASE_URL",
      "http://localhost:3000/api/cloudinary-mock",
    );
    const after = signedProofUrl("payment-proofs/user_1/bukti");
    expect(after).toBe(
      before.replace(
        "https://res.cloudinary.com",
        "http://localhost:3000/api/cloudinary-mock",
      ),
    );
  });
});

describe("listingImageUrl()", () => {
  it("builds the card preset URL", () => {
    expect(listingImageUrl("listings/abc/photo1", "card")).toBe(
      "https://res.cloudinary.com/demo-cloud/image/upload/c_fill,w_600,h_450,g_auto,f_auto,q_auto/listings/abc/photo1",
    );
  });

  it("builds the gallery preset URL", () => {
    expect(listingImageUrl("listings/abc/photo1", "gallery")).toBe(
      "https://res.cloudinary.com/demo-cloud/image/upload/c_fit,w_1600,h_1200,f_auto,q_auto/listings/abc/photo1",
    );
  });

  it("builds the social preset URL (4:5)", () => {
    expect(listingImageUrl("listings/abc/photo1", "social")).toBe(
      "https://res.cloudinary.com/demo-cloud/image/upload/c_fill,w_1080,h_1350,g_auto/listings/abc/photo1",
    );
  });

  it("escapes special characters in public ID segments", () => {
    expect(listingImageUrl("listings/agent/photo 1#2", "card")).toContain(
      "/listings/agent/photo%201%232",
    );
  });

  it("honors CLOUDINARY_DELIVERY_BASE_URL (local demo mode)", () => {
    vi.stubEnv(
      "CLOUDINARY_DELIVERY_BASE_URL",
      "http://localhost:3000/api/cloudinary-mock",
    );
    expect(listingImageUrl("listings/abc/photo1", "card")).toBe(
      "http://localhost:3000/api/cloudinary-mock/demo-cloud/image/upload/c_fill,w_600,h_450,g_auto,f_auto,q_auto/listings/abc/photo1",
    );
  });

  it("falls back to NEXT_PUBLIC_CLOUDINARY_DELIVERY_BASE_URL", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_CLOUDINARY_DELIVERY_BASE_URL",
      "http://localhost:3000/api/cloudinary-mock",
    );
    expect(listingImageUrl("listings/abc/photo1", "card")).toContain(
      "http://localhost:3000/api/cloudinary-mock/demo-cloud/",
    );
  });
});

describe("publicIdFromDeliveryUrl()", () => {
  it("extracts the public_id from a plain upload URL with a version segment", () => {
    expect(
      publicIdFromDeliveryUrl(
        "https://res.cloudinary.com/demo-cloud/video/upload/v1700000000/audio/tracks/abc123.mp3",
      ),
    ).toBe("audio/tracks/abc123");
  });

  it("extracts the public_id when there is no version segment", () => {
    expect(
      publicIdFromDeliveryUrl(
        "https://res.cloudinary.com/demo-cloud/image/upload/listings/abc/photo1.jpg",
      ),
    ).toBe("listings/abc/photo1");
  });

  it("skips a transformation chain segment", () => {
    expect(
      publicIdFromDeliveryUrl(
        "https://res.cloudinary.com/demo-cloud/image/upload/c_fill,w_600,h_450/v1/listings/abc/photo1.jpg",
      ),
    ).toBe("listings/abc/photo1");
  });

  it("skips the s--…-- authenticated-delivery signature segment", () => {
    expect(
      publicIdFromDeliveryUrl(
        "https://res.cloudinary.com/demo-cloud/image/authenticated/s--abcd1234--/v1/payment-proofs/user_1/bukti.jpg",
      ),
    ).toBe("payment-proofs/user_1/bukti");
  });

  it("works with no file extension", () => {
    expect(
      publicIdFromDeliveryUrl(
        "https://res.cloudinary.com/demo-cloud/video/upload/v1/audio/tracks/abc123",
      ),
    ).toBe("audio/tracks/abc123");
  });

  it("returns null for a URL with neither an upload nor authenticated segment", () => {
    expect(
      publicIdFromDeliveryUrl("https://audio.fixture.test/good.mp3"),
    ).toBeNull();
  });

  it("returns null for a non-URL string", () => {
    expect(publicIdFromDeliveryUrl("not a url")).toBeNull();
  });
});

describe("destroyAssetById()", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("destroys the exact public_id with the given resource type", async () => {
    const destroySpy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" });

    await destroyAssetById("autopost/videos/abc123", "video");

    expect(destroySpy).toHaveBeenCalledWith("autopost/videos/abc123", {
      resource_type: "video",
    });
  });

  it("defaults to the image resource type", async () => {
    const destroySpy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" });

    await destroyAssetById("listings/abc/photo1");

    expect(destroySpy).toHaveBeenCalledWith("listings/abc/photo1", {
      resource_type: "image",
    });
  });

  it("propagates a failed SDK destroy call to the caller", async () => {
    vi.spyOn(cloudinary.uploader, "destroy").mockRejectedValue(
      new Error("cloudinary down"),
    );

    await expect(
      destroyAssetById("autopost/videos/abc123", "video"),
    ).rejects.toThrow("cloudinary down");
  });
});

describe("destroyAssetByUrl()", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("destroys the derived public_id with the given resource type", async () => {
    const destroySpy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" });

    await destroyAssetByUrl(
      "https://res.cloudinary.com/demo-cloud/video/upload/v1700000000/audio/tracks/abc123.mp3",
      "video",
    );

    expect(destroySpy).toHaveBeenCalledWith("audio/tracks/abc123", {
      resource_type: "video",
    });
  });

  it("propagates a failed SDK destroy call to the caller", async () => {
    vi.spyOn(cloudinary.uploader, "destroy").mockRejectedValue(
      new Error("cloudinary down"),
    );

    await expect(
      destroyAssetByUrl(
        "https://res.cloudinary.com/demo-cloud/video/upload/v1/audio/tracks/abc123.mp3",
        "video",
      ),
    ).rejects.toThrow("cloudinary down");
  });

  it("throws without calling the SDK when the public_id cannot be derived", async () => {
    const destroySpy = vi.spyOn(cloudinary.uploader, "destroy");

    await expect(
      destroyAssetByUrl("https://audio.fixture.test/good.mp3", "video"),
    ).rejects.toThrow(/public_id/);
    expect(destroySpy).not.toHaveBeenCalled();
  });
});
