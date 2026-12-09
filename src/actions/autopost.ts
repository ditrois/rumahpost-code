"use server";

import { revalidatePath } from "next/cache";

import { requireAgent } from "@/lib/agent-guard";
import { db } from "@/lib/db";
import { safeAction } from "@/lib/safe-action";
import { enqueueAutopost, RESHARE_COOLDOWN_MS } from "@/lib/social/autopost";

export type ReshareResult = { ok: true } | { ok: false; error: string };

/**
 * Manually re-shares a PUBLISHED listing to the agent's connected channels.
 * Rate-limited to one autopost job per listing per 24 h (any trigger).
 * `onlyFailed` restricts the new job to channels whose latest attempt for
 * this listing FAILED.
 */
async function reshareListingInner(
  listingId: string,
  options: { onlyFailed?: boolean } = {},
): Promise<ReshareResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;
  const agentId = agent.agentId;

  const listing = await db.listing.findUnique({
    where: { id: listingId },
    select: { agentId: true, status: true },
  });
  if (!listing || listing.agentId !== agentId) {
    return { ok: false, error: "Iklan tidak ditemukan." };
  }
  if (listing.status !== "PUBLISHED") {
    return {
      ok: false,
      error: "Hanya iklan yang sedang terbit dapat diposting ulang.",
    };
  }

  const recentJob = await db.autopostJob.findFirst({
    where: {
      listingId,
      createdAt: { gt: new Date(Date.now() - RESHARE_COOLDOWN_MS) },
    },
    select: { id: true },
  });
  if (recentJob) {
    return { ok: false, error: "Tunggu 24 jam antar posting ulang" };
  }

  const connectedCount = await db.socialAccount.count({
    where: { agentId, status: "CONNECTED" },
  });
  if (connectedCount === 0) {
    return {
      ok: false,
      error: "Belum ada channel sosial media yang terhubung.",
    };
  }

  const jobId = await enqueueAutopost({
    listingId,
    agentId,
    trigger: "MANUAL",
    onlyFailed: options.onlyFailed,
  });
  if (!jobId) {
    // Kill switch, no matching channels for onlyFailed, or enqueue error.
    return {
      ok: false,
      error: "Posting ulang tidak tersedia saat ini. Silakan coba lagi nanti.",
    };
  }

  revalidatePath("/dashboard/posting");
  return { ok: true };
}

export const reshareListing = safeAction(
  "action.autopost.reshare",
  reshareListingInner,
);
