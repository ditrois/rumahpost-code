import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  disconnectAccount,
  fromZernioPlatform,
  listAccounts,
  toZernioPlatform,
  type ZernioPlatform,
} from "@/lib/social/zernio";

export type ConnectCallbackResult =
  | { ok: true; platform: ZernioPlatform }
  | { ok: false; errorCode: ConnectErrorCode };

export type ConnectErrorCode =
  | "profil-tidak-ditemukan"
  | "akun-tidak-ditemukan"
  | "platform-tidak-didukung"
  | "channel_cap"
  | "zernio";

/**
 * Completes the OAuth round-trip after Zernio redirects the agent's browser
 * back to us. Unauthenticated by design: the agent is resolved via the
 * (unguessable) zernioProfileId, and the account data comes from Zernio's
 * listAccounts — never from the query string.
 */
export async function completeSocialConnect(input: {
  profileId: string;
  accountId: string;
}): Promise<ConnectCallbackResult> {
  const profile = await db.agentProfile.findUnique({
    where: { zernioProfileId: input.profileId },
    select: { userId: true },
  });
  if (!profile) return { ok: false, errorCode: "profil-tidak-ditemukan" };

  let accounts;
  try {
    accounts = await listAccounts(input.profileId);
  } catch (error) {
    logger.error("social.callback.list_accounts_failed", {
      profileId: input.profileId,
      error,
    });
    return { ok: false, errorCode: "zernio" };
  }

  const account = accounts.find((a) => a.accountId === input.accountId);
  if (!account) return { ok: false, errorCode: "akun-tidak-ditemukan" };

  const platform = fromZernioPlatform(account.platform);
  if (!platform) return { ok: false, errorCode: "platform-tidak-didukung" };

  // Channel-cap re-check. startConnect already enforces the cap, but a
  // stale authUrl or parallel connects can still land here over cap — and
  // every excess channel bills us at Zernio. Refreshing an
  // already-CONNECTED platform adds nothing; anything else (new platform or
  // reviving a DISCONNECTED one) raises the connected count and must fit
  // the plan. Without a plan the cap is unknowable — mirror startConnect
  // and let it through (SUBSCRIPTION_ENFORCEMENT=off dev flows).
  const existing = await db.socialAccount.findUnique({
    where: { agentId_platform: { agentId: profile.userId, platform } },
    select: { status: true },
  });
  if (existing?.status !== "CONNECTED") {
    const plan = await getActivePlan(profile.userId);
    if (plan) {
      const connectedCount = await db.socialAccount.count({
        where: { agentId: profile.userId, status: "CONNECTED" },
      });
      if (connectedCount >= plan.maxChannels) {
        try {
          await disconnectAccount(account.accountId);
        } catch (error) {
          // Zernio-side cleanup is best-effort; the reconcile story for a
          // dangling account is a manual one, but we must not upsert it.
          logger.error("social.callback.over_cap_disconnect_failed", {
            accountId: account.accountId,
            error,
          });
        }
        return { ok: false, errorCode: "channel_cap" };
      }
    }
  }

  const displayName = account.displayName || account.platform;
  // Re-connecting a platform reuses the row: reset status and connectedAt.
  await db.socialAccount.upsert({
    where: { agentId_platform: { agentId: profile.userId, platform } },
    create: {
      agentId: profile.userId,
      platform,
      zernioAccountId: account.accountId,
      displayName,
      avatarUrl: account.avatarUrl,
    },
    update: {
      zernioAccountId: account.accountId,
      displayName,
      avatarUrl: account.avatarUrl,
      status: "CONNECTED",
      connectedAt: new Date(),
      disconnectedAt: null,
    },
  });

  return { ok: true, platform: toZernioPlatform(platform) };
}
