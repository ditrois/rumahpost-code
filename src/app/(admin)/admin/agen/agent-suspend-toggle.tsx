"use client";

import { useState, useTransition } from "react";
import { Ban, RotateCcw } from "lucide-react";

import { setAgentSuspended } from "@/actions/admin";
import { Button } from "@/components/ui/button";

export function AgentSuspendToggle({
  userId,
  agentName,
  suspended,
}: {
  userId: string;
  agentName: string;
  suspended: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggle() {
    setError(null);
    startTransition(async () => {
      const result = await setAgentSuspended(userId, !suspended);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        size="sm"
        variant={suspended ? "outline" : "destructive"}
        disabled={isPending}
        onClick={toggle}
        aria-label={
          suspended
            ? `Aktifkan kembali ${agentName}`
            : `Tangguhkan ${agentName}`
        }
      >
        {suspended ? (
          <RotateCcw className="size-3.5" aria-hidden />
        ) : (
          <Ban className="size-3.5" aria-hidden />
        )}
        {suspended ? "Aktifkan Kembali" : "Tangguhkan"}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
