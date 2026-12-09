import { db } from "@/lib/db";
import { reconcileForAgent } from "@/lib/property-sync/reconcile";
import {
  listingsArchived,
  subscriptionExpired,
  subscriptionReminder,
} from "@/lib/emails";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mailer";
import { disconnectAccount, ZernioApiError } from "@/lib/social/zernio";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days an agent keeps published listings after their last subscription ends. */
const GRACE_DAYS = 7;

/**
 * Days after the last subscription ends before the agent's Zernio channels
 * are force-disconnected (each connected account bills us at Zernio).
 */
const DISCONNECT_DAYS = 1;

/**
 * True when `now` is within `days` days before `endsAt` (and not past it).
 * Pure, unit-tested; the cron pairs it with the reminderSentH*At columns for
 * idempotency.
 */
export function isWithinReminderWindow(
  now: Date,
  endsAt: Date,
  days: number,
): boolean {
  const start = endsAt.getTime() - days * DAY_MS;
  return now.getTime() >= start && now.getTime() < endsAt.getTime();
}

/** Whole days left before `endsAt`, rounded up (minimum 0). */
export function daysLeft(now: Date, endsAt: Date): number {
  return Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS));
}

export interface SubscriptionCronCounts {
  expired: number;
  remindedH7: number;
  remindedH1: number;
  archivedListings: number;
  disconnectedChannels: number;
}

/**
 * Daily subscription maintenance: (1) expire past-due ACTIVE subscriptions,
 * (2) send H-7/H-1 renewal reminders (idempotent via reminderSentH*At),
 * (3) archive published listings of agents whose last subscription ended
 * more than GRACE_DAYS ago, (4) disconnect the Zernio channels of agents
 * whose last subscription ended more than DISCONNECT_DAYS ago. `now` is
 * injectable for tests.
 */
export async function runSubscriptionCron(
  now = new Date(),
): Promise<SubscriptionCronCounts> {
  const expired = await expirePastDue(now);
  const remindedH7 = await sendReminders(now, 7);
  const remindedH1 = await sendReminders(now, 1);
  const archivedListings = await archiveAfterGrace(now);
  const disconnectedChannels = await disconnectAfterCommitment(now);
  return {
    expired,
    remindedH7,
    remindedH1,
    archivedListings,
    disconnectedChannels,
  };
}

async function expirePastDue(now: Date): Promise<number> {
  const dueSubscriptions = await db.subscription.findMany({
    where: { status: "ACTIVE", endsAt: { lt: now } },
    select: {
      id: true,
      agentId: true,
      agent: { select: { name: true, email: true } },
    },
  });
  if (dueSubscriptions.length === 0) return 0;

  await db.subscription.updateMany({
    where: { id: { in: dueSubscriptions.map((s) => s.id) } },
    data: { status: "EXPIRED" },
  });
  // A lapsed plan has no allowance, so its synced listings must come down
  // now rather than waiting for property's next daily push — which could be
  // a day of publishing more than the agent pays for.
  for (const subscription of dueSubscriptions) {
    await reconcileForAgent(subscription.agentId);
  }
  for (const subscription of dueSubscriptions) {
    await sendEmail({
      to: subscription.agent.email,
      ...subscriptionExpired(subscription.agent.name),
    });
  }
  return dueSubscriptions.length;
}

async function sendReminders(now: Date, days: 7 | 1): Promise<number> {
  const sentAtColumn = days === 7 ? "reminderSentH7At" : "reminderSentH1At";
  const candidates = await db.subscription.findMany({
    where: {
      status: "ACTIVE",
      [sentAtColumn]: null,
      endsAt: { gt: now, lte: new Date(now.getTime() + days * DAY_MS) },
    },
    select: {
      id: true,
      endsAt: true,
      agent: { select: { name: true, email: true } },
    },
  });

  for (const subscription of candidates) {
    // Mark first: a crash between update and send drops one reminder rather
    // than re-sending on every later run.
    await db.subscription.update({
      where: { id: subscription.id },
      data: { [sentAtColumn]: now },
    });
    await sendEmail({
      to: subscription.agent.email,
      ...subscriptionReminder(
        subscription.agent.name,
        daysLeft(now, subscription.endsAt!),
        subscription.endsAt!,
      ),
    });
  }
  return candidates.length;
}

