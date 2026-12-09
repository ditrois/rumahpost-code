import type { AutopostJobStatus } from "@prisma/client";
import { CreditCard } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PlatformFormatForm } from "@/app/(dashboard)/dashboard/posting/pengaturan/platform-format-form";
import { PostingConfigForm } from "@/app/(dashboard)/dashboard/posting/pengaturan/posting-config-form";
import { Badge } from "@/components/ui/badge";
import { auth } from "@/lib/auth";
import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";
import { localDateOf } from "@/lib/posting/generate-slots";
import { canUseAgentFeatures } from "@/lib/role-access";
import { dayWindowUtc, maxSlotsPerDay } from "@/lib/posting/slot-generator";

export const metadata: Metadata = {
  title: "Pengaturan Posting",
};

const JOB_STATUS_LABELS: Record<AutopostJobStatus, string> = {
  PENDING: "Menunggu",
  RENDERING: "Membuat video",
  SENDING: "Mengirim",
  SENT: "Terkirim",
  RETRYING: "Dicoba ulang",
  COMPLETED: "Selesai",
  PARTIAL: "Sebagian",
  FAILED: "Gagal",
};

const SKIP_REASON_LABELS: Record<string, string> = {
  NO_ELIGIBLE_LISTING: "Tidak ada iklan yang memenuhi syarat",
  ENQUEUE_RETURNED_NULL: "Tidak dapat diposting (channel/kuota)",
  CLAIM_PROCESSING_ERROR: "Terjadi kesalahan saat memproses",
};

const timeFormatter = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
});

function slotStatus(slot: {
  claimedAt: Date | null;
  skipReason: string | null;
  autopostJob: { status: AutopostJobStatus } | null;
}): { label: string; variant: "success" | "warning" | "info" | "muted" | "destructive" } {
  if (slot.autopostJob) {
    const failed = slot.autopostJob.status === "FAILED";
    return {
      label: JOB_STATUS_LABELS[slot.autopostJob.status],
      variant: failed ? "destructive" : "warning",
    };
  }
  if (slot.skipReason) {
    return {
      label: SKIP_REASON_LABELS[slot.skipReason] ?? slot.skipReason,
      variant: "muted",
    };
  }
  if (!slot.claimedAt) {
    return { label: "Terjadwal", variant: "info" };
  }
  return { label: "Diproses", variant: "warning" };
}

export default async function PostingSettingsPage() {
  const session = await auth();
  if (!session?.user || !canUseAgentFeatures(session.user.role))
    redirect("/dashboard");
  const agentId = session.user.id;

  const [plan, config, categoryRows, channels, storedFormats] = await Promise.all([
    getActivePlan(agentId),
    db.agentPostingConfig.findUnique({ where: { agentId } }),
    db.audio.findMany({
      where: { isActive: true },
      select: { category: true },
      distinct: ["category"],
      orderBy: { category: "asc" },
    }),
    db.socialAccount.findMany({
      where: { agentId, status: "CONNECTED" },
      orderBy: { connectedAt: "asc" },
      select: { platform: true, displayName: true },
    }),
    db.agentPlatformFormat.findMany({
      where: { agentId },
      select: { platform: true, mediaFormat: true, overlayTemplate: true },
    }),
  ]);

  // An absent row means video — the same default the sender applies, so the
  // form shows exactly what a post would do today.
  const formatByPlatform = new Map(
    storedFormats.map((row) => [row.platform, row]),
  );
  const platformRows = channels.map((channel) => {
    const stored = formatByPlatform.get(channel.platform);
    return {
      platform: channel.platform,
      displayName: channel.displayName,
      mediaFormat: stored?.mediaFormat ?? "VIDEO",
      overlayTemplate: stored?.overlayTemplate ?? "NONE",
    };
  });

  const timezone = config?.timezone ?? "Asia/Jakarta";
  // dayWindowUtc/pickSlotsForDay expect a DAY KEY (the local calendar day
  // anchored at UTC midnight), not a live instant — passing `new Date()`
  // directly reads getUTCFullYear/Month/Date off "now", which is still
  // YESTERDAY's UTC date for all of 00:00–07:00 WIB (WIB is UTC+7). That
  // showed yesterday's slots as "today" for the first seven hours of every
  // local day. localDateOf is the same day-key derivation generate-slots.ts
  // uses to decide what "today" already has slots.
  const { start, end } = dayWindowUtc(localDateOf(new Date(), timezone), timezone);
  const todaySlots = await db.postingSlot.findMany({
    where: { agentId, scheduledAt: { gte: start, lt: end } },
    orderBy: { scheduledAt: "asc" },
    include: { autopostJob: { select: { status: true } } },
  });

  // The scheduler can never pack more than this many slots into a day
  // regardless of plan — the form's postsPerDay input is capped by whichever
  // of the two (plan quota, scheduler capacity) is smaller.
  const maxPostsPerDay = Math.min(
    plan?.postsPerDay ?? 0,
    maxSlotsPerDay(),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Pengaturan Posting
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Atur jadwal dan tampilan posting otomatis iklan Anda ke sosial
          media.
        </p>
      </div>

      {!plan ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border bg-card/50 p-6">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-warning-tint text-warning">
            <CreditCard className="size-5" />
          </span>
          <p className="text-muted-foreground">
            Diperlukan langganan aktif untuk mengatur posting otomatis.
            Kunjungi halaman Langganan untuk berlangganan.
          </p>
        </div>
      ) : (
        <PostingConfigForm
          initial={{
            isActive: config?.isActive ?? false,
            postsPerDay: config?.postsPerDay ?? 1,
            timezone: config?.timezone ?? "Asia/Jakarta",
            watermarkText: config?.watermarkText ?? "",
            hidePrice: config?.hidePrice ?? false,
            audioCategory: config?.audioCategory ?? "",
          }}
          maxPostsPerDay={maxPostsPerDay}
          audioCategories={categoryRows.map((row) => row.category)}
        />
      )}

      <div className="flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold tracking-tight">
            Format per Platform
          </h2>
          <p className="text-sm text-muted-foreground">
            Pilih video atau gambar untuk setiap channel. Satu jadwal dapat
            mengirim video ke satu platform dan gambar ke platform lain.
          </p>
        </div>
        <PlatformFormatForm initial={platformRows} />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-bold tracking-tight">
          Jadwal Hari Ini
        </h2>
        {todaySlots.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada slot posting terjadwal untuk hari ini.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {todaySlots.map((slot) => {
              const status = slotStatus(slot);
              return (
                <li
                  key={slot.id}
                  data-testid="posting-slot"
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-sm"
                >
                  <span className="font-medium tabular-nums">
                    {timeFormatter.format(slot.scheduledAt)}
                  </span>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
