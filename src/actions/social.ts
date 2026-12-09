"use server";

import { SocialPlatform } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireAgent } from "@/lib/agent-guard";
import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { safeAction } from "@/lib/safe-action";
import { siteUrl } from "@/lib/site";
import {
  createProfile,
  disconnectAccount,
  getConnectUrl,
  ZernioApiError,
  ZernioRateLimitError,
} from "@/lib/social/zernio";
import {
  requireActiveSubscription,
  SubscriptionRequiredError,
} from "@/lib/subscription";

export type StartConnectResult =
  | { ok: true; authUrl: string }
  | { ok: false; error: string };

export type SocialActionResult = { ok: true } | { ok: false; error: string };

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";
const RATE_LIMIT_ERROR =
  "Terlalu banyak permintaan. Silakan coba lagi dalam beberapa saat.";

const platformSchema = z.enum(SocialPlatform);

/**
 * Kicks off the OAuth connect flow for one platform. Returns the Zernio
 * authUrl; the client redirects the browser there (window.location) and
 * Zernio sends the agent back to /api/social/callback afterwards.
 */
async function startConnectInner(
  platform: SocialPlatform,
): Promise<StartConnectResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const parsedPlatform = platformSchema.safeParse(platform);
  if (!parsedPlatform.success) return { ok: false, error: GENERIC_ERROR };

  try {
    await requireActiveSubscription(agent.agentId);
  } catch (error) {
    if (error instanceof SubscriptionRequiredError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }

  const existing = await db.socialAccount.findUnique({
    where: {
      agentId_platform: {
        agentId: agent.agentId,
        platform: parsedPlatform.data,
      },
    },
    select: { status: true },
  });
  if (existing?.status === "CONNECTED") {
    return { ok: false, error: "Channel ini sudah terhubung." };
  }

  // Channel cap. With SUBSCRIPTION_ENFORCEMENT=off there may be no plan at
  // all — requireActiveSubscription already let that through, so skip.
  const plan = await getActivePlan(agent.agentId);
  if (plan) {
    const connectedCount = await db.socialAccount.count({
      where: { agentId: agent.agentId, status: "CONNECTED" },
    });
    if (connectedCount >= plan.maxChannels) {
      return {
        ok: false,
        error: `Paket Anda mendukung maksimal ${plan.maxChannels} channel`,
      };
    }
  }

  const profile = await db.agentProfile.findUnique({
    where: { userId: agent.agentId },
    select: { slug: true, zernioProfileId: true },
  });
  if (!profile) return { ok: false, error: GENERIC_ERROR };

  try {
    let zernioProfileId = profile.zernioProfileId;
    if (!zernioProfileId) {
      const created = await createProfile(profile.slug);
      zernioProfileId = created.profileId;
      await db.agentProfile.update({
        where: { userId: agent.agentId },
        data: { zernioProfileId },
      });
    }

    const { authUrl } = await getConnectUrl({
      platform: parsedPlatform.data,
      profileId: zernioProfileId,
      redirectUrl: siteUrl("/api/social/callback"),
    });
    return { ok: true, authUrl };
  } catch (error) {
    if (error instanceof ZernioRateLimitError) {
      return { ok: false, error: RATE_LIMIT_ERROR };
    }
    logger.error("social.start_connect.zernio_failed", {
      agentId: agent.agentId,
      platform: parsedPlatform.data,
      error,
    });
    return { ok: false, error: GENERIC_ERROR };
  }
}

export const startConnect = safeAction(
  "action.social.start_connect",
  startConnectInner,
);

/**
 * Disconnects a channel: deletes the Zernio account (stops its per-account
 * billing) and soft-flips our row. A Zernio 404 means it is already gone —
 * treated as success so the flows never deadlock.
 */
async function disconnectChannelInner(
  socialAccountId: string,
): Promise<SocialActionResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const account = await db.socialAccount.findUnique({
    where: { id: socialAccountId },
    select: { agentId: true, zernioAccountId: true },
  });
  if (!account || account.agentId !== agent.agentId) {
    return { ok: false, error: "Channel tidak ditemukan." };
  }

  try {
    await disconnectAccount(account.zernioAccountId);
  } catch (error) {
    if (error instanceof ZernioRateLimitError) {
      return { ok: false, error: RATE_LIMIT_ERROR };
    }
    if (!(error instanceof ZernioApiError) || error.status !== 404) {
      logger.error("social.disconnect.zernio_failed", {
        socialAccountId,
        error,
      });
      return { ok: false, error: GENERIC_ERROR };
    }
    // 404: already disconnected on Zernio's side — fall through and sync.
  }

  await db.socialAccount.update({
    where: { id: socialAccountId },
    data: { status: "DISCONNECTED", disconnectedAt: new Date() },
  });

  revalidatePath("/dashboard/sosial");
  return { ok: true };
}

export const disconnectChannel = safeAction(
  "action.social.disconnect_channel",
  disconnectChannelInner,
);
