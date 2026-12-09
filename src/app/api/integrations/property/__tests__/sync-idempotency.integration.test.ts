import { createHash } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/property-sync/apply", () => ({
  applySync: vi.fn(),
}));

import { db } from "@/lib/db";
import { createTracker, uniqueSuffix } from "@/lib/__tests__/helpers/db-fixtures";
import { applySync } from "@/lib/property-sync/apply";
import { exchangeAuthCode, issueAuthCode } from "@/lib/property-sync/connection";
import { POST } from "@/app/api/integrations/property/sync/route";

// Regression cover for what actually happened in production on the first
// real sync: property timed out at 120s while the sync was still running,
// retried with the SAME Idempotency-Key, and the retry ran a SECOND full
// sync in parallel — ~700 photos fetched and uploaded twice, and the loser's
// insert then failed the unique constraint.
//
// The cause was writing the idempotency row AFTER the work. That only
// deduplicates SEQUENTIAL retries; a client timeout produces a concurrent
// one.

const mockedApply = vi.mocked(applySync);
const tracker = createTracker();

afterEach(async () => {
  vi.clearAllMocks();
  await tracker.cleanup();
});

const REDIRECT = "https://property.ditrois.com/oauth/rumahpost/callback";
const PAYLOAD = { mode: "full" as const, properties: [] };
const RESULT = {
  synced: 0,
  selected: 0,
  archived: 0,
  rejected: [],
  plan: null,
};

async function connect() {
  const agent = await tracker.createUser("AGENT");
  const { code } = await issueAuthCode({
    agentId: agent.id,
    sourceUserId: `pu-${uniqueSuffix()}`,
    redirectUri: REDIRECT,
  });
  const result = await exchangeAuthCode({ code, redirectUri: REDIRECT });
  if (!result.ok) throw new Error("connect failed");
  return { agent, token: result.accessToken, connection: result.connection };
}

function syncRequest(token: string, key: string | null, body: unknown = PAYLOAD) {
  return new Request("https://rumahpost.com/api/integrations/property/sync", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(key ? { "idempotency-key": key } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("sync idempotency", () => {
  it("refuses a CONCURRENT retry instead of running a second sync", async () => {
    const { token } = await connect();
    const key = `idem-${uniqueSuffix()}`;

    // Hold the first sync open, exactly like a run that outlives the
    // client's timeout.
    let release!: () => void;
    mockedApply.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return RESULT;
    });

    const first = POST(syncRequest(token, key));
    await vi.waitFor(() => expect(mockedApply).toHaveBeenCalledOnce());

    // The retry arrives while the first is still working.
    const retry = await POST(syncRequest(token, key));

    expect(retry.status).toBe(409);
    expect(await retry.json()).toEqual({ error: "sync_in_progress" });
    expect(retry.headers.get("Retry-After")).toBe("60");
    // THE assertion: the work did not run twice.
    expect(mockedApply).toHaveBeenCalledOnce();

    release();
    expect((await first).status).toBe(200);
  });

  it("replays the first response once the sync has finished", async () => {
    const { token } = await connect();
    const key = `idem-${uniqueSuffix()}`;
    mockedApply.mockResolvedValue({ ...RESULT, synced: 7 });

    const first = await POST(syncRequest(token, key));
    const second = await POST(syncRequest(token, key));

    expect(await first.json()).toEqual({ ...RESULT, synced: 7 });
    expect(await second.json()).toEqual({ ...RESULT, synced: 7 });
    expect(mockedApply).toHaveBeenCalledOnce();
  });

  it("rejects the same key carrying different content", async () => {
    // A caller bug, not a retry — replaying the stored answer would be
    // silently wrong.
    const { token } = await connect();
    const key = `idem-${uniqueSuffix()}`;
    mockedApply.mockResolvedValue(RESULT);

    await POST(syncRequest(token, key));
    const different = await POST(
      syncRequest(token, key, { mode: "partial", properties: [] }),
    );

    expect(different.status).toBe(409);
    expect(await different.json()).toEqual({ error: "idempotency_key_reused" });
  });

  it("frees the key when the sync fails, so a real retry can proceed", async () => {
    const { token } = await connect();
    const key = `idem-${uniqueSuffix()}`;
    mockedApply.mockRejectedValueOnce(new Error("boom"));

    const failed = await POST(syncRequest(token, key));
    expect(failed.status).toBe(500);

    mockedApply.mockResolvedValueOnce({ ...RESULT, synced: 3 });
    const retried = await POST(syncRequest(token, key));

    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual({ ...RESULT, synced: 3 });
  });

  it("takes over a reservation abandoned by a killed worker", async () => {
    // Without this a crashed sync would wedge that key forever.
    const { token, connection } = await connect();
    const key = `idem-${uniqueSuffix()}`;
    await db.propertySyncRequest.create({
      data: {
        connectionId: connection.id,
        idempotencyKey: key,
        bodyHash: createHash("sha256")
          .update(JSON.stringify(PAYLOAD))
          .digest("hex"),
        createdAt: new Date(Date.now() - 31 * 60 * 1000),
      },
    });
    mockedApply.mockResolvedValueOnce({ ...RESULT, synced: 2 });

    const response = await POST(syncRequest(token, key));

    expect(response.status).toBe(200);
    expect(mockedApply).toHaveBeenCalledOnce();
  });

  it("still works with no Idempotency-Key at all", async () => {
    const { token } = await connect();
    mockedApply.mockResolvedValue(RESULT);

    const response = await POST(syncRequest(token, null));

    expect(response.status).toBe(200);
    expect(await db.propertySyncRequest.count()).toBe(0);
  });
});
