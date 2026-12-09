"use client";

import { useState, useTransition } from "react";
import { ArrowDownToLine } from "lucide-react";

import { adminUnpublishListing } from "@/actions/admin";
import { Button } from "@/components/ui/button";

export function AdminUnpublishButton({
  listingId,
  title,
}: {
  listingId: string;
  title: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function unpublish() {
    setError(null);
    startTransition(async () => {
      const result = await adminUnpublishListing(listingId);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={unpublish}
        aria-label={`Turunkan iklan ${title}`}
      >
        <ArrowDownToLine className="size-3.5" aria-hidden />
        Turunkan
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
