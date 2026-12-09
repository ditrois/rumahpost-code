import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { createTracker, uniqueSuffix } from "@/lib/__tests__/helpers/db-fixtures";
import {
  bearerToken,
  connectionForToken,
  exchangeAuthCode,
  hashSecret,
  issueAuthCode,
  secretMatches,
} from "@/lib/property-sync/connection";

const tracker = createTracker();

afterEach(async () => {
  await tracker.cleanup();
});

const REDIRECT = "https://property.ditrois.com/integrations/rumahpost/callback";

async function connect(sourceUserId = `pu-${uniqueSuffix()}`) {
  const agent = await tracker.createUser("AGENT");
  const { code } = await issueAuthCode({
    agentId: agent.id,
    sourceUserId,
    redirectUri: REDIRECT,
  });
  return { agent, code, sourceUserId };
}

describe("bearerToken", () => {
  it.each([
    ["Bearer abc123", "abc123"],
    ["bearer abc123", "abc123"],
    ["  Bearer   abc123  ", "abc123"],
  ])("reads %s", (header, expected) => {
    expect(bearerToken(header)).toBe(expected);
  });

  it.each([null, "", "Basic abc123", "abc123"])("rejects %s", (header) => {
    expect(bearerToken(header)).toBeNull();
  });
});

describe("secretMatches", () => {
  it("accepts an exact match and rejects anything else", () => {
    expect(secretMatches("s3cret", "s3cret")).toBe(true);
    expect(secretMatches("s3cret", "s3creT")).toBe(false);
    // Different lengths must not throw — timingSafeEqual requires equal
    // buffers, so the length check has to come first.
    expect(secretMatches("short", "muchlongersecret")).toBe(false);
  });
});

describe("issueAuthCode", () => {
  it("stores only a hash, never the code itself", async () => {
    // A database leak must not hand over a usable credential.
    const { agent, code } = await connect();
    const row = await db.propertyAuthCode.findFirstOrThrow({
      where: { agentId: agent.id },
    });
    expect(row.codeHash).toBe(hashSecret(code));
    expect(row.codeHash).not.toBe(code);
  });

  it("invalidates an earlier unused code for the same agent", async () => {
    // An abandoned consent screen must not leave a working code behind.
    const { agent, code: first } = await connect();
    await issueAuthCode({
      agentId: agent.id,
      sourceUserId: `pu-${uniqueSuffix()}`,
      redirectUri: REDIRECT,
    });

    const result = await exchangeAuthCode({ code: first, redirectUri: REDIRECT });
    expect(result.ok).toBe(false);
  });
});

describe("exchangeAuthCode", () => {
  it("issues a token and stores only its hash", async () => {
    const { agent, code } = await connect();

    const result = await exchangeAuthCode({ code, redirectUri: REDIRECT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const row = await db.propertyConnection.findUniqueOrThrow({
      where: { agentId: agent.id },
    });
    expect(row.tokenHash).toBe(hashSecret(result.accessToken));
    expect(row.tokenHash).not.toBe(result.accessToken);
  });

  it("consumes the code, so a leaked one cannot be redeemed twice", async () => {
    const { code } = await connect();

    const first = await exchangeAuthCode({ code, redirectUri: REDIRECT });
    const second = await exchangeAuthCode({ code, redirectUri: REDIRECT });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
  });

  it("lets only ONE of two concurrent exchanges win", async () => {
    // The guard is a conditional update on usedAt, not read-then-write.
    const { code } = await connect();

    const [a, b] = await Promise.all([
      exchangeAuthCode({ code, redirectUri: REDIRECT }),
      exchangeAuthCode({ code, redirectUri: REDIRECT }),
    ]);

    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });

  it("rejects a mismatched redirect_uri", async () => {
    // Binding the token to the redirect the code was issued for stops a
    // stolen code being redeemed against an attacker's callback.
    const { code } = await connect();

    const result = await exchangeAuthCode({
      code,
      redirectUri: "https://evil.example/callback",
    });
    expect(result).toEqual({ ok: false, error: "redirect_uri tidak cocok." });
  });

  it("rejects an expired code", async () => {
    const { code } = await connect();
    const later = new Date(Date.now() + 11 * 60 * 1000);

    const result = await exchangeAuthCode({
      code,
      redirectUri: REDIRECT,
      now: later,
    });
    expect(result.ok).toBe(false);
  });

  it("replaces an existing connection rather than adding a second", async () => {
    // One property user to one RumahPost agent — reconnecting must not leave
    // the old token working.
    const sourceUserId = `pu-${uniqueSuffix()}`;
    const { agent, code } = await connect(sourceUserId);
    const first = await exchangeAuthCode({ code, redirectUri: REDIRECT });
    if (!first.ok) throw new Error("first exchange failed");

    const { code: second } = await issueAuthCode({
      agentId: agent.id,
      sourceUserId,
      redirectUri: REDIRECT,
    });
    const reconnected = await exchangeAuthCode({
      code: second,
      redirectUri: REDIRECT,
    });
    if (!reconnected.ok) throw new Error("reconnect failed");

    expect(
      await db.propertyConnection.count({ where: { agentId: agent.id } }),
    ).toBe(1);
    // The superseded token stops working immediately.
    expect(await connectionForToken(first.accessToken)).toBeNull();
    expect(await connectionForToken(reconnected.accessToken)).not.toBeNull();
  });
});

describe("connectionForToken", () => {
  it("resolves a live token and refuses a revoked one", async () => {
    const { code } = await connect();
    const result = await exchangeAuthCode({ code, redirectUri: REDIRECT });
    if (!result.ok) throw new Error("exchange failed");

    expect(await connectionForToken(result.accessToken)).not.toBeNull();

    await db.propertyConnection.update({
      where: { id: result.connection.id },
      data: { revokedAt: new Date() },
    });
    // Revoked stops working immediately — there is no refresh token that
    // could keep a disconnected integration alive.
    expect(await connectionForToken(result.accessToken)).toBeNull();
  });

  it("refuses an unknown token", async () => {
    expect(await connectionForToken("not-a-real-token")).toBeNull();
  });
});
