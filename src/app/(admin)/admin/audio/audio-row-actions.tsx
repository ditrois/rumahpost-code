"use client";

import { useState, useTransition } from "react";

import { deleteAudio, toggleAudio } from "@/actions/audio";
import { Button } from "@/components/ui/button";

export function AudioRowActions({
  audioId,
  name,
  isActive,
}: {
  audioId: string;
  name: string;
  isActive: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggle() {
    setError(null);
    startTransition(async () => {
      const result = await toggleAudio(audioId, !isActive);
      if (!result.ok) setError(result.error);
    });
  }

  function remove() {
    if (!window.confirm(`Hapus trek "${name}" dari perpustakaan?`)) return;
    setError(null);
    startTransition(async () => {
      const result = await deleteAudio(audioId);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={isPending}
          onClick={toggle}
          aria-label={
            isActive ? `Nonaktifkan ${name}` : `Aktifkan ${name}`
          }
        >
          {isActive ? "Nonaktifkan" : "Aktifkan"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive"
          disabled={isPending}
          onClick={remove}
          aria-label={`Hapus ${name}`}
        >
          Hapus
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
