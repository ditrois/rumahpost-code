import { CheckCircle2, CreditCard } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { getActiveSubscription } from "@/lib/billing";
import { db } from "@/lib/db";
import { formatRupiah } from "@/lib/format";
import { canUseAgentFeatures } from "@/lib/role-access";

import { PendingPaymentCard } from "./pending-payment-card";
import { PlanCards } from "./plan-cards";

export const metadata: Metadata = {
  title: "Langganan",
};

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeZone: "Asia/Jakarta",
});

const PAYMENT_STATUS_META = {
  AWAITING_PROOF: { label: "Menunggu Bukti", variant: "muted" },
  UNDER_REVIEW: { label: "Menunggu Verifikasi", variant: "warning" },
  APPROVED: { label: "Disetujui", variant: "success" },
  REJECTED: { label: "Ditolak", variant: "destructive" },
} as const;

const METHOD_LABELS = { BANK_TRANSFER: "Transfer Bank", QRIS: "QRIS" } as const;

export default async function LanggananPage() {
  const session = await auth();
  if (!session?.user || !canUseAgentFeatures(session.user.role))
    redirect("/dashboard");
  const agentId = session.user.id;

  const [active, publishedCount, pending, plans, settingRows, payments] =
    await Promise.all([
      getActiveSubscription(agentId),
      db.listing.count({ where: { agentId, status: "PUBLISHED" } }),
      db.subscription.findFirst({
        where: { agentId, status: "PENDING_PAYMENT" },
        include: {
          plan: true,
          payments: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      }),
      db.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
      }),
      db.appSetting.findMany(),
      db.payment.findMany({
        where: { agentId },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          subscription: { select: { plan: { select: { name: true } } } },
        },
      }),
    ]);

  const settings = Object.fromEntries(
    settingRows.map((row) => [row.key, row.value]),
  );
  const pendingPayment = pending?.payments[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-heading text-2xl font-extrabold tracking-tight">
        Langganan
      </h1>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Status Langganan</CardTitle>
        </CardHeader>
        <CardContent>
          {active?.endsAt ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-success-tint text-success">
                <CheckCircle2 className="size-5" />
              </span>
              <div className="flex flex-col gap-1">
                <p className="font-semibold">
                  Paket {active.plan.name} — Aktif sampai{" "}
                  {dateFormatter.format(active.endsAt)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {publishedCount}/{active.plan.maxActiveListings} iklan aktif
                  &middot; {active.plan.maxChannels} channel sosmed
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-warning-tint text-warning">
                <CreditCard className="size-5" />
              </span>
              <p className="text-muted-foreground">Belum ada langganan aktif</p>
            </div>
          )}
        </CardContent>
      </Card>

      {pending && pendingPayment && (
        <PendingPaymentCard
          subscriptionId={pending.id}
          planName={pending.plan.name}
          payment={{
            id: pendingPayment.id,
            amountIdr: pendingPayment.amountIdr,
            status: pendingPayment.status,
            rejectionReason: pendingPayment.rejectionReason,
          }}
          settings={{
            bankName: settings.bank_name ?? "",
            bankAccountNumber: settings.bank_account_number ?? "",
            bankAccountHolder: settings.bank_account_holder ?? "",
            qrisImageUrl: settings.qris_image_url ?? "",
          }}
        />
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-bold tracking-tight">
          Pilihan Paket
        </h2>
        <PlanCards
          plans={plans.map((plan) => ({
            code: plan.code,
            name: plan.name,
            priceIdr: plan.priceIdr,
            maxActiveListings: plan.maxActiveListings,
            maxChannels: plan.maxChannels,
            postsPerDay: plan.postsPerDay,
          }))}
          disabled={pending !== null}
        />
      </section>

      {payments.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-lg font-bold tracking-tight">
            Riwayat Pembayaran
          </h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Tanggal</th>
                  <th className="px-4 py-2.5 font-medium">Paket</th>
                  <th className="px-4 py-2.5 font-medium">Jumlah</th>
                  <th className="px-4 py-2.5 font-medium">Metode</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => {
                  const status = PAYMENT_STATUS_META[payment.status];
                  return (
                    <tr
                      key={payment.id}
                      className="border-t border-border first:border-t-0"
                    >
                      <td className="px-4 py-3 text-muted-foreground">
                        {dateFormatter.format(payment.createdAt)}
                      </td>
                      <td className="px-4 py-3 font-medium">
                        {payment.subscription.plan.name}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatRupiah(payment.amountIdr)}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {METHOD_LABELS[payment.method]}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={status.variant}>{status.label}</Badge>
                        {payment.status === "REJECTED" &&
                          payment.rejectionReason && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {payment.rejectionReason}
                            </p>
                          )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
