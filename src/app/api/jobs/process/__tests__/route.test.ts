import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/social/autopost", () => ({
  processDueAutopostJobs: vi.fn(),
  reconcileStaleJobs: vi.fn(),
}));
vi.mock("@/lib/video/tmp-reaper", () => ({
  sweepStaleRenderTempDirs: vi.fn(),
}));

import {
  processDueAutopostJobs,
  reconcileStaleJobs,
} from "@/lib/social/autopost";
import { sweepStaleRenderTempDirs } from "@/lib/video/tmp-reaper";

import { GET, POST } from "../route";

const mockedProcess = vi.mocked(processDueAutopostJobs);
const mockedReconcile = vi.mocked(reconcileStaleJobs);
const mockedSweep = vi.mocked(sweepStaleRenderTempDirs);

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

function makeRequest(method: string, authorization?: string): Request {
  return new Request("http://localhost:3000/api/jobs/process", {
    method,
    headers: authorization ? { authorization } : {},
  });
}

function primeWorker() {
  mockedProcess.mockResolvedValue({
    claimed: 1,
    sent: 1,
    retried: 0,
    failed: 0,
    abandoned: 0,
  });
  mockedReconcile.mockResolvedValue({ reconciled: 2 });
  mockedSweep.mockResolvedValue({ swept: 0 });
}

describe("POST /api/jobs/process", () => {
  it("rejects a missing bearer token with 401 and does no work", async () => {
    vi.stubEnv("JOBS_SECRET", "topsecret");
    const response = await POST(makeRequest("POST"));
    expect(response.status).toBe(401);
    expect(mockedProcess).not.toHaveBeenCalled();
  });

  it("rejects a wrong bearer token with 401", async () => {
    vi.stubEnv("JOBS_SECRET", "topsecret");
    const response = await POST(makeRequest("POST", "Bearer nope"));
    expect(response.status).toBe(401);
  });

  it("rejects everything when JOBS_SECRET is not configured", async () => {
    vi.stubEnv("JOBS_SECRET", "");
    const response = await POST(makeRequest("POST", "Bearer "));
    expect(response.status).toBe(401);
  });

  it("processes due jobs and reconciles with the right secret", async () => {
    vi.stubEnv("JOBS_SECRET", "topsecret");
    primeWorker();

    const response = await POST(makeRequest("POST", "Bearer topsecret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      claimed: 1,
      sent: 1,
      retried: 0,
      failed: 0,
      abandoned: 0,
      reconciled: 2,
    });
    expect(mockedProcess).toHaveBeenCalledOnce();
    expect(mockedReconcile).toHaveBeenCalledOnce();
    expect(mockedSweep).toHaveBeenCalledOnce();
  });

  it("still returns 200 and the job results when the temp-dir sweep throws", async () => {
    vi.stubEnv("JOBS_SECRET", "topsecret");
    primeWorker();
    mockedSweep.mockRejectedValue(new Error("disk read-only"));

    const response = await POST(makeRequest("POST", "Bearer topsecret"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      claimed: 1,
      sent: 1,
      retried: 0,
      failed: 0,
      abandoned: 0,
      reconciled: 2,
    });
  });
});

describe("GET /api/jobs/process (Vercel cron)", () => {
  it("accepts the CRON_SECRET bearer (Vercel crons can only GET)", async () => {
    vi.stubEnv("JOBS_SECRET", "topsecret");
    vi.stubEnv("CRON_SECRET", "cronsecret");
    primeWorker();

    const response = await GET(makeRequest("GET", "Bearer cronsecret"));
    expect(response.status).toBe(200);
    expect(mockedProcess).toHaveBeenCalledOnce();
  });

  it("also accepts JOBS_SECRET on GET", async () => {
    vi.stubEnv("JOBS_SECRET", "topsecret");
    vi.stubEnv("CRON_SECRET", "cronsecret");
    primeWorker();

    const response = await GET(makeRequest("GET", "Bearer topsecret"));
    expect(response.status).toBe(200);
  });

  it("rejects a wrong bearer on GET", async () => {
    vi.stubEnv("JOBS_SECRET", "topsecret");
    vi.stubEnv("CRON_SECRET", "cronsecret");

    const response = await GET(makeRequest("GET", "Bearer other"));
    expect(response.status).toBe(401);
    expect(mockedProcess).not.toHaveBeenCalled();
  });
});
