"use client";

import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";

import { approvePayment, rejectPayment } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function PaymentReviewActions({
  paymentId,
  agentName,
}: {
  paymentId: string;
  agentName: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();

  function approve() {
    setError(null);
    startTransition(async () => {
      const result = await approvePayment(paymentId);
      if (!result.ok) setError(result.error);
    });
  }

  function reject() {
    setError(null);
    startTransition(async () => {
      const result = await rejectPayment(paymentId, reason);
      if (!result.ok) {
        setError(result.error);
      } else {
        setRejectOpen(false);
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={isPending}
          onClick={approve}
          className="bg-success text-white hover:bg-success/90"
        >
          <Check className="size-3.5" aria-hidden />
          Setujui
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={isPending}
          onClick={() => {
            setError(null);
            setReason("");
            setRejectOpen(true);
          }}
        >
          <X className="size-3.5" aria-hidden />
          Tolak
        </Button>
      </div>
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tolak pembayaran?</DialogTitle>
            <DialogDescription>
              Pembayaran dari {agentName} akan ditolak. Agen dapat mengunggah
              ulang bukti setelahnya.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`reject-reason-${paymentId}`}>
              Alasan penolakan
            </Label>
            <Textarea
              id={`reject-reason-${paymentId}`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="mis. Nominal transfer tidak sesuai"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Batal
            </DialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={isPending}
              onClick={reject}
            >
              Tolak Pembayaran
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {error && !rejectOpen && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
