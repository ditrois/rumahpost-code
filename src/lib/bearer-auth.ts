import { timingSafeEqual } from "node:crypto";

/**
 * Constant-time check of `Authorization: Bearer <secret>` for the cron/worker
 * routes. Returns false when the secret is unset — a misconfigured deploy
 * must fail closed.
 */
export function bearerMatches(
  request: Request,
  secret: string | undefined,
): boolean {
  if (!secret) return false;
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}
