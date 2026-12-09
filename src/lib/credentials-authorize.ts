import { CredentialsSignin } from "@auth/core/errors";
import bcrypt from "bcryptjs";

import { db } from "@/lib/db";
import { clientIpFrom, enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validators/auth";

// Standalone module (no next-auth entrypoint import) so the authorize path
// stays unit/integration-testable outside a Next.js runtime. `auth.ts` wires
// it into the Credentials provider and re-exports the error classes.

/** Thrown when a Google-only account (no password) tries credentials login. */
export class GoogleOnlyAccountError extends CredentialsSignin {
  code = "google_only";
}

/** Thrown when a suspended user tries to sign in with credentials. */
export class SuspendedAccountError extends CredentialsSignin {
  code = "suspended";
}

/** Thrown when the credentials rate limit trips inside authorize(). */
export class RateLimitedLoginError extends CredentialsSignin {
  code = "rate_limited";
}

/**
 * Timing oracle guard: bcrypt hash of a throwaway password (cost 10, same as
 * real hashes) compared against on the unknown-email path so its duration
 * matches the known-email path and does not reveal account existence.
 */
const DUMMY_PASSWORD_HASH =
  "$2b$10$bnvvvdaWu7pzWRJUnRVYY.dMZATlE5fxscPtWWiDUlIOaV7WpSaku";

/**
 * Credentials verification for the Credentials provider.
 *
 * Rate-limited HERE (not only in the login server action): a direct POST to
 * /api/auth/callback/credentials skips the action entirely, so this is the
 * layer that must brake credential stuffing. The action-level limiter stays
 * as defense in depth under its own bucket ("login" vs "login-authorize") so
 * one UI attempt never counts twice against the same window.
 */
export async function authorizeCredentials(
  credentials: Partial<Record<"email" | "password", unknown>>,
  request?: Request,
) {
  const parsed = loginSchema.safeParse(credentials);
  if (!parsed.success) return null;
  const email = parsed.data.email.toLowerCase();

  // Per email+IP, like the action limiter. Without a usable header (direct
  // connection) the key degrades to email-only — still a working brake.
  const ip = request?.headers ? clientIpFrom(request.headers) : "unknown";
  try {
    enforceRateLimit("login-authorize", `${email}:${ip}`, {
      limit: 5,
      windowMs: 60_000,
    });
  } catch (error) {
    if (error instanceof RateLimitError) throw new RateLimitedLoginError();
    throw error;
  }

  const user = await db.user.findUnique({
    where: { email },
    include: { agentProfile: { select: { id: true } } },
  });
  if (!user) {
    // Constant-time-ish rejection: unknown emails must cost one bcrypt
    // compare, exactly like a wrong password for a real account.
    await bcrypt.compare(parsed.data.password, DUMMY_PASSWORD_HASH);
    return null;
  }
  if (!user.passwordHash) throw new GoogleOnlyAccountError();

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!valid) return null;
  if (user.suspendedAt) throw new SuspendedAccountError();

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    role: user.role,
    hasProfile: user.agentProfile !== null,
  };
}
