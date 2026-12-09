import type { Metadata } from "next";
import {
  ArrowRight,
  Building2,
  Check,
  CreditCard,
  Plus,
  Send,
  Share2,
  TrendingUp,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { PlatformIcon } from "@/components/social/platform-icon";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { getActiveSubscription } from "@/lib/billing";
import { listingImageUrl } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { formatRupiahShort, listingPriceSuffix } from "@/lib/format";
import { canUseAgentFeatures } from "@/lib/role-access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Dashboard",
};

const DAY_MS = 24 * 60 * 60 * 1000;

const LISTING_STATUS_META = {
  DRAFT: { label: "Draf", variant: "muted" },
  PUBLISHED: { label: "Terbit", variant: "success" },
  SOLD: { label: "Terjual", variant: "muted" },
  ARCHIVED: { label: "Diarsipkan", variant: "muted" },
} as const;

const JOB_STATUS_META = {
  PENDING: { label: "Menunggu", variant: "warning" },
  RENDERING: { label: "Membuat video", variant: "warning" },
  SENDING: { label: "Mengirim", variant: "warning" },
  SENT: { label: "Terkirim", variant: "success" },
  RETRYING: { label: "Dicoba ulang", variant: "warning" },
  COMPLETED: { label: "Selesai", variant: "success" },
  PARTIAL: { label: "Sebagian", variant: "info" },
  FAILED: { label: "Gagal", variant: "destructive" },
} as const;

const dateFormatter = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });

