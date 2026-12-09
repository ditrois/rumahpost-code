import { SocialPlatform } from "@prisma/client";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createPost,
  createProfile,
  disconnectAccount,
  fromZernioPlatform,
  getConnectUrl,
  getPost,
  listAccounts,
  toZernioPlatform,
  ZernioApiError,
  ZernioRateLimitError,
} from "@/lib/social/zernio";

const BASE = "https://zernio.com/api/v1";

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

beforeEach(() => {
  vi.stubEnv("ZERNIO_API_KEY", "test-api-key");
  vi.stubEnv("ZERNIO_API_BASE_URL", BASE);
});

afterEach(() => {
  server.resetHandlers();
  vi.unstubAllEnvs();
});

describe("platform mapping", () => {
  it("round-trips every SocialPlatform through the Zernio string", () => {
    for (const platform of Object.values(SocialPlatform)) {
      expect(fromZernioPlatform(toZernioPlatform(platform))).toBe(platform);
    }
  });

  it("maps to the exact lowercase Zernio enum strings", () => {
    expect(toZernioPlatform("INSTAGRAM")).toBe("instagram");
    expect(toZernioPlatform("FACEBOOK")).toBe("facebook");
    expect(toZernioPlatform("TIKTOK")).toBe("tiktok");
    expect(toZernioPlatform("TWITTER")).toBe("twitter");
    expect(toZernioPlatform("THREADS")).toBe("threads");
    expect(toZernioPlatform("YOUTUBE")).toBe("youtube");
  });

  it("returns null for unknown Zernio platform strings", () => {
    expect(fromZernioPlatform("myspace")).toBeNull();
    expect(fromZernioPlatform("")).toBeNull();
  });
});

describe("createProfile", () => {
  it("POSTs {name} with the bearer key and returns the nested profile._id", async () => {
    let captured: { auth: string | null; body: unknown } | null = null;
    server.use(
      http.post(`${BASE}/profiles`, async ({ request }) => {
        captured = {
          auth: request.headers.get("authorization"),
          body: await request.json(),
        };
        // Real shape: 201 with the profile nested under `profile`.
        return HttpResponse.json(
          {
            message: "Profile created successfully",
            profile: {
              _id: "prof-123",
              userId: "user-1",
              name: "Agen Satu",
              isDefault: false,
              color: "#ffeda0",
              createdAt: "2026-07-01T10:00:00Z",
            },
          },
          { status: 201 },
        );
      }),
    );

    await expect(createProfile("Agen Satu")).resolves.toEqual({
      profileId: "prof-123",
    });
    expect(captured).toEqual({
      auth: "Bearer test-api-key",
      body: { name: "Agen Satu" },
    });
  });

  it("also accepts a legacy un-nested response with a plain `id`", async () => {
    server.use(
      http.post(`${BASE}/profiles`, () =>
        HttpResponse.json({ id: "prof-456" }),
      ),
    );
    await expect(createProfile("Agen Dua")).resolves.toEqual({
      profileId: "prof-456",
    });
  });
});

describe("getConnectUrl", () => {
  it("builds /connect/{platform} with profileId and redirect_url query", async () => {
    let requestUrl: URL | null = null;
    server.use(
      http.get(`${BASE}/connect/instagram`, ({ request }) => {
        requestUrl = new URL(request.url);
        return HttpResponse.json({
          authUrl: "https://instagram.example/oauth?state=abc",
        });
      }),
    );

    const result = await getConnectUrl({
      platform: "INSTAGRAM",
      profileId: "prof-123",
      redirectUrl: "http://localhost:3000/api/social/callback",
    });

    expect(result).toEqual({
      authUrl: "https://instagram.example/oauth?state=abc",
    });
    expect(requestUrl!.searchParams.get("profileId")).toBe("prof-123");
    expect(requestUrl!.searchParams.get("redirect_url")).toBe(
      "http://localhost:3000/api/social/callback",
    );
  });

  it("rejects when the response has no authUrl", async () => {
    server.use(
      http.get(`${BASE}/connect/tiktok`, () => HttpResponse.json({})),
    );
    await expect(
      getConnectUrl({
        platform: "TIKTOK",
        profileId: "prof-123",
        redirectUrl: "http://localhost:3000/api/social/callback",
      }),
    ).rejects.toThrow(/authUrl/);
  });
});

