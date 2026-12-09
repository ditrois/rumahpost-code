import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/posting/generate-slots", () => ({
  generateSlotsForAllAgents: vi.fn(),
}));
vi.mock("@/lib/posting/prune-slots", () => ({
  prunePostingSlots: vi.fn(),
}));

import { generateSlotsForAllAgents } from "@/lib/posting/generate-slots";
import { prunePostingSlots } from "@/lib/posting/prune-slots";

import { GET } from "../route";

const mockedGenerate = vi.mocked(generateSlotsForAllAgents);
const mockedPrune = vi.mocked(prunePostingSlots);

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

function makeRequest(authorization?: string): Request {
  return new Request("http://localhost:3000/api/cron/generate-slots", {
    headers: authorization ? { authorization } : {},
  });
}

describe("GET /api/cron/generate-slots", () => {
  it("rejects a missing bearer with 401 and does no work", async () => {
    vi.stubEnv("CRON_SECRET", "cronsecret");
    const response = await GET(makeRequest());
    expect(response.status).toBe(401);
    expect(mockedGenerate).not.toHaveBeenCalled();
    expect(mockedPrune).not.toHaveBeenCalled();
  });

  it("generates slots and prunes old ones with the right secret", async () => {
    vi.stubEnv("CRON_SECRET", "cronsecret");
    mockedGenerate.mockResolvedValue({ agents: 2, slots: 5 });
    mockedPrune.mockResolvedValue({ deleted: 7 });

    const response = await GET(makeRequest("Bearer cronsecret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ agents: 2, slots: 5, prunedSlots: 7 });
    expect(mockedGenerate).toHaveBeenCalledOnce();
    expect(mockedPrune).toHaveBeenCalledOnce();
  });

  it("still returns the generation result when pruning fails", async () => {
    // A prune failure must never take down slot generation — the route's
    // primary job.
    vi.stubEnv("CRON_SECRET", "cronsecret");
    mockedGenerate.mockResolvedValue({ agents: 1, slots: 1 });
    mockedPrune.mockRejectedValue(new Error("db exploded"));

    const response = await GET(makeRequest("Bearer cronsecret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      agents: 1,
      slots: 1,
      prunedSlots: 0,
    });
    expect(mockedGenerate).toHaveBeenCalledOnce();
  });
});
