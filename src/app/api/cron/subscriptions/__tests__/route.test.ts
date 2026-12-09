import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/subscription-cron", () => ({
  runSubscriptionCron: vi.fn(),
}));
vi.mock("@/lib/social/reclaim-videos", () => ({
  reclaimRenderedVideos: vi.fn(),
}));

import { reclaimRenderedVideos } from "@/lib/social/reclaim-videos";
import { runSubscriptionCron } from "@/lib/subscription-cron";

import { GET } from "../route";

const mockedRun = vi.mocked(runSubscriptionCron);
const mockedReclaim = vi.mocked(reclaimRenderedVideos);

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

function makeRequest(authorization?: string): Request {
  return new Request("http://localhost:3000/api/cron/subscriptions", {
    headers: authorization ? { authorization } : {},
  });
}

describe("GET /api/cron/subscriptions", () => {
  it("rejects a missing bearer with 401 and does no work", async () => {
    vi.stubEnv("CRON_SECRET", "cronsecret");
    const response = await GET(makeRequest());
    expect(response.status).toBe(401);
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it("rejects a wrong bearer with 401", async () => {
    vi.stubEnv("CRON_SECRET", "cronsecret");
    const response = await GET(makeRequest("Bearer nope"));
    expect(response.status).toBe(401);
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it("rejects everything when CRON_SECRET is not configured (fails closed)", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const response = await GET(makeRequest("Bearer "));
    expect(response.status).toBe(401);
  });

  it("runs the cron and returns its counts with the right secret", async () => {
    vi.stubEnv("CRON_SECRET", "cronsecret");
    mockedRun.mockResolvedValue({
      expired: 1,
      remindedH7: 2,
      remindedH1: 3,
      archivedListings: 4,
      disconnectedChannels: 0,
    });
    mockedReclaim.mockResolvedValue({ reclaimed: 5, failed: 0, reclaimedImages: 7 });

    const response = await GET(makeRequest("Bearer cronsecret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      expired: 1,
      remindedH7: 2,
      remindedH1: 3,
      archivedListings: 4,
      disconnectedChannels: 0,
      reclaimedVideos: 5,
      reclaimedImages: 7,
    });
    expect(mockedRun).toHaveBeenCalledOnce();
    expect(mockedReclaim).toHaveBeenCalledOnce();
  });

  it("still returns the subscription counts when video reclamation fails", async () => {
    // A reclamation failure must never take down subscription maintenance —
    // the route's primary job.
    vi.stubEnv("CRON_SECRET", "cronsecret");
    mockedRun.mockResolvedValue({
      expired: 0,
      remindedH7: 0,
      remindedH1: 0,
      archivedListings: 0,
      disconnectedChannels: 0,
    });
    mockedReclaim.mockRejectedValue(new Error("cloudinary down"));

    const response = await GET(makeRequest("Bearer cronsecret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      expired: 0,
      remindedH7: 0,
      remindedH1: 0,
      archivedListings: 0,
      disconnectedChannels: 0,
      reclaimedVideos: 0,
      reclaimedImages: 0,
    });
    expect(mockedRun).toHaveBeenCalledOnce();
  });
});
