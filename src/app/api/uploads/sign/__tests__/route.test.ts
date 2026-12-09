import type { Session } from "next-auth";
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type MockedFunction,
} from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { POST } from "../route";

// `auth` is overloaded (middleware/handler/session); the route only uses the
// zero-arg session form.
const mockedAuth = auth as unknown as MockedFunction<
  () => Promise<Session | null>
>;

function signRequest(body: unknown): Request {
  return new Request("http://localhost:3000/api/uploads/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "demo-cloud");
  vi.stubEnv("CLOUDINARY_API_KEY", "1234567890");
  vi.stubEnv("CLOUDINARY_API_SECRET", "env-secret");
  mockedAuth.mockResolvedValue({
    user: { id: "user_1", role: "AGENT", hasProfile: true },
    expires: "",
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("POST /api/uploads/sign", () => {
  it("returns 401 without a session", async () => {
    mockedAuth.mockResolvedValue(null);
    const response = await POST(signRequest({ folder: "listings/abc" }));
    expect(response.status).toBe(401);
  });

  it("returns signed params for an allowed folder when authed", async () => {
    const response = await POST(signRequest({ folder: "listings/abc" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      folder: "listings/abc",
      apiKey: "1234567890",
      cloudName: "demo-cloud",
    });
    expect(body.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(body.timestamp).toBeTypeOf("number");
  });

  it("allows nested listings subfolders", async () => {
    const response = await POST(signRequest({ folder: "listings/abc/photos" }));
    expect(response.status).toBe(200);
  });

  it("allows the caller's own payment-proofs folder, signed as authenticated", async () => {
    const response = await POST(
      signRequest({ folder: "payment-proofs/user_1" }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.folder).toBe("payment-proofs/user_1");
    // Private delivery: the upload must be an `authenticated` asset.
    expect(body.type).toBe("authenticated");
  });

  it("does not mark listing uploads as authenticated", async () => {
    const response = await POST(signRequest({ folder: "listings/abc" }));
    const body = await response.json();
    expect(body.type).toBeUndefined();
  });

  it("rejects another user's payment-proofs folder with 403", async () => {
    const response = await POST(
      signRequest({ folder: "payment-proofs/user_2" }),
    );
    expect(response.status).toBe(403);
  });

  it("rejects a nested folder under another user's payment-proofs with 403", async () => {
    const response = await POST(
      signRequest({ folder: "payment-proofs/user_2/nested" }),
    );
    expect(response.status).toBe(403);
  });

  it("returns 400 for a bare payment-proofs folder without subfolder", async () => {
    const response = await POST(signRequest({ folder: "payment-proofs/" }));
    expect(response.status).toBe(400);
  });

  it("returns 400 for a disallowed folder", async () => {
    const response = await POST(signRequest({ folder: "avatars/abc" }));
    expect(response.status).toBe(400);
  });

  it("allows an admin to sign into the audio library folder", async () => {
    mockedAuth.mockResolvedValue({
      user: { id: "admin_1", role: "ADMIN", hasProfile: true },
      expires: "",
    });
    const response = await POST(signRequest({ folder: "audio/tracks" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.folder).toBe("audio/tracks");
    expect(body.type).toBeUndefined();
  });

  it("rejects a non-admin signing into the audio library folder with 403", async () => {
    const response = await POST(signRequest({ folder: "audio/tracks" }));
    expect(response.status).toBe(403);
  });

  it("returns 400 for a bare listings folder without subfolder", async () => {
    const response = await POST(signRequest({ folder: "listings/" }));
    expect(response.status).toBe(400);
  });

  it("returns 400 for a missing folder", async () => {
    const response = await POST(signRequest({}));
    expect(response.status).toBe(400);
  });

  it("returns 400 for a non-JSON body", async () => {
    const response = await POST(
      new Request("http://localhost:3000/api/uploads/sign", {
        method: "POST",
        body: "not json",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("returns 429 after 30 requests per minute for one user", async () => {
    // Own user id: the rate-limit window is per user and module-global.
    mockedAuth.mockResolvedValue({
      user: { id: "user_rate_limited", role: "AGENT", hasProfile: true },
      expires: "",
    });
    for (let i = 0; i < 30; i++) {
      const response = await POST(signRequest({ folder: "listings/abc" }));
      expect(response.status).toBe(200);
    }
    const blocked = await POST(signRequest({ folder: "listings/abc" }));
    expect(blocked.status).toBe(429);
    const body = await blocked.json();
    expect(body.error).toBe("Terlalu banyak percobaan. Coba lagi nanti.");
  });
});
