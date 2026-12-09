import type { AutopostJobStatus } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { cloudinary } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { createTracker } from "@/lib/__tests__/helpers/db-fixtures";
import {
  reclaimRenderedVideos,
  VIDEO_RECLAIM_RETENTION_HOURS,
} from "@/lib/social/reclaim-videos";

const tracker = createTracker();
const HOUR_MS = 60 * 60 * 1000;

afterEach(async () => {
  vi.restoreAllMocks();
  await db.autopostJob.deleteMany({});
  await tracker.cleanup();
});

async function createJob(overrides: {
  status: AutopostJobStatus;
  videoPublicId?: string | null;
  imagePublicIds?: string[];
  completedAt?: Date | null;
}) {
  const agent = await tracker.createUser("AGENT");
  const listing = await tracker.createPublishedListing(agent.id);
  return db.autopostJob.create({
    data: {
      listingId: listing.id,
      agentId: agent.id,
      trigger: "PUBLISH",
      status: overrides.status,
      videoPublicId:
        "videoPublicId" in overrides
          ? overrides.videoPublicId
          : `autopost/videos/${listing.id}`,
      imagePublicIds: overrides.imagePublicIds ?? [],
      completedAt: overrides.completedAt ?? null,
    },
  });
}

describe("reclaimRenderedVideos", () => {
  it("reclaims a terminal job past the retention window and clears videoPublicId", async () => {
    const destroySpy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" });
    const job = await createJob({
      status: "COMPLETED",
      completedAt: new Date(
        Date.now() - (VIDEO_RECLAIM_RETENTION_HOURS + 1) * HOUR_MS,
      ),
    });

    const result = await reclaimRenderedVideos();

    expect(result).toEqual({ reclaimed: 1, failed: 0, reclaimedImages: 0 });
    expect(destroySpy).toHaveBeenCalledWith(job.videoPublicId, {
      resource_type: "video",
    });
    const reloaded = await db.autopostJob.findUniqueOrThrow({
      where: { id: job.id },
    });
    expect(reloaded.videoPublicId).toBeNull();
  });

  it.each(["COMPLETED", "PARTIAL", "FAILED"] as const)(
    "treats %s as terminal",
    async (status) => {
      vi.spyOn(cloudinary.uploader, "destroy").mockResolvedValue({
        result: "ok",
      });
      await createJob({
        status,
        completedAt: new Date(
          Date.now() - (VIDEO_RECLAIM_RETENTION_HOURS + 1) * HOUR_MS,
        ),
      });

      const result = await reclaimRenderedVideos();

      expect(result).toEqual({ reclaimed: 1, failed: 0, reclaimedImages: 0 });
    },
  );

  it("does not reclaim a terminal job still inside the retention window", async () => {
    const destroySpy = vi.spyOn(cloudinary.uploader, "destroy");
    const job = await createJob({
      status: "COMPLETED",
      completedAt: new Date(
        Date.now() - (VIDEO_RECLAIM_RETENTION_HOURS - 1) * HOUR_MS,
      ),
    });

    const result = await reclaimRenderedVideos();

    expect(result).toEqual({ reclaimed: 0, failed: 0, reclaimedImages: 0 });
    expect(destroySpy).not.toHaveBeenCalled();
    const reloaded = await db.autopostJob.findUniqueOrThrow({
      where: { id: job.id },
    });
    expect(reloaded.videoPublicId).toBe(job.videoPublicId);
  });

  it.each(["PENDING", "RENDERING", "SENDING", "SENT", "RETRYING"] as const)(
    "never touches a non-terminal %s job regardless of age",
    async (status) => {
      const destroySpy = vi.spyOn(cloudinary.uploader, "destroy");
      // Deliberately old completedAt (shouldn't normally be set for these
      // statuses, but proves age alone can never trigger a reclaim without
      // the status also being terminal).
      const job = await createJob({
        status,
        completedAt: new Date(
          Date.now() - (VIDEO_RECLAIM_RETENTION_HOURS + 1000) * HOUR_MS,
        ),
      });

      const result = await reclaimRenderedVideos();

      expect(result).toEqual({ reclaimed: 0, failed: 0, reclaimedImages: 0 });
      expect(destroySpy).not.toHaveBeenCalled();
      const reloaded = await db.autopostJob.findUniqueOrThrow({
        where: { id: job.id },
      });
      expect(reloaded.videoPublicId).toBe(job.videoPublicId);
    },
  );

  it("skips a terminal job with no videoPublicId", async () => {
    const destroySpy = vi.spyOn(cloudinary.uploader, "destroy");
    await createJob({
      status: "COMPLETED",
      videoPublicId: null,
      completedAt: new Date(
        Date.now() - (VIDEO_RECLAIM_RETENTION_HOURS + 1) * HOUR_MS,
      ),
    });

    const result = await reclaimRenderedVideos();

    expect(result).toEqual({ reclaimed: 0, failed: 0, reclaimedImages: 0 });
    expect(destroySpy).not.toHaveBeenCalled();
  });

  it("does not abort the batch when one destroy fails, leaving its id intact for retry", async () => {
    const old = new Date(
      Date.now() - (VIDEO_RECLAIM_RETENTION_HOURS + 1) * HOUR_MS,
    );
    const failing = await createJob({ status: "COMPLETED", completedAt: old });
    const succeeding = await createJob({
      status: "FAILED",
      completedAt: old,
    });

    const destroySpy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockImplementation(async (publicId: string) => {
        if (publicId === failing.videoPublicId) {
          throw new Error("cloudinary down");
        }
        return { result: "ok" };
      });

    const result = await reclaimRenderedVideos();

    expect(result).toEqual({ reclaimed: 1, failed: 1, reclaimedImages: 0 });
    expect(destroySpy).toHaveBeenCalledTimes(2);

    const reloadedFailing = await db.autopostJob.findUniqueOrThrow({
      where: { id: failing.id },
    });
    expect(reloadedFailing.videoPublicId).toBe(failing.videoPublicId);

    const reloadedSucceeding = await db.autopostJob.findUniqueOrThrow({
      where: { id: succeeding.id },
    });
    expect(reloadedSucceeding.videoPublicId).toBeNull();
  });
});

