"use client";

import type { SocialPlatform } from "@prisma/client";
import { useState, useTransition } from "react";

import { disconnectChannel, startConnect } from "@/actions/social";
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

export function ConnectButton({
  platform,
  disabled,
  disabledReason,
}: {
  platform: SocialPlatform;
  disabled: boolean;
  disabledReason: string | null;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function connect() {
    setError(null);
    startTransition(async () => {
      const result = await startConnect(platform);
      if (result.ok) {
        // Hand the browser to the platform's OAuth screen (via Zernio).
        window.location.assign(result.authUrl);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <Button
        size="sm"
        disabled={disabled || isPending}
        onClick={connect}
        className="w-full"
      >
        {isPending ? "Menghubungkan…" : "Hubungkan"}
      </Button>
      {disabled && disabledReason && (
        <p className="text-xs text-muted-foreground">{disabledReason}</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function DisconnectButton({
  socialAccountId,
  platformLabel,
}: {
  socialAccountId: string;
  platformLabel: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function disconnect() {
    setError(null);
    startTransition(async () => {
      const result = await disconnectChannel(socialAccountId);
      if (!result.ok) {
        setError(result.error);
      }
      // On success the action revalidates /dashboard/sosial and this card
      // re-renders in its disconnected state.
      setConfirmOpen(false);
    });
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={() => setConfirmOpen(true)}
        className="w-full"
      >
        Putuskan
      </Button>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Putuskan channel {platformLabel}?</DialogTitle>
            <DialogDescription>
              Iklan yang diterbitkan tidak akan diposting lagi ke channel ini.
              Anda dapat menghubungkannya kembali kapan saja.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Batal
            </DialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={isPending}
              onClick={disconnect}
            >
              Putuskan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