async function archiveAfterGrace(now: Date): Promise<number> {
  const graceCutoff = new Date(now.getTime() - GRACE_DAYS * DAY_MS);

  // Agents still holding published listings, with subscription history but no
  // ACTIVE subscription reaching past now.
  const agents = await db.user.findMany({
    where: {
      listings: { some: { status: "PUBLISHED" } },
      subscriptions: {
        some: { endsAt: { not: null } },
        none: { status: "ACTIVE", endsAt: { gt: now } },
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      subscriptions: {
        where: { endsAt: { not: null } },
        orderBy: { endsAt: "desc" },
        take: 1,
        select: { endsAt: true },
      },
    },
  });

  let archived = 0;
  for (const agent of agents) {
    const lastEndsAt = agent.subscriptions[0]?.endsAt;
    if (!lastEndsAt || lastEndsAt >= graceCutoff) continue;

    const { count } = await db.listing.updateMany({
      where: { agentId: agent.id, status: "PUBLISHED" },
      data: { status: "ARCHIVED" },
    });
    archived += count;
    if (count > 0) {
      await sendEmail({ to: agent.email, ...listingsArchived(agent.name) });
    }
  }
  return archived;
}

/**
 * Plan-commitment guard: agents whose most recent subscription ended more
 * than DISCONNECT_DAYS ago (and who have no ACTIVE one) get every CONNECTED
 * SocialAccount disconnected at Zernio and soft-flipped locally, with an
 * audit row per channel.
 *
 * A failed Zernio disconnect leaves the row CONNECTED on purpose: the local
 * flip only happens after Zernio confirmed (or 404ed — already gone), so the
 * billing-stop call is retried on the next cron run instead of being lost.
 * Per-account errors never block the remaining accounts or agents.
 */
async function disconnectAfterCommitment(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - DISCONNECT_DAYS * DAY_MS);

  // Mirrors the grace-archive query: subscription history, but no ACTIVE
  // subscription reaching past now — plus at least one CONNECTED channel.
  const agents = await db.user.findMany({
    where: {
      socialAccounts: { some: { status: "CONNECTED" } },
      subscriptions: {
        some: { endsAt: { not: null } },
        none: { status: "ACTIVE", endsAt: { gt: now } },
      },
    },
    select: {
      id: true,
      subscriptions: {
        where: { endsAt: { not: null } },
        orderBy: { endsAt: "desc" },
        take: 1,
        select: { endsAt: true },
      },
      socialAccounts: {
        where: { status: "CONNECTED" },
        select: { id: true, zernioAccountId: true, platform: true },
      },
    },
  });

  let disconnected = 0;
  for (const agent of agents) {
    const lastEndsAt = agent.subscriptions[0]?.endsAt;
    if (!lastEndsAt || lastEndsAt >= cutoff) continue;

    for (const account of agent.socialAccounts) {
      try {
        await disconnectAccount(account.zernioAccountId);
      } catch (error) {
        if (!(error instanceof ZernioApiError) || error.status !== 404) {
          logger.error("cron.subscriptions.auto_disconnect_failed", {
            agentId: agent.id,
            socialAccountId: account.id,
            platform: account.platform,
            error,
          });
          continue; // Stays CONNECTED — retried on the next run.
        }
        // 404: already gone on Zernio's side — fall through and sync.
      }

      await db.socialAccount.update({
        where: { id: account.id },
        data: { status: "DISCONNECTED", disconnectedAt: now },
      });
      await db.auditLog.create({
        data: {
          actorId: agent.id,
          action: "social.auto_disconnect",
          entityType: "SocialAccount",
          entityId: account.id,
          meta: {
            platform: account.platform,
            lastSubscriptionEndsAt: lastEndsAt.toISOString(),
          },
        },
      });
      disconnected += 1;
    }
  }
  return disconnected;
}
