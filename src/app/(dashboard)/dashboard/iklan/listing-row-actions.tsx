"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import {
  archiveListing,
  deleteListing,
  markSold,
  publishListing,
  unpublishListing,
  type ListingActionResult,
} from "@/actions/listings";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type ListingStatus = "DRAFT" | "PUBLISHED" | "SOLD" | "ARCHIVED";

export function ListingRowActions({
  id,
  title,
  status,
}: {
  id: string;
  title: string;
  status: ListingStatus;
}) {
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function run(action: (id: string) => Promise<ListingActionResult>) {
    setError(null);
    startTransition(async () => {
      const result = await action(id);
      if (!result.ok) {
        setError(result.error);
        setConfirmOpen(false);
      }
      // On success the action revalidates /dashboard/iklan and the row
      // re-renders (or disappears) in the same roundtrip.
    });
  }

  const editLink = (
    <Link
      href={`/dashboard/iklan/${id}/edit`}
      className={buttonVariants({ variant: "outline", size: "sm" })}
    >
      Edit
    </Link>
  );

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        {(status === "DRAFT" || status === "ARCHIVED") && (
          <Button
            size="sm"
            disabled={isPending}
            onClick={() => run(publishListing)}
          >
            Terbitkan
          </Button>
        )}
        {status !== "ARCHIVED" && editLink}
        {status === "PUBLISHED" && (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => run(markSold)}
            >
              Tandai Terjual
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => run(unpublishListing)}
            >
              Jadikan Draf
            </Button>
          </>
        )}
        {(status === "PUBLISHED" || status === "SOLD") && (
          <Button
            size="sm"
            variant="outline"
            disabled={isPending}
            onClick={() => run(archiveListing)}
          >
            Arsipkan
          </Button>
        )}
        {(status === "DRAFT" || status === "ARCHIVED") && (
          <>
            <Button
              size="sm"
              variant="destructive"
              disabled={isPending}
              onClick={() => setConfirmOpen(true)}
            >
              Hapus
            </Button>
            <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Hapus iklan?</DialogTitle>
                  <DialogDescription>
                    Iklan &ldquo;{title}&rdquo; akan dihapus permanen. Tindakan
                    ini tidak dapat dibatalkan.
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
                    onClick={() => run(deleteListing)}
                  >
                    Hapus
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
