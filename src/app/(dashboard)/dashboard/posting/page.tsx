import type {
  AutopostAttemptStatus,
  AutopostJobStatus,
  AutopostTrigger,
} from "@prisma/client";
import { Send } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { auth } from "@/lib/auth";
import { listingImageUrl } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { canUseAgentFeatures } from "@/lib/role-access";
import { PlatformIcon } from "@/components/social/platform-icon";
import { PLATFORM_ORDER } from "@/lib/social/platforms";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Posting",
};

const PAGE_SIZE = 10;

const TRIGGER_LABELS: Record<AutopostTrigger, string> = {
  PUBLISH: "Terbit",
  MANUAL: "Manual",
  SCHEDULED: "Terjadwal",
};

const JOB_STATUS_META: Record<
  AutopostJobStatus,
  {
    label: string;
    variant:
      | "success"
      | "warning"
      | "info"
      | "muted"
      | "destructive";
  }
> = {
  PENDING: { label: "Menunggu", variant: "warning" },
  RENDERING: { label: "Membuat video", variant: "warning" },
  SENDING: { label: "Mengirim", variant: "warning" },
  SENT: { label: "Terkirim", variant: "success" },
  RETRYING: { label: "Dicoba ulang", variant: "warning" },
  COMPLETED: { label: "Selesai", variant: "success" },
  PARTIAL: { label: "Sebagian", variant: "info" },
  FAILED: { label: "Gagal", variant: "destructive" },
};

const ATTEMPT_STATUS_LABELS: Record<AutopostAttemptStatus, string> = {
  PENDING: "Menunggu",
  SENT: "Terkirim",
  POSTED: "Diposting",
  FAILED: "Gagal",
  SKIPPED: "Dilewati",
};

const SKIP_REASON_LABELS: Record<string, string> = {
  CHANNEL_DISCONNECTED: "Channel terputus",
  CHANNEL_QUOTA: "Kuota channel paket penuh",
  VIDEO_RENDER_FAILED: "Video gagal dibuat",
  SUBSCRIPTION_INACTIVE: "Langganan tidak aktif",
  LISTING_UNPUBLISHED: "Iklan tidak terbit",
};

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

function attemptDetail(attempt: {
  status: AutopostAttemptStatus;
  skipReason: string | null;
  errorMessage: string | null;
}): string | null {
  if (attempt.status === "SKIPPED" && attempt.skipReason) {
    return SKIP_REASON_LABELS[attempt.skipReason] ?? attempt.skipReason;
  }
  if (attempt.status === "FAILED" && attempt.errorMessage) {
    return attempt.errorMessage;
  }
  return null;
}

export default async function PostingPage({
  searchParams,
}: {
  searchParams: Promise<{ halaman?: string }>;
}) {
  const session = await auth();
  if (!session?.user || !canUseAgentFeatures(session.user.role))
    redirect("/dashboard");
  const agentId = session.user.id;

  const { halaman } = await searchParams;
  const requested = Number.parseInt(halaman ?? "1", 10);
  const page = Number.isNaN(requested) || requested < 1 ? 1 : requested;

  const [jobs, total] = await Promise.all([
    db.autopostJob.findMany({
      where: { agentId },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        listing: {
          select: {
            title: true,
            slug: true,
            photos: {
              orderBy: { sortOrder: "asc" },
              take: 1,
              select: { cloudinaryPublicId: true },
            },
          },
        },
        attempts: {
          include: { socialAccount: { select: { platform: true } } },
        },
      },
    }),
    db.autopostJob.count({ where: { agentId } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">
            Posting
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Riwayat posting otomatis iklan Anda ke channel sosial media.
          </p>
        </div>
        <Link
          href="/dashboard/posting/pengaturan"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Pengaturan Posting
        </Link>
      </div>

      {total === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-border bg-card/50 p-12 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-brand-tint text-brand">
            <Send className="size-6" />
          </span>
          <p className="text-muted-foreground">
            Belum ada posting. Aktifkan posting otomatis di Pengaturan Posting
            untuk mulai memposting iklan Anda secara otomatis ke sosial
            media.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {jobs.map((job) => {
            const jobStatus = JOB_STATUS_META[job.status];
            const cover = job.listing.photos[0];
            const attempts = [...job.attempts].sort(
              (a, b) =>
                PLATFORM_ORDER.indexOf(a.socialAccount.platform) -
                PLATFORM_ORDER.indexOf(b.socialAccount.platform),
            );
            return (
              <li
                key={job.id}
                data-testid="posting-job"
                className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:flex-row"
              >
                {cover ? (
                  <Image
                    src={listingImageUrl(cover.cloudinaryPublicId, "card")}
                    alt=""
                    width={160}
                    height={120}
                    unoptimized
                    className="h-24 w-32 shrink-0 rounded-lg bg-muted object-cover"
                  />
                ) : (
                  <div className="flex h-24 w-32 shrink-0 items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">
                    Tanpa foto
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/properti/${job.listing.slug}`}
                      className="truncate font-semibold hover:underline"
                    >
                      {job.listing.title}
                    </Link>
                    <Badge variant={jobStatus.variant}>{jobStatus.label}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {TRIGGER_LABELS[job.trigger]} &middot;{" "}
                    {dateFormatter.format(job.createdAt)}
                  </p>
                  {job.status === "FAILED" && job.error && (
                    <p className="mt-1 text-sm text-destructive">
                      {job.error}
                    </p>
                  )}
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {attempts.map((attempt) => {
                      const detail = attemptDetail(attempt);
                      return (
                        <li
                          key={attempt.id}
                          data-testid={`attempt-${attempt.socialAccount.platform.toLowerCase()}`}
                          title={detail ?? undefined}
                          className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-xs"
                        >
                          <PlatformIcon
                            platform={attempt.socialAccount.platform}
                            className="size-5"
                          />
                          <span
                            className={cn(
                              "font-medium",
                              attempt.status === "FAILED" && "text-destructive",
                              attempt.status === "POSTED" && "text-success",
                            )}
                          >
                            {ATTEMPT_STATUS_LABELS[attempt.status]}
                          </span>
                          {detail && (
                            <span className="max-w-48 truncate text-muted-foreground">
                              — {detail}
                            </span>
                          )}
                          {attempt.status === "POSTED" &&
                            attempt.platformPostUrl && (
                              <a
                                href={attempt.platformPostUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-primary hover:underline"
                              >
                                Lihat
                              </a>
                            )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <nav
          aria-label="Navigasi halaman"
          className="mt-6 flex items-center justify-between text-sm"
        >
          {page > 1 ? (
            <Link
              href={`/dashboard/posting?halaman=${page - 1}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Sebelumnya
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Halaman {page} dari {totalPages}
          </span>
          {page < totalPages ? (
            <Link
              href={`/dashboard/posting?halaman=${page + 1}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Berikutnya
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