describe("overlay image reclamation", () => {
  const settled = () => new Date(Date.now() - (VIDEO_RECLAIM_RETENTION_HOURS + 1) * HOUR_MS);

  it("destroys every overlay copy and clears the ids", async () => {
    // Before this existed the copies were unreachable: renderListingImages
    // returned only URLs, so nothing could ever find them again.
    const destroy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" } as never);
    const job = await createJob({
      status: "COMPLETED",
      videoPublicId: null,
      imagePublicIds: ["listing-images/a", "listing-images/b"],
      completedAt: settled(),
    });

    const result = await reclaimRenderedVideos();

    expect(result.reclaimedImages).toBe(2);
    expect(destroy).toHaveBeenCalledTimes(2);
    const after = await db.autopostJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.imagePublicIds).toEqual([]);
  });

  it("leaves a job still in SENT alone", async () => {
    // Zernio may still be fetching the media; pulling it would break the
    // post. Same rule as the video pass.
    const destroy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" } as never);
    await createJob({
      status: "SENT",
      videoPublicId: null,
      imagePublicIds: ["listing-images/a"],
      completedAt: settled(),
    });

    const result = await reclaimRenderedVideos();

    expect(result.reclaimedImages).toBe(0);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("leaves a copy that is still inside the retention window", async () => {
    const destroy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "ok" } as never);
    await createJob({
      status: "COMPLETED",
      videoPublicId: null,
      imagePublicIds: ["listing-images/a"],
      completedAt: new Date(),
    });

    expect((await reclaimRenderedVideos()).reclaimedImages).toBe(0);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("keeps the ids it could not destroy, so the next run retries them", async () => {
    // Clearing after a partial failure would strand the leftovers — exactly
    // the bug this pass exists to fix.
    vi.spyOn(cloudinary.uploader, "destroy").mockImplementation((async (
      publicId: string,
    ) => {
      if (publicId === "listing-images/bad") throw new Error("cloudinary down");
      return { result: "ok" };
    }) as never);
    const job = await createJob({
      status: "COMPLETED",
      videoPublicId: null,
      imagePublicIds: ["listing-images/good", "listing-images/bad"],
      completedAt: settled(),
    });

    const result = await reclaimRenderedVideos();

    expect(result.reclaimedImages).toBe(1);
    const after = await db.autopostJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.imagePublicIds).toEqual(["listing-images/bad"]);
  });
});