function daysLeftUntil(endsAt: Date): number {
  return Math.max(0, Math.ceil((endsAt.getTime() - Date.now()) / DAY_MS));
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Building2;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-1 font-heading text-2xl font-extrabold tracking-tight tabular-nums">
            {value}
          </p>
          {hint && (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>
          )}
        </div>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand">
          <Icon className="size-5" />
        </span>
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  if (!canUseAgentFeatures(session.user.role)) {
    return (
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Dashboard
        </h1>
        <p className="mt-2 text-muted-foreground">
          Selamat datang, {session.user.name}.
        </p>
      </div>
    );
  }

  const agentId = session.user.id;
  const agentName = session.user.name ?? "Agen";
  const [
    active,
    publishedCount,
    totalListings,
    connectedChannels,
    postingCount,
    recentListings,
    recentJobs,
  ] = await Promise.all([
    getActiveSubscription(agentId),
    db.listing.count({ where: { agentId, status: "PUBLISHED" } }),
    db.listing.count({ where: { agentId } }),
    db.socialAccount.count({ where: { agentId, status: "CONNECTED" } }),
    db.autopostJob.count({ where: { agentId } }),
    db.listing.findMany({
      where: { agentId },
      orderBy: { updatedAt: "desc" },
      take: 4,
      select: {
        id: true,
        title: true,
        priceIdr: true,
        priceUnit: true,
        purpose: true,
        rentPeriod: true,
        status: true,
        photos: {
          orderBy: { sortOrder: "asc" },
          take: 1,
          select: { cloudinaryPublicId: true },
        },
      },
    }),
    db.autopostJob.findMany({
      where: { agentId },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: {
        id: true,
        status: true,
        createdAt: true,
        listing: { select: { title: true } },
        attempts: {
          select: { id: true, socialAccount: { select: { platform: true } } },
        },
      },
    }),
  ]);

  const daysLeft = active?.endsAt ? daysLeftUntil(active.endsAt) : null;

  const showBanner = active === null;

  const steps = [
    { label: "Lengkapi profil agen", done: true },
    { label: "Aktifkan langganan", done: active !== null },
    { label: "Hubungkan sosial media", done: connectedChannels > 0 },
    { label: "Pasang iklan pertama", done: totalListings > 0 },
  ];
  const showChecklist = steps.some((step) => !step.done);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Dashboard
        </h1>
        <p className="mt-1 text-muted-foreground">
          Selamat datang, {agentName}.
        </p>
      </div>

      {showBanner && (
        <Card className="border-warning/40 bg-warning-tint/60">
          <CardContent className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-warning-tint text-warning">
                <CreditCard className="size-5" />
              </span>
              <div>
                <p className="font-semibold text-foreground">
                  Langganan belum aktif
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Pilih paket untuk mulai memasang iklan dan posting otomatis ke
                  sosial media.
                </p>
              </div>
            </div>
            <Link
              href="/dashboard/langganan"
              className={cn(buttonVariants(), "shrink-0")}
            >
              Pilih Paket
            </Link>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          icon={Building2}
          label="Iklan aktif"
          value={String(publishedCount)}
          hint={`${totalListings} total iklan`}
        />
        <StatCard
          icon={Share2}
          label="Channel terhubung"
          value={String(connectedChannels)}
        />
        <StatCard
          icon={Send}
          label="Posting terkirim"
          value={String(postingCount)}
        />
        <StatCard
          icon={TrendingUp}
          label="Langganan"
          value={active ? (active.plan.name ?? "Aktif") : "Nonaktif"}
          hint={
            daysLeft != null ? `${daysLeft} hari tersisa` : "Belum berlangganan"
          }
        />
      </div>

      {showChecklist && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Langkah awal</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2">
              {steps.map((step) => (
                <li key={step.label} className="flex items-center gap-3">
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full",
                      step.done
                        ? "bg-success-tint text-success"
                        : "border border-dashed border-border text-muted-foreground",
                    )}
                  >
                    {step.done && <Check className="size-3.5" />}
                  </span>
                  <span
                    className={cn(
                      "text-sm",
                      step.done
                        ? "text-muted-foreground line-through"
                        : "font-medium text-foreground",
                    )}
                  >
                    {step.label}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/dashboard/iklan/baru"
          className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Plus className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Buat Iklan Baru</p>
            <p className="text-sm text-muted-foreground">
              Pasang properti dan tayang otomatis.
            </p>
          </div>
          <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link
          href="/dashboard/sosial"
          className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand">
            <Share2 className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Hubungkan Media Sosial</p>
            <p className="text-sm text-muted-foreground">
              Sambungkan akun untuk posting otomatis.
            </p>
          </div>
          <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Iklan terbaru</CardTitle>
            <CardAction>
              <Link
                href="/dashboard/iklan"
                className="text-sm font-medium text-brand hover:underline"
              >
                Lihat semua
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            {recentListings.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Belum ada iklan.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {recentListings.map((listing) => {
                  const status = LISTING_STATUS_META[listing.status];
                  const cover = listing.photos[0];
                  const price = formatRupiahShort(Number(listing.priceIdr));
                  return (
                    <li key={listing.id} className="flex items-center gap-3">
                      {cover ? (
                        <Image
                          src={listingImageUrl(cover.cloudinaryPublicId, "card")}
                          alt=""
                          width={80}
                          height={60}
                          unoptimized
                          className="h-12 w-16 shrink-0 rounded-lg bg-muted object-cover"
                        />
                      ) : (
                        <div className="h-12 w-16 shrink-0 rounded-lg bg-muted" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {listing.title}
                        </p>
                        <p className="text-xs font-semibold text-brand tabular-nums">
                          {price}
                          {listingPriceSuffix(
                            listing.priceUnit,
                            listing.purpose,
                            listing.rentPeriod,
                          )}
                        </p>
                      </div>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Aktivitas posting</CardTitle>
            <CardAction>
              <Link
                href="/dashboard/posting"
                className="text-sm font-medium text-brand hover:underline"
              >
                Lihat semua
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            {recentJobs.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Belum ada posting.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {recentJobs.map((job) => {
                  const status = JOB_STATUS_META[job.status];
                  return (
                    <li key={job.id} className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {job.listing.title}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5">
                          {job.attempts.slice(0, 6).map((attempt) => (
                            <PlatformIcon
                              key={attempt.id}
                              platform={attempt.socialAccount.platform}
                              className="size-4"
                            />
                          ))}
                          <span className="ml-1 text-xs text-muted-foreground">
                            {dateFormatter.format(job.createdAt)}
                          </span>
                        </div>
                      </div>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
