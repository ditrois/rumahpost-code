import { redirect } from "next/navigation";

import {
  DashboardFrame,
  type FrameSubscription,
} from "@/app/(dashboard)/dashboard-frame";
import { auth } from "@/lib/auth";
import { getActiveSubscription } from "@/lib/billing";
import { db } from "@/lib/db";
import { canUseAgentFeatures } from "@/lib/role-access";

const DAY_MS = 24 * 60 * 60 * 1000;

function daysLeftUntil(endsAt: Date): number {
  return Math.max(0, Math.ceil((endsAt.getTime() - Date.now()) / DAY_MS));
}

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  // Every user of agent features, including admins, must have an AgentProfile
  // so public listings and social posts always have valid contact details.
  // The JWT `hasProfile` flag can be stale, so re-check the DB when false.
  if (canUseAgentFeatures(session.user.role) && !session.user.hasProfile) {
    const profile = await db.agentProfile.findUnique({
      where: { userId: session.user.id },
      select: { id: true },
    });
    if (!profile) redirect("/daftar/lengkapi");
  }

  let subscription: FrameSubscription | null = null;
  let photoUrl: string | null = session.user.image ?? null;

  if (canUseAgentFeatures(session.user.role)) {
    const [active, profile] = await Promise.all([
      getActiveSubscription(session.user.id),
      db.agentProfile.findUnique({
        where: { userId: session.user.id },
        select: { photoUrl: true },
      }),
    ]);
    photoUrl = profile?.photoUrl ?? photoUrl;
    subscription = active?.endsAt
      ? {
          active: true,
          planName: active.plan.name,
          daysLeft: daysLeftUntil(active.endsAt),
        }
      : { active: false, planName: null, daysLeft: null };
  }

  return (
    <DashboardFrame
      userName={session.user.name ?? "Agen"}
      userEmail={session.user.email ?? null}
      photoUrl={photoUrl}
      subscription={subscription}
    >
      {children}
    </DashboardFrame>
  );
}
