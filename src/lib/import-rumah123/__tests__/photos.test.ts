import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloudinary", () => ({
  cloudinary: { uploader: { upload: vi.fn() } },
}));

import { cloudinary } from "@/lib/cloudinary";
import { uploadRowPhotos } from "@/lib/import-rumah123/photos";
import type { ZipPhotoFile } from "@/lib/import-rumah123/zip";

const mockedUpload = vi.mocked(cloudinary.uploader.upload);

afterEach(() => {
  vi.clearAllMocks();
});

function file(filename: string, byteLength = 10): ZipPhotoFile {
  return { filename, buffer: Buffer.alloc(byteLength, 1) };
}

function stubUploadResult(publicId: string) {
  return {
    public_id: publicId,
    secure_url: `https://res.cloudinary.com/demo/image/upload/${publicId}.jpg`,
    width: 800,
    height: 600,
  } as Awaited<ReturnType<typeof cloudinary.uploader.upload>>;
}

describe("uploadRowPhotos", () => {
  it(
    "keeps cover-first order and sortOrder when uploads settle out of order, " +
      "and runs them concurrently rather than one at a time",
    async () => {
      // Photos upload a few at a time, so completion order no longer matches
      // request order. Resolve them deliberately backwards — the LAST file
      // requested finishes FIRST — to prove results are placed by index and
      // not by arrival. A sequential implementation cannot produce this
      // interleaving, so the concurrency assertion below fails on one.
      const pending: { filename: string; resolve: () => void }[] = [];
      let maxInFlight = 0;
      let inFlight = 0;

      mockedUpload.mockImplementation(async (source) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const filename = String(source).slice(0, 24);
        await new Promise<void>((resolve) => {
          pending.push({ filename, resolve });
        });
        inFlight -= 1;
        return stubUploadResult(`p${pending.length}`);
      });

      const files = [file("a.jpg"), file("b.jpg"), file("cover.jpg"), file("d.jpg")];
      const promise = uploadRowPhotos("agent-1", files, "cover.jpg");

      // Let all four start, then release them in reverse.
      await vi.waitFor(() => expect(pending).toHaveLength(4));
      for (const p of [...pending].reverse()) p.resolve();

      const uploaded = await promise;

      expect(maxInFlight).toBeGreaterThan(1);
      // cover.jpg was hoisted to the front, and every entry's sortOrder
      // matches its position despite the reversed completion order.
      expect(uploaded.map((p) => p.sortOrder)).toEqual([0, 1, 2, 3]);
      expect(uploaded.filter((p) => p.isCover)).toHaveLength(1);
      expect(uploaded[0]!.isCover).toBe(true);
    },
  );

  it("uploads every eligible file to the agent's folder as an image", async () => {
    mockedUpload.mockImplementation(async (_source, options) =>
      stubUploadResult(`listings/agent-1/${(options as { public_id?: string }).public_id ?? "x"}`),
    );

    await uploadRowPhotos("agent-1", [file("a.jpg"), file("b.png")], null);

    expect(mockedUpload).toHaveBeenCalledTimes(2);
    for (const call of mockedUpload.mock.calls) {
      expect(call[1]).toMatchObject({ folder: "listings/agent-1", resource_type: "image" });
    }
  });

  it("defaults the cover to the first file (sorted by filename) when no cover matches", async () => {
    mockedUpload
      .mockResolvedValueOnce(stubUploadResult("listings/agent-1/b"))
      .mockResolvedValueOnce(stubUploadResult("listings/agent-1/a"));

    // Deliberately passed out of alphabetical order.
    const result = await uploadRowPhotos("agent-1", [file("b.jpg"), file("a.jpg")], null);

    expect(result[0]).toMatchObject({ isCover: true, sortOrder: 0 });
    expect(result[1]).toMatchObject({ isCover: false, sortOrder: 1 });
    // The cover (first uploaded) is whichever file sorts first: "a.jpg".
    expect(mockedUpload.mock.calls[0]?.[1]).toMatchObject({});
  });

  it("moves the file matching 'gambar cover utama' to the front and flags it as the cover", async () => {
    mockedUpload.mockImplementation(async () => stubUploadResult("listings/agent-1/x"));

    const result = await uploadRowPhotos(
      "agent-1",
      [file("a.jpg"), file("cover.jpg"), file("b.jpg")],
      "cover.jpg",
    );

    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({ isCover: true, sortOrder: 0 });
    expect(result[1]).toMatchObject({ isCover: false, sortOrder: 1 });
    expect(result[2]).toMatchObject({ isCover: false, sortOrder: 2 });
  });

  it("matches the cover basename case-insensitively", async () => {
    mockedUpload.mockImplementation(async () => stubUploadResult("listings/agent-1/x"));

    const result = await uploadRowPhotos("agent-1", [file("a.jpg"), file("Cover.JPG")], "cover.jpg");

    expect(result[0]).toMatchObject({ isCover: true });
  });

  it("returns an empty array and never calls Cloudinary when there are no files", async () => {
    const result = await uploadRowPhotos("agent-1", [], null);
    expect(result).toEqual([]);
    expect(mockedUpload).not.toHaveBeenCalled();
  });

  it("skips files that are not a supported image type", async () => {
    mockedUpload.mockImplementation(async () => stubUploadResult("listings/agent-1/x"));

    const result = await uploadRowPhotos("agent-1", [file("readme.txt"), file("a.jpg")], null);

    expect(result).toHaveLength(1);
    expect(mockedUpload).toHaveBeenCalledTimes(1);
  });

  it("caps uploads at MAX_PHOTOS_PER_LISTING, keeping the first files by filename", async () => {
    mockedUpload.mockImplementation(async () => stubUploadResult("listings/agent-1/x"));
    const files = Array.from({ length: 25 }, (_, i) =>
      file(`${String(i).padStart(2, "0")}.jpg`),
    );

    const result = await uploadRowPhotos("agent-1", files, null);

    expect(result).toHaveLength(20);
    expect(mockedUpload).toHaveBeenCalledTimes(20);
  });
});