describe("listAccounts", () => {
  it("unwraps the real { accounts, hasAnalyticsAccess } envelope and normalizes fields", async () => {
    let requestUrl: URL | null = null;
    server.use(
      http.get(`${BASE}/accounts`, ({ request }) => {
        requestUrl = new URL(request.url);
        // Real shape: envelope + SocialAccount fields (profilePicture,
        // profileUrl, isActive, populated profileId).
        return HttpResponse.json({
          accounts: [
            {
              _id: "acc-1",
              platform: "instagram",
              profileId: { _id: "prof-123", name: "Agen Satu" },
              username: "agenproperti",
              profilePicture: "https://cdn.example/ig.jpg",
              profileUrl: "https://instagram.com/agenproperti",
              isActive: true,
            },
            {
              _id: "acc-2",
              platform: "facebook",
              profileId: "prof-123",
              username: "agen.properti",
              displayName: "Agen Properti",
              profilePicture: null,
              isActive: true,
            },
          ],
          hasAnalyticsAccess: true,
        });
      }),
    );

    const accounts = await listAccounts("prof-123");

    expect(requestUrl!.searchParams.get("profileId")).toBe("prof-123");
    expect(accounts).toEqual([
      {
        accountId: "acc-1",
        platform: "instagram",
        displayName: "agenproperti",
        avatarUrl: "https://cdn.example/ig.jpg",
      },
      {
        accountId: "acc-2",
        platform: "facebook",
        displayName: "Agen Properti",
        avatarUrl: null,
      },
    ]);
  });

  it("returns [] for the empty real envelope", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () =>
        HttpResponse.json({ accounts: [], hasAnalyticsAccess: true }),
      ),
    );
    await expect(listAccounts("prof-123")).resolves.toEqual([]);
  });

  it("still accepts legacy shapes (bare array, avatarUrl) and drops id-less entries", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () =>
        HttpResponse.json([
          {
            id: "acc-3",
            platform: "youtube",
            displayName: "Kanal Agen",
            avatarUrl: "https://cdn.example/yt.jpg",
          },
          { platform: "twitter", displayName: "tanpa id" },
        ]),
      ),
    );

    const accounts = await listAccounts("prof-123");
    expect(accounts).toEqual([
      {
        accountId: "acc-3",
        platform: "youtube",
        displayName: "Kanal Agen",
        avatarUrl: "https://cdn.example/yt.jpg",
      },
    ]);
  });
});

