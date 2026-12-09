import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { verifyZernioSignature } from "@/lib/social/webhook-handlers";

const SECRET = "unit-test-webhook-secret";

function sign(rawBody: string, secret = SECRET): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

describe("verifyZernioSignature", () => {
  const rawBody = JSON.stringify({
    id: "0d5efju8-9c1b-4f6e-8d2a-1c3b5a7e9f01",
    event: "post.published",
    timestamp: "2026-07-03T10:00:00.000Z",
    postId: "zpost-1",
  });

  it("accepts the real HMAC-SHA256 hex of the raw body", () => {
    expect(verifyZernioSignature(rawBody, sign(rawBody), SECRET)).toBe(true);
  });

  it("rejects a signature computed over a tampered body", () => {
    const tampered = rawBody.replace("post.published", "post.failed");
    expect(verifyZernioSignature(tampered, sign(rawBody), SECRET)).toBe(false);
  });

  it("rejects a signature computed with the wrong secret", () => {
    expect(
      verifyZernioSignature(rawBody, sign(rawBody, "wrong-secret"), SECRET),
    ).toBe(false);
  });

  it("rejects missing or length-mismatched signatures without throwing", () => {
    expect(verifyZernioSignature(rawBody, null, SECRET)).toBe(false);
    expect(verifyZernioSignature(rawBody, "", SECRET)).toBe(false);
    expect(verifyZernioSignature(rawBody, "deadbeef", SECRET)).toBe(false);
  });
});
