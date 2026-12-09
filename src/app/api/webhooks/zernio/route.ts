import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { clientIpFrom, enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import {
  handleWebhookEvent,
  verifyZernioSignature,
  zernioWebhookEventSchema,
} from "@/lib/social/webhook-handlers";

/**
 * Zernio webhook receiver. Verify → dedupe-insert → handle inline (fast) →
 * 200. Zernio expects a 2xx ACK within 5 s and retries on failure, so a 500
 * is returned only for our own processing errors.
 */
export async function POST(request: Request) {
  // Protective ceiling only — legitimate Zernio traffic sits far below it.
  try {
    enforceRateLimit("webhook-zernio", clientIpFrom(request.headers), {
      limit: 300,
      windowMs: 60_000,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return Response.json({ error: "Too many requests" }, { status: 429 });
    }
    throw error;
  }

  const secret = process.env.ZERNIO_WEBHOOK_SECRET;
  if (!secret) {
    logger.error("webhook.zernio.misconfigured", {
      reason: "ZERNIO_WEBHOOK_SECRET is not set",
    });
    return Response.json({ error: "Not configured" }, { status: 500 });
  }

  // The signature covers the RAW body — read it before any JSON parsing.
  const rawBody = await request.text();
  const signature = request.headers.get("x-zernio-signature");
  if (!verifyZernioSignature(rawBody, signature, secret)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = zernioWebhookEventSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json({ error: "Invalid event payload" }, { status: 400 });
  }
  const event = parsed.data;

  // Dedupe: the Zernio event uuid is the primary key — a unique violation
  // means a retry of an event we already accepted. A stored row whose
  // processedAt is still null is a retry of a delivery whose processing
  // FAILED (we answered 500): process it now instead of ACKing it away,
  // otherwise the event would be lost forever (there is no sweeper).
  try {
    await db.webhookEvent.create({
      data: {
        id: event.id,
        event: event.event,
        payload: payload as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const stored = await db.webhookEvent.findUnique({
        where: { id: event.id },
        select: { processedAt: true },
      });
      if (stored?.processedAt) {
        return Response.json({ status: "duplicate" });
      }
      // Fall through: re-run the handler for the unprocessed event. Two
      // concurrent retries could both reach this point — acceptable, the
      // handlers are effectively idempotent (status-guarded updates).
    } else {
      logger.error("webhook.zernio.store_failed", { eventId: event.id, error });
      return Response.json({ error: "Storage failed" }, { status: 500 });
    }
  }

  try {
    await handleWebhookEvent(db, event);
    await db.webhookEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date() },
    });
  } catch (error) {
    logger.error("webhook.zernio.processing_failed", {
      eventId: event.id,
      eventType: event.event,
      error,
    });
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }

  return Response.json({ status: "ok" });
}
