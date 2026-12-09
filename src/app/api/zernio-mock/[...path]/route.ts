import { randomUUID } from "node:crypto";

// E2E-only Zernio mock. Playwright cannot intercept server-side fetches, so
// the e2e environment points the adapter here via
// ZERNIO_API_BASE_URL=http://localhost:3000/api/zernio-mock and enables the
// routes with E2E_ZERNIO_MOCK=1. Without that flag everything is a 404.
// (Not under api/_mock/: underscore-prefixed app folders are private and
// excluded from routing entirely.)
//
// The "OAuth" is instant: getConnectUrl returns an authUrl that IS our
// callback URL, and listAccounts always contains the deterministic account
// id that the authUrl embedded (zacc-{platform}-{profileId}).

const ZERNIO_PLATFORMS = [
  "instagram",
  "facebook",
  "tiktok",
  "twitter",
  "threads",
  "youtube",
];

type RouteContext = { params: Promise<{ path: string[] }> };

function mockEnabled(): boolean {
  return process.env.E2E_ZERNIO_MOCK === "1";
}

function notFound(): Response {
  return Response.json({ message: "Not found" }, { status: 404 });
}

function mockAccountId(platform: string, profileId: string): string {
  return `zacc-${platform}-${profileId}`;
}

// Posts created through the mock, so GET /posts/:id can answer. Module
// state survives across requests within one `next start` process — enough
// for an e2e run.
const createdPosts = new Map<string, { status: string }>();

export async function POST(request: Request, context: RouteContext) {
  if (!mockEnabled()) return notFound();
  const { path } = await context.params;

  if (path.length === 1 && path[0] === "profiles") {
    const body = (await request.json().catch(() => null)) as {
      name?: string;
    } | null;
    // Real shape: 201 { message, profile: { _id, … } } — id nested.
    return Response.json(
      {
        message: "Profile created successfully",
        profile: {
          _id: `zp-e2e-${randomUUID()}`,
          userId: `zu-e2e-${randomUUID()}`,
          name: body?.name ?? "e2e-profile",
          isDefault: false,
          createdAt: new Date().toISOString(),
        },
      },
      { status: 201 },
    );
  }

  if (path.length === 1 && path[0] === "posts") {
    const body = (await request.json().catch(() => null)) as {
      platforms?: unknown[];
      mediaItems?: unknown[];
    } | null;
    if (
      !body ||
      !Array.isArray(body.platforms) ||
      body.platforms.length === 0 ||
      !Array.isArray(body.mediaItems) ||
      body.mediaItems.length === 0
    ) {
      return Response.json({ error: "Bad request" }, { status: 400 });
    }
    const postId = `zpost-e2e-${randomUUID()}`;
    createdPosts.set(postId, { status: "publishing" });
    // Real shape: 201 { message, post: { _id, … } } — id nested.
    return Response.json(
      {
        post: { _id: postId, status: "publishing", platforms: [] },
        message: "Post scheduled successfully",
      },
      { status: 201 },
    );
  }
  return notFound();
}

export async function GET(request: Request, context: RouteContext) {
  if (!mockEnabled()) return notFound();
  const { path } = await context.params;
  const url = new URL(request.url);

  if (path.length === 2 && path[0] === "connect") {
    const platform = path[1];
    const profileId = url.searchParams.get("profileId") ?? "";
    const redirectUrl = url.searchParams.get("redirect_url") ?? "";
    if (!ZERNIO_PLATFORMS.includes(platform) || !profileId || !redirectUrl) {
      return Response.json({ message: "Bad request" }, { status: 400 });
    }
    const query = new URLSearchParams({
      profileId,
      accountId: mockAccountId(platform, profileId),
      platform,
    });
    // Real shape: { authUrl, state }.
    return Response.json({
      authUrl: `${redirectUrl}?${query}`,
      state: `e2e-${profileId}-${Date.now()}`,
    });
  }

  if (path.length === 1 && path[0] === "accounts") {
    const profileId = url.searchParams.get("profileId") ?? "";
    // Real shape: { accounts, hasAnalyticsAccess } envelope with
    // SocialAccount fields (profilePicture, profileUrl, isActive).
    return Response.json({
      accounts: ZERNIO_PLATFORMS.map((platform) => ({
        _id: mockAccountId(platform, profileId),
        platform,
        profileId,
        username: `e2e-${platform}`,
        displayName: `e2e-${platform}`,
        profilePicture: null,
        profileUrl: `https://${platform}.example/e2e-${platform}`,
        isActive: true,
      })),
      hasAnalyticsAccess: true,
    });
  }

  if (path.length === 2 && path[0] === "posts") {
    const post = createdPosts.get(path[1]!);
    if (!post) return notFound();
    // Real shape: { post: { _id, status, platforms } } — id nested.
    return Response.json({
      post: { _id: path[1], status: post.status, platforms: [] },
    });
  }
  return notFound();
}

export async function DELETE(request: Request, context: RouteContext) {
  if (!mockEnabled()) return notFound();
  const { path } = await context.params;

  if (path.length === 2 && path[0] === "accounts") {
    return Response.json({ message: "Account disconnected successfully" });
  }
  return notFound();
}
