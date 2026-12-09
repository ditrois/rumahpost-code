import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloudinary", () => ({
  cloudinary: { uploader: { upload: vi.fn() } },
}));

import { cloudinary } from "@/lib/cloudinary";
import { uploadListingVideo } from "@/lib/video/upload";

const mockedUpload = vi.mocked(cloudinary.uploader.upload);

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("uploadListingVideo", () => {
  it("uploads the MP4 as a Cloudinary video and returns its url and public_id", async () => {
    mockedUpload.mockResolvedValue({
      secure_url: "https://res.cloudinary.com/test/video/upload/v1/abc.mp4",
      public_id: "listing-videos/abc",
    } as Awaited<ReturnType<typeof cloudinary.uploader.upload>>);

    const result = await uploadListingVideo("/tmp/listing.mp4");

    expect(result).toEqual({
      url: "https://res.cloudinary.com/test/video/upload/v1/abc.mp4",
      publicId: "listing-videos/abc",
    });
    expect(mockedUpload).toHaveBeenCalledWith("/tmp/listing.mp4", {
      resource_type: "video",
      folder: "listing-videos",
    });
  });

  it("returns a fake url/public_id without touching Cloudinary when E2E_FAKE_RENDER=1", async () => {
    vi.stubEnv("E2E_FAKE_RENDER", "1");

    const result = await uploadListingVideo("/tmp/listing.mp4");

    expect(result.url).toMatch(/^https:\/\//);
    expect(result.publicId).toBeTruthy();
    expect(mockedUpload).not.toHaveBeenCalled();
  });
});
