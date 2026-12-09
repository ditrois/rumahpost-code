"use client";

import { Download, QrCode } from "lucide-react";
import Image from "next/image";
import { useState, useTransition } from "react";

import { cancelPending, confirmPaid } from "@/actions/billing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatRupiah } from "@/lib/format";

interface PendingPayment {
  id: string;
  amountIdr: number;
  status: "AWAITING_PROOF" | "UNDER_REVIEW" | "APPROVED" | "REJECTED";
  rejectionReason: string | null;
}

interface PaymentSettings {
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  qrisImageUrl: string;
}

export function PendingPaymentCard({
  subscriptionId,
  planName,
  payment,
  settings,
}: {
  subscriptionId: string;
  planName: string;
  payment: PendingPayment;
  settings: PaymentSettings;
}) {
  const canConfirm =
    payment.status === "AWAITING_PROOF" || payment.status === "REJECTED";
  const uniqueCode = String(payment.amountIdr % 1000).padStart(3, "0");

  return (
    <Card className="border-brand/30 ring-1 ring-brand/10">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            Pembayaran Paket {planName}
          </CardTitle>
          {payment.status === "UNDER_REVIEW" && (
            <Badge variant="warning" data-testid="pending-payment-status">
              Menunggu Verifikasi
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="rounded-xl bg-brand-tint/60 p-4">
          <p className="text-sm text-muted-foreground">
            Transfer tepat sejumlah (3 digit terakhir adalah kode unik Anda):
          </p>
          <p
            className="mt-1 font-heading text-3xl font-extrabold tracking-tight text-brand tabular-nums"
            data-testid="payment-amount"
          >
            {formatRupiah(payment.amountIdr)}
          </p>
          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            Kode unik
            <span className="rounded-md bg-brand px-1.5 py-0.5 font-mono text-xs font-bold text-primary-foreground tabular-nums">
              {uniqueCode}
            </span>
          </p>
        </div>

        {settings.qrisImageUrl && (
          <div className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-[auto_1fr] sm:items-center">
            <div className="flex flex-col items-center gap-2">
              <Image
                src={settings.qrisImageUrl}
                alt="Kode QRIS pembayaran"
                width={360}
                height={360}
                unoptimized
                priority
                className="w-full max-w-[200px] rounded-lg bg-white object-contain"
              />
              <a
                href={settings.qrisImageUrl}
                download="QRIS-Rumahpost.jpg"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
              >
                <Download className="size-4" />
                Unduh gambar QRIS
              </a>
            </div>
            <div>
              <p className="flex items-center gap-2 font-semibold">
                <QrCode className="size-4 text-brand" />
                Scan QRIS untuk membayar
              </p>
              <ol className="mt-3 flex flex-col gap-2 text-sm text-muted-foreground">
                {[
                  "Buka aplikasi bank / e-wallet (GoPay, OVO, DANA, dll.)",
                  "Pindai kode QRIS di samping",
                  null,
                  "Tekan tombol di bawah setelah pembayaran berhasil",
                ].map((step, index) => (
                  <li key={index} className="flex gap-2.5">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-tint text-xs font-bold text-brand">
                      {index + 1}
                    </span>
                    {step ?? (
                      <span>
                        Masukkan nominal{" "}
                        <strong className="text-foreground tabular-nums">
                          {formatRupiah(payment.amountIdr)}
                        </strong>{" "}
                        persis
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}

        {payment.status === "REJECTED" && payment.rejectionReason && (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
          >
            Konfirmasi pembayaran ditolak: {payment.rejectionReason}. Silakan
            konfirmasi ulang setelah melakukan pembayaran yang sesuai.
          </p>
        )}

        {payment.status === "UNDER_REVIEW" && (
          <p className="rounded-lg bg-warning-tint/60 p-3 text-sm text-warning">
            Pembayaran Anda sedang diverifikasi admin (maks. 1×24 jam kerja).
          </p>
        )}

        {canConfirm && (
          <ConfirmPaidBar
            paymentId={payment.id}
            subscriptionId={subscriptionId}
          />
        )}
      </CardContent>
    </Card>
  );
}

function ConfirmPaidBar({
  paymentId,
  subscriptionId,
}: {
  paymentId: string;
  subscriptionId: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleConfirm() {
    setError(null);
    startTransition(async () => {
      const result = await confirmPaid(paymentId);
      if (!result.ok) setError(result.error);
    });
  }

  function handleCancel() {
    setError(null);
    startTransition(async () => {
      const result = await cancelPending(subscriptionId);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-4">
      <p className="text-sm text-muted-foreground">
        Sudah melakukan pembayaran? Tekan tombol di bawah — admin akan
        memverifikasi sesuai nominal unik Anda (maks. 1×24 jam kerja).
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={isPending}
          onClick={handleConfirm}
          data-testid="saya-sudah-bayar"
        >
          {isPending ? "Memproses..." : "Saya sudah bayar"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={handleCancel}
        >
          Batalkan
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
