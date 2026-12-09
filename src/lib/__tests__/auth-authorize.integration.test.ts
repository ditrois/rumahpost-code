import bcrypt from "bcryptjs";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  authorizeCredentials,
  GoogleOnlyAccountError,
  RateLimitedLoginError,
  SuspendedAccountError,
} from "@/lib/credentials-authorize";
import { db } from "@/lib/db";
import { createTracker } from "@/lib/__tests__/helpers/db-fixtures";

// The authorize() path is what a direct POST to
// /api/auth/callback/credentials reaches — it must be rate limited and must
// not leak account existence through bcrypt timing.

const tracker = createTracker();

const PASSWORD = "rahasia-aman-123";

afterEach(async () => {
  vi.restoreAllMocks();
  await tracker.cleanup();
});

async function createCredentialsUser(
  overrides: { suspendedAt?: Date; passwordHash?: string | null } = {},
) {
  const user = await tracker.createUser("AGENT");
  return db.user.update({
    where: { id: user.id },
    data: {
      passwordHash:
        overrides.passwordHash === undefined
          ? await bcrypt.hash(PASSWORD, 10)
          : overrides.passwordHash,
      suspendedAt: overrides.suspendedAt ?? null,
    },
  });
}

function requestFrom(ip: string): Request {
  return new Request("http://localhost:3000/api/auth/callback/credentials", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
  });
}

describe("authorizeCredentials", () => {
  it("returns the user payload for valid credentials", async () => {
    const user = await createCredentialsUser();
    const result = await authorizeCredentials(
      { email: user.email, password: PASSWORD },
      requestFrom("10.0.0.1"),
    );
    expect(result).toMatchObject({
      id: user.id,
      email: user.email,
      role: "AGENT",
      hasProfile: false,
    });
  });

  it("returns null for a wrong password", async () => {
    const user = await createCredentialsUser();
    const result = await authorizeCredentials(
      { email: user.email, password: "salah-total" },
      requestFrom("10.0.0.2"),
    );
    expect(result).toBeNull();
  });

  it("throttles the 6th attempt for one email+IP within a minute", async () => {
    const user = await createCredentialsUser();
    for (let i = 0; i < 5; i++) {
      await expect(
        authorizeCredentials(
          { email: user.email, password: "salah-total" },
          requestFrom("10.9.9.9"),
        ),
      ).resolves.toBeNull();
    }
    await expect(
      authorizeCredentials(
        { email: user.email, password: "salah-total" },
        requestFrom("10.9.9.9"),
      ),
    ).rejects.toBeInstanceOf(RateLimitedLoginError);

    // Different IP, same email: its own window — not locked out.
    await expect(
      authorizeCredentials(
        { email: user.email, password: PASSWORD },
        requestFrom("10.8.8.8"),
      ),
    ).resolves.toMatchObject({ id: user.id });
  });

  it("throttles without a request too (email-only key fallback)", async () => {
    const email = `tanpa-header-${Date.now()}@integration.test`;
    for (let i = 0; i < 5; i++) {
      await expect(
        authorizeCredentials({ email, password: "salah-total" }),
      ).resolves.toBeNull();
    }
    await expect(
      authorizeCredentials({ email, password: "salah-total" }),
    ).rejects.toBeInstanceOf(RateLimitedLoginError);
  });

  it("runs a dummy bcrypt compare on the unknown-email path (no timing oracle)", async () => {
    const compareSpy = vi.spyOn(bcrypt, "compare");
    const result = await authorizeCredentials(
      {
        email: `tidak-terdaftar-${Date.now()}@integration.test`,
        password: "apa-saja-123",
      },
      requestFrom("10.0.0.3"),
    );
    expect(result).toBeNull();
    expect(compareSpy).toHaveBeenCalledTimes(1);
    // The compared hash is a real bcrypt cost-10 hash, matching real users.
    expect(compareSpy.mock.calls[0]![1]).toMatch(/^\$2[aby]\$10\$/);
  });

  it("throws google_only for password-less (Google) accounts", async () => {
    const user = await createCredentialsUser({ passwordHash: null });
    await expect(
      authorizeCredentials(
        { email: user.email, password: PASSWORD },
        requestFrom("10.0.0.4"),
      ),
    ).rejects.toBeInstanceOf(GoogleOnlyAccountError);
  });

  it("throws suspended for a suspended account with the right password", async () => {
    const user = await createCredentialsUser({ suspendedAt: new Date() });
    await expect(
      authorizeCredentials(
        { email: user.email, password: PASSWORD },
        requestFrom("10.0.0.5"),
      ),
    ).rejects.toBeInstanceOf(SuspendedAccountError);
  });

  it("returns null for malformed credentials without touching the limiter", async () => {
    await expect(
      authorizeCredentials({ email: "bukan-email", password: "" }),
    ).resolves.toBeNull();
  });
});
