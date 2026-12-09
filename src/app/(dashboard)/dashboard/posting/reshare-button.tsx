"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { reshareListing } from "@/actions/autopost";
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

/**
 * "Posting Ulang" with a confirm dialog. The server re-validates everything
 * (ownership, PUBLISHED, cooldown); `disabledReason` only mirrors the state
 * known at render time for a friendlier UI.
 */
export function ReshareButton({
  listingId,
  disabledReason,
}: {
  listingId: string;
  disabledReason: string | null;
}) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  function reshare() {
    setError(null);
    startTransition(async () => {
      const result = await reshareListing(listingId);
      if (result.ok) {
        setDone(true);
        router.refresh();
      } else {
        setError(result.error);
      }
      setConfirmOpen(false);
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabledReason !== null || isPending || done}
        onClick={() => setConfirmOpen(true)}
      >
        {done ? "Posting ulang dijadwalkan" : "Posting Ulang"}
      </Button>
      {disabledReason && (
        <p className="text-xs text-muted-foreground">{disabledReason}</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Posting ulang iklan ini?</DialogTitle>
            <DialogDescription>
              Iklan akan diposting kembali ke semua channel sosial media yang
              terhubung. Posting ulang dibatasi sekali per 24 jam.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Batal
            </DialogClose>
            <Button size="sm" disabled={isPending} onClick={reshare}>
              Posting Ulang
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
