import { createHash } from "node:crypto";

import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { applySync } from "@/lib/property-sync/apply";
import { bearerToken, connectionForToken } from "@/lib/property-sync/connection";
import { syncPayloadSchema } from "@/lib/property-sync/payload";

// Receives an eligible-property snapshot from ditrois/property.
//
// Property pushes; RumahPost never calls back. See
// docs/superpowers/specs/2026-08-08-property-sync-contract.md.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * How long a reservation with no response may sit before another request may
 * take it over.
 *
 * Longer than any real sync (the first full sync of ~700 photos took ~14
 * minutes) so a slow run is never treated as abandoned, but short enough
 * that a worker killed mid-sync does not wedge that key forever.
 */
const RESERVATION_STALE_MS = 30 * 60 * 1000;

export async function POST(request: Request) {
  const token = bearerToken(request.headers.get("authorization"));
  const connection = token ? await connectionForToken(token) : null;
  if (!connection) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const raw = await request.text();
  const bodyHash = createHash("sha256").update(raw).digest("hex");
  const idempotencyKey = request.headers.get("idempotency-key");

  // Reserve the key BEFORE doing any work. Writing it afterwards only
  // deduplicates sequential retries, and a client timeout produces a
  // CONCURRENT one — which previously ran a second full sync in parallel.
  let reservationId: string | null = null;
  if (idempotencyKey) {
    try {
      const reserved = await db.propertySyncRequest.create({
        data: { connectionId: connection.id, idempotencyKey, bodyHash },
        select: { id: true },
      });
      reservationId = reserved.id;
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      ) {
        throw error;
      }
      const existing = await db.propertySyncRequest.findUniqueOrThrow({
        where: {
          connectionId_idempotencyKey: {
            connectionId: connection.id,
            idempotencyKey,
          },
        },
      });

      // Same key, different content: a caller bug, not a retry. Replaying
      // the stored answer would be silently wrong.
      if (existing.bodyHash !== bodyHash) {
        return NextResponse.json(
          { error: "idempotency_key_reused" },
          { status: 409 },
        );
      }
      if (existing.response !== null) {
        return NextResponse.json(existing.response);
      }

      const age = Date.now() - existing.createdAt.getTime();
      if (age < RESERVATION_STALE_MS) {
        // The honest answer to "did my timed-out request work?": it is still
        // running. Retrying now would duplicate every photo fetch.
        return NextResponse.json(
          { error: "sync_in_progress" },
          { status: 409, headers: { "Retry-After": "60" } },
        );
      }

      // Abandoned by a killed worker — take it over.
      await db.propertySyncRequest.update({
        where: { id: existing.id },
        data: { createdAt: new Date() },
      });
      reservationId = existing.id;
    }
  }

  const parsed = syncPayloadSchema.safeParse(JSON.parse(raw || "null"));
  if (!parsed.success) {
    if (reservationId) {
      await db.propertySyncRequest.delete({ where: { id: reservationId } });
    }
    return NextResponse.json(
      { error: "invalid_payload", issues: parsed.error.issues.slice(0, 5) },
      { status: 422 },
    );
  }

  try {
    const response = await applySync(connection.agentId, parsed.data);

    if (reservationId) {
      await db.propertySyncRequest.update({
        where: { id: reservationId },
        data: { response: response as unknown as Prisma.InputJsonValue },
      });
    }
    await db.propertyConnection.update({
      where: { id: connection.id },
      data: { lastSyncAt: new Date(), lastError: null },
    });

    return NextResponse.json(response);
  } catch (error) {
    // Release the reservation so a genuine retry is not locked out by a
    // failure it had nothing to do with.
    if (reservationId) {
      await db.propertySyncRequest
        .delete({ where: { id: reservationId } })
        .catch(() => undefined);
    }
    const message = error instanceof Error ? error.message : String(error);
    logger.error("property_sync.failed", { agentId: connection.agentId, error });
    await db.propertyConnection.update({
      where: { id: connection.id },
      data: { lastError: message.slice(0, 500) },
    });
    return NextResponse.json({ error: "sync_failed" }, { status: 500 });
  }
}
