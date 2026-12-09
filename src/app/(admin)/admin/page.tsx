import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ClipboardCheck,
  CreditCard,
  ListChecks,
  Users,
  Wallet,
} from "lucide-react";

import { Card } from "@/components/ui/card";
import { db } from "@/lib/db";

export const metadata: Metadata = {
  title: "Ringkasan",
};

const numberFormatter = new Intl.NumberFormat("id-ID");
const relativeFormatter = new Intl.RelativeTimeFormat("id-ID", {
  numeric: "auto",
});

function timeAgo(date: Date) {
  const diffMinutes = Math.round((date.getTime() - Date.now()) / 60000);
  if (Math.abs(diffMinutes) < 60)
    return relativeFormatter.format(diffMinutes, "minute");
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24)
    return relativeFormatter.format(diffHours, "hour");
  return relativeFormatter.format(Math.round(diffHours / 24), "day");
}

export default async function AdminRingkasanPage() {
  const now = new Date();
  const [
    pendingPayments,
    activeAgents,
    totalListings,
    activeSubscriptions,
    recentPayments,
    recentAgents,
  ] = await Promise.all([
    db.payment.count({ where: { status: "UNDER_REVIEW" } }),
    db.user.count({ where: { role: "AGENT", suspendedAt: null } }),
    db.listing.count(),
    db.subscription.count({
      where: { status: "ACTIVE", endsAt: { gt: now } },
    }),
    db.payment.findMany({
      where: { status: "UNDER_REVIEW" },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: {
        id: true,
        createdAt: true,
        agent: { select: { name: true } },
        subscription: { select: { plan: { select: { name: true } } } },
      },
    }),
    db.user.findMany({
      where: { role: "AGENT" },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, name: true, createdAt: true },
    }),
  ]);

  const activity = [
    ...recentPayments.map((payment) => ({
      id: `pay-${payment.id}`,
      at: payment.createdAt,
      dot: "bg-warning",
      text: `${payment.agent.name} mengunggah bukti pembayaran ${payment.subscription.plan.name}`,
    })),
    ...recentAgents.map((agent) => ({
      id: `agent-${agent.id}`,
      at: agent.createdAt,
      dot: "bg-admin",
      text: `Agen baru mendaftar: ${agent.name}`,
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 6);

  return (
    <div className="flex flex-col gap-8">
      {/* KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/admin/pembayaran" className="group">
          <Card className="h-full border-transparent bg-admin p-5 text-white shadow-md transition-shadow group-hover:shadow-lg">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[13px] font-semibold text-white/85">
                Pembayaran menunggu
              </span>
              <CreditCard className="size-5 text-white/80" aria-hidden />
            </div>
            <p className="text-4xl font-extrabold tabular-nums">
              {numberFormatter.format(pendingPayments)}
            </p>
            <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-white/90">
              Perlu diverifikasi
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </span>
          </Card>
        </Link>

        <KpiCard
          label="Agen aktif"
          value={numberFormatter.format(activeAgents)}
          icon={<Users className="size-5 text-admin" aria-hidden />}
        />
        <KpiCard
          label="Total iklan"
          value={numberFormatter.format(totalListings)}
          icon={<ListChecks className="size-5 text-admin" aria-hidden />}
        />
        <KpiCard
          label="Langganan aktif"
          value={numberFormatter.format(activeSubscriptions)}
          icon={<Wallet className="size-5 text-admin" aria-hidden />}
        />
      </div>

      {/* Quick links */}
      <div className="grid gap-4 sm:grid-cols-2">
        <QuickLink
          href="/admin/pembayaran"
          title="Verifikasi pembayaran"
          hint={
            pendingPayments > 0
              ? `${numberFormatter.format(pendingPayments)} menunggu`
              : "Semua terverifikasi"
          }
          hintClass={pendingPayments > 0 ? "text-warning" : "text-success"}
          icon={<CreditCard className="size-5" aria-hidden />}
        />
        <QuickLink
          href="/admin/iklan"
          title="Moderasi iklan"
          hint="Kelola iklan terbit"
          hintClass="text-muted-foreground"
          icon={<ClipboardCheck className="size-5" aria-hidden />}
        />
      </div>

      {/* Recent activity */}
      <Card className="p-5">
        <h2 className="text-base font-bold tracking-tight text-foreground">
          Aktivitas terbaru
        </h2>
        {activity.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada aktivitas terbaru.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {activity.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-3 text-sm text-muted-foreground"
              >
                <span
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${item.dot}`}
                  aria-hidden
                />
                <span className="min-w-0">
                  <span className="text-foreground">{item.text}</span>{" "}
                  <span className="text-text-subtle">
                    · {timeAgo(item.at)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-semibold text-muted-foreground">
          {label}
        </span>
        <span className="flex size-9 items-center justify-center rounded-lg bg-admin-tint">
          {icon}
        </span>
      </div>
      <p className="text-4xl font-extrabold tabular-nums text-foreground">
        {value}
      </p>
    </Card>
  );
}

function QuickLink({
  href,
  title,
  hint,
  hintClass,
  icon,
}: {
  href: string;
  title: string;
  hint: string;
  hintClass: string;
  icon: React.ReactNode;
}) {
  return (
    <Link href={href} className="group">
      <Card className="flex-row items-center gap-4 p-5 transition-colors group-hover:border-admin">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-admin-tint text-admin">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-foreground">{title}</span>
          <span className={`block text-[13px] font-semibold ${hintClass}`}>
            {hint}
          </span>
        </span>
        <ArrowRight
          className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-admin"
          aria-hidden
        />
      </Card>
    </Link>
  );
}
