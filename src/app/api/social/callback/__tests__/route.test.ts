import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/social/connect", () => ({
  completeSocialConnect: vi.fn(),
}));

import { completeSocialConnect } from "@/lib/social/connect";

import { GET } from "../route";

const mockedComplete = vi.mocked(completeSocialConnect);

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /api/social/callback", () => {
  it("redirects successful connects to the public site behind Railway", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://rumahpost.com/");
    mockedComplete.mockResolvedValue({ ok: true, platform: "threads" });

    const response = await GET(
      new Request(
        "https://localhost:8080/api/social/callback?profileId=profile-1&accountId=account-1",
      ),
    );

    expect(mockedComplete).toHaveBeenCalledWith({
      profileId: "profile-1",
      accountId: "account-1",
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://rumahpost.com/dashboard/sosial?connected=threads",
    );
  });

  it("also sends callback errors to the public site", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://rumahpost.com");

    const response = await GET(
      new Request("https://localhost:8080/api/social/callback"),
    );

    expect(mockedComplete).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe(
      "https://rumahpost.com/dashboard/sosial?error=parameter-tidak-lengkap",
    );
  });
});