describe("disconnectAccount", () => {
  it("DELETEs /accounts/{accountId} and swallows the real {message} body", async () => {
    let deleted: string | null = null;
    server.use(
      http.delete(`${BASE}/accounts/acc-1`, () => {
        deleted = "acc-1";
        return HttpResponse.json({
          message: "Account disconnected successfully",
        });
      }),
    );

    await expect(disconnectAccount("acc-1")).resolves.toBeUndefined();
    expect(deleted).toBe("acc-1");
  });

  it("tolerates an empty 204 body", async () => {
    server.use(
      http.delete(
        `${BASE}/accounts/acc-2`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    await expect(disconnectAccount("acc-2")).resolves.toBeUndefined();
  });
});

describe("createPost / getPost", () => {
  it("POSTs the typed input and returns the id nested under `post`", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${BASE}/posts`, async ({ request }) => {
        body = await request.json();
        // Real shape: 201 { message, post: { _id, … } }.
        return HttpResponse.json(
          {
            post: {
              _id: "post-9",
              content: "Rumah baru di Jakarta Selatan",
              status: "published",
              platforms: [
                {
                  platform: "instagram",
                  accountId: {
                    _id: "acc-1",
                    platform: "instagram",
                    username: "agenproperti",
                    isActive: true,
                  },
                  status: "published",
                },
              ],
            },
            message: "Post published successfully",
          },
          { status: 201 },
        );
      }),
    );

    const input = {
      content: "Rumah baru di Jakarta Selatan",
      platforms: [
        { platform: "instagram" as const, accountId: "acc-1" },
        {
          platform: "tiktok" as const,
          accountId: "acc-2",
          customContent: "Rumah baru! #properti",
        },
      ],
      mediaItems: [
        { url: "https://cdn.example/video.mp4", type: "video" as const },
      ],
      publishNow: true,
      tiktokSettings: { privacyLevel: "PUBLIC_TO_EVERYONE" },
    };

    await expect(createPost(input)).resolves.toEqual({ postId: "post-9" });
    expect(body).toEqual(input);
  });

  it("createPost still accepts a legacy un-nested {_id} response", async () => {
    server.use(
      http.post(`${BASE}/posts`, () => HttpResponse.json({ _id: "post-10" })),
    );
    await expect(
      createPost({
        content: "x",
        platforms: [{ platform: "instagram", accountId: "acc-1" }],
        mediaItems: [{ url: "https://cdn.example/a.jpg", type: "image" }],
        publishNow: true,
      }),
    ).resolves.toEqual({ postId: "post-10" });
  });

  it("getPost unwraps the {post} envelope and normalizes id + status", async () => {
    server.use(
      http.get(`${BASE}/posts/post-9`, () =>
        HttpResponse.json({ post: { _id: "post-9", status: "published" } }),
      ),
    );
    await expect(getPost("post-9")).resolves.toEqual({
      postId: "post-9",
      status: "published",
      results: [],
    });
  });

  it("getPost normalizes the real platforms[] entries (populated accountId objects)", async () => {
    server.use(
      http.get(`${BASE}/posts/post-9`, () =>
        HttpResponse.json({
          post: {
            _id: "post-9",
            status: "partial",
            platforms: [
              {
                platform: "tiktok",
                accountId: {
                  _id: "acc-1",
                  platform: "tiktok",
                  username: "agenproperti",
                  isActive: true,
                },
                status: "published",
                publishedAt: "2026-07-01T10:00:05Z",
                platformPostId: "742",
                platformPostUrl: "https://tiktok.com/v/1",
              },
              {
                platform: "threads",
                accountId: "acc-2",
                status: "failed",
                errorMessage: "boom",
                errorCategory: "platform_error",
                errorSource: "platform",
              },
              { platform: "twitter", status: "pending" },
              "garbage",
            ],
          },
        }),
      ),
    );
    await expect(getPost("post-9")).resolves.toEqual({
      postId: "post-9",
      status: "partial",
      results: [
        {
          accountId: "acc-1",
          status: "published",
          postUrl: "https://tiktok.com/v/1",
        },
        { accountId: "acc-2", status: "failed", error: "boom" },
      ],
    });
  });

  it("getPost still parses legacy results[] payloads", async () => {
    server.use(
      http.get(`${BASE}/posts/post-9`, () =>
        HttpResponse.json({
          _id: "post-9",
          status: "partial",
          results: [
            {
              accountId: "acc-1",
              success: true,
              url: "https://tiktok.com/v/1",
            },
            { accountId: "acc-2", status: "failed", error: "boom" },
            { noAccountId: true },
          ],
        }),
      ),
    );
    await expect(getPost("post-9")).resolves.toEqual({
      postId: "post-9",
      status: "partial",
      results: [
        { accountId: "acc-1", success: true, postUrl: "https://tiktok.com/v/1" },
        { accountId: "acc-2", status: "failed", error: "boom" },
      ],
    });
  });
});

describe("error handling", () => {
  it("throws ZernioRateLimitError honoring Retry-After on 429", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () =>
        HttpResponse.json(
          { message: "Rate limit exceeded" },
          { status: 429, headers: { "Retry-After": "17" } },
        ),
      ),
    );

    const error = await listAccounts("prof-123").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ZernioRateLimitError);
    expect((error as ZernioRateLimitError).retryAfterSeconds).toBe(17);
    expect((error as ZernioRateLimitError).status).toBe(429);
  });

  it("defaults Retry-After to 60 seconds when the header is missing", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () =>
        HttpResponse.json({ message: "Rate limit exceeded" }, { status: 429 }),
      ),
    );

    const error = await listAccounts("prof-123").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ZernioRateLimitError);
    expect((error as ZernioRateLimitError).retryAfterSeconds).toBe(60);
  });

  it("surfaces non-2xx responses as ZernioApiError with the body", async () => {
    server.use(
      http.post(`${BASE}/profiles`, () =>
        HttpResponse.json(
          { message: "Profile limit reached", code: "profile_limit" },
          { status: 403 },
        ),
      ),
    );

    const error = await createProfile("Agen Tiga").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ZernioApiError);
    const apiError = error as ZernioApiError;
    expect(apiError.status).toBe(403);
    expect(apiError.code).toBe("profile_limit");
    expect(apiError.message).toBe("Profile limit reached");
    expect(apiError.body).toEqual({
      message: "Profile limit reached",
      code: "profile_limit",
    });
    expect(apiError).not.toBeInstanceOf(ZernioRateLimitError);
  });

  it("reads `error` bodies too (POST /posts validation shape)", async () => {
    server.use(
      http.post(`${BASE}/posts`, () =>
        HttpResponse.json(
          { error: "Platforms are required for non-draft posts" },
          { status: 400 },
        ),
      ),
    );

    const error = await createPost({
      content: "x",
      platforms: [],
      mediaItems: [],
      publishNow: true,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ZernioApiError);
    expect((error as ZernioApiError).status).toBe(400);
    expect((error as ZernioApiError).message).toBe(
      "Platforms are required for non-draft posts",
    );
  });

  it("honors the ZERNIO_API_BASE_URL override (e2e mock support)", async () => {
    vi.stubEnv("ZERNIO_API_BASE_URL", "http://localhost:3000/api/zernio-mock");
    server.use(
      http.post("http://localhost:3000/api/zernio-mock/profiles", () =>
        HttpResponse.json(
          {
            message: "Profile created successfully",
            profile: { _id: "prof-mock" },
          },
          { status: 201 },
        ),
      ),
    );

    await expect(createProfile("Agen Mock")).resolves.toEqual({
      profileId: "prof-mock",
    });
  });
});
