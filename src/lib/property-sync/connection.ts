import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type { PropertyConnection } from "@prisma/client";

import { db } from "@/lib/db";

// Connect flow and bearer-token auth for ditrois/property.
//
// Both the authorization code and the access token are stored as SHA-256
// hashes and shown exactly once. A database leak then yields no usable
// credential — the same reason password hashes exist.

export const SOURCE_SYSTEM = "ditrois-property";

/** Long enough that guessing is hopeless; short enough to be a header. */
const TOKEN_BYTES = 32;
const CODE_TTL_MS = 10 * 60 * 1000;

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function newSecret(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/**
 * Constant-time compare for the client secret.
 *
 * A plain `===` leaks the length of the matching prefix through timing,
 * which is enough to recover a secret one byte at a time.
 */
export function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface IssuedCode {
  code: string;
  expiresAt: Date;
}

/**
 * Issues a single-use authorization code after the agent has consented.
 *
 * Any earlier unused code for this agent is invalidated: an abandoned
 * consent screen must not leave a working code behind.
 */
export async function issueAuthCode(input: {
  agentId: string;
  sourceUserId: string;
  redirectUri: string;
  now?: Date;
}): Promise<IssuedCode> {
  const now = input.now ?? new Date();
  await db.propertyAuthCode.deleteMany({
    where: { agentId: input.agentId, usedAt: null },
  });

  const code = newSecret();
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS);
  await db.propertyAuthCode.create({
    data: {
      codeHash: hashSecret(code),
      agentId: input.agentId,
      sourceUserId: input.sourceUserId,
      redirectUri: input.redirectUri,
      expiresAt,
    },
  });
  return { code, expiresAt };
}

export type ExchangeResult =
  | { ok: true; accessToken: string; connection: PropertyConnection }
  | { ok: false; error: string };

/**
 * Exchanges a code for an access token.
 *
 * The code is consumed by a conditional update rather than a read-then-write:
 * two requests racing with the same code both attempt the update and only
 * one matches `usedAt: null`, so a leaked code cannot be redeemed twice.
 *
 * Reconnecting REPLACES any existing connection for this agent or this
 * property user, which is what keeps the one-to-one rule true without
 * leaving an orphaned token working.
 */
export async function exchangeAuthCode(input: {
  code: string;
  redirectUri: string;
  now?: Date;
}): Promise<ExchangeResult> {
  const now = input.now ?? new Date();
  const codeHash = hashSecret(input.code);

  const claimed = await db.propertyAuthCode.updateMany({
    where: { codeHash, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (claimed.count === 0) {
    return { ok: false, error: "Kode otorisasi tidak valid atau kedaluwarsa." };
  }

  const record = await db.propertyAuthCode.findUniqueOrThrow({
    where: { codeHash },
  });
  // Binding the token to the same redirect_uri the code was issued for stops
  // a stolen code being redeemed against an attacker-controlled callback.
  if (record.redirectUri !== input.redirectUri) {
    return { ok: false, error: "redirect_uri tidak cocok." };
  }

  const accessToken = newSecret();
  const tokenHash = hashSecret(accessToken);

  const connection = await db.$transaction(async (tx) => {
    await tx.propertyConnection.deleteMany({
      where: {
        OR: [{ agentId: record.agentId }, { sourceUserId: record.sourceUserId }],
      },
    });
    return tx.propertyConnection.create({
      data: {
        agentId: record.agentId,
        sourceUserId: record.sourceUserId,
        tokenHash,
      },
    });
  });

  return { ok: true, accessToken, connection };
}

/** Resolves a bearer token to a live connection, or null. */
export async function connectionForToken(
  token: string,
): Promise<PropertyConnection | null> {
  const connection = await db.propertyConnection.findUnique({
    where: { tokenHash: hashSecret(token) },
  });
  if (!connection || connection.revokedAt) return null;
  return connection;
}

/** Reads the bearer token from an Authorization header. */
export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : null;
}
