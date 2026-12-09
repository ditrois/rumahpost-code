import type { Metadata } from "next";
import type { PaymentStatus } from "@prisma/client";
import Image from "next/image";
import Link from "next/link";
import { Info } from "lucide-react";

import { PaymentReviewActions } from "@/app/(admin)/admin/pembayaran/payment-review-actions";
import { Badge } from "@/components/ui/badge";
import { signedProofUrl } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Pembayaran",
};

type BadgeVariant = React.ComponentProps<typeof Badge>["variant"];

const TABS: {
  status: PaymentStatus;
  label: string;
}[] = [
  { status: "UNDER_REVIEW", label: "Menunggu Verifikasi" },
  { status: "AWAITING_PROOF", label: "Menunggu Bukti" },
  { status: "APPROVED", label: "Disetujui" },
  { status: "REJECTED", label: "Ditolak" },
];

const STATUS_BADGE: Record<PaymentStatus, { label: string; variant: BadgeVariant }> =
  {
    UNDER_REVIEW: { label: "Menunggu", variant: "warning" },
    AWAITING_PROOF: { label: "Menunggu bukti", variant: "muted" },
    APPROVED: { label: "Disetujui", variant: "success" },
    REJECTED: { label: "Ditolak", variant: "destructive" },
  };

const METHOD_LABELS = { BANK_TRANSFER: "Transfer Bank", QRIS: "QRIS" } as const;

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

function parseStatus(value: string | undefined): PaymentStatus {
  const match = TABS.find((tab) => tab.status === value);
  return match?.status ?? "UNDER_REVIEW";
}

export default async function AdminPembayaranPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const status = parseStatus((await searchParams).status);

  // MVP cap: manual reviews stay small; revisit with pagination if needed.
  const [payments, pendingCount] = await Promise.all([
    db.payment.findMany({
      where: { status },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        agent: { select: { name: true, email: true } },
        subscription: { select: { plan: { select: { name: true } } } },
      },
    }),
    db.payment.count({ where: { status: "UNDER_REVIEW" } }),
  ]);

  return (
    <div className="flex flex-col gap-5">
      {/* Status tabs */}
      <div
        role="tablist"
        className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-card p-1.5 shadow-sm sm:w-fit"
      >
        {TABS.map((tab) => {
          const active = tab.status === status;
          const count = tab.status === "UNDER_REVIEW" ? pendingCount : 0;
          return (
            <Link
              key={tab.status}
              role="tab"
              aria-selected={active}
              href={
                tab.status === "UNDER_REVIEW"
                  ? "/admin/pembayaran"
                  : `/admin/pembayaran?status=${tab.status}`
              }
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors",
                active
                  ? "bg-admin text-white shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {tab.label}
              {count > 0 && (
                <span
                  className={cn(
                    "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums",
                    active ? "bg-white/25 text-white" : "bg-warning-tint text-warning",
                  )}
                >
                  {count}
                </span>
              )}
            </Link>
          );
        })}
      </div>

      {payments.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">
          Tidak ada pembayaran dengan status ini.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/60 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <th className="px-4 py-3 font-semibold">Agen</th>
                <th className="px-4 py-3 font-semibold">Paket</th>
                <th className="px-4 py-3 font-semibold">Jumlah</th>
                <th className="px-4 py-3 font-semibold">Metode</th>
                <th className="px-4 py-3 font-semibold">Bukti</th>
                <th className="px-4 py-3 font-semibold">Dikirim</th>
                {status !== "UNDER_REVIEW" && (
                  <th className="px-4 py-3 font-semibold">Status</th>
                )}
                {status === "UNDER_REVIEW" && (
                  <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody>
              {payments.map((payment) => (
                <tr
                  key={payment.id}
                  className="border-t border-border align-top transition-colors hover:bg-muted/40"
                >
                  <td className="px-4 py-3">
                    <p className="font-semibold text-foreground">
                      {payment.agent.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {payment.agent.email}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {payment.subscription.plan.name}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-bold tabular-nums text-foreground">
                      {formatRupiah(payment.amountIdr)}
                    </p>
                    <span className="mt-1 inline-flex items-center rounded-md bg-admin-tint px-1.5 py-0.5 text-xs font-semibold tabular-nums text-admin">
                      kode {payment.uniqueCode}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {METHOD_LABELS[payment.method]}
                  </td>
                  <td className="px-4 py-3">
                    {payment.proofPublicId ? (
                      // Proofs are `authenticated` Cloudinary assets: only
                      // this server-signed URL can display them.
                      <a
                        href={signedProofUrl(payment.proofPublicId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Lihat bukti pembayaran ${payment.agent.name}`}
                      >
                        <Image
                          src={signedProofUrl(payment.proofPublicId)}
                          alt=""
                          width={80}
                          height={60}
                          unoptimized
                          className="h-12 w-16 rounded-lg border border-border bg-muted object-cover transition-transform hover:scale-105"
                        />
                      </a>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Cocokkan nominal + kode
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {payment.proofUploadedAt
                      ? dateFormatter.format(payment.proofUploadedAt)
                      : "—"}
                    {payment.status === "REJECTED" &&
                      payment.rejectionReason && (
                        <p className="mt-1 max-w-48 text-xs text-muted-foreground">
                          Alasan: {payment.rejectionReason}
                        </p>
                      )}
                  </td>
                  {status !== "UNDER_REVIEW" && (
                    <td className="px-4 py-3">
                      <Badge variant={STATUS_BADGE[payment.status].variant}>
                        {STATUS_BADGE[payment.status].label}
                      </Badge>
                    </td>
                  )}
                  {status === "UNDER_REVIEW" && (
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        <PaymentReviewActions
                          paymentId={payment.id}
                          agentName={payment.agent.name}
                        />
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {status === "UNDER_REVIEW" && (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Verifikasi dengan mencocokkan nominal transfer + kode unik. Menolak
          akan meminta alasan.
        </p>
      )}
    </div>
  );
}
