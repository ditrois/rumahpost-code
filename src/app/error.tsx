"use client"; // Error boundaries must be Client Components.

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surface the digest in the browser console; the matching server-side
    // log line carries the real message and stack.
    console.error(error);
  }, [error]);

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Terjadi kesalahan</h1>
      <p className="max-w-md text-muted-foreground">
        Maaf, terjadi kesalahan yang tidak terduga. Silakan coba lagi.
      </p>
      {error.digest && (
        <p className="text-xs text-muted-foreground">Kode: {error.digest}</p>
      )}
      <Button onClick={() => reset()}>Coba Lagi</Button>
    </main>
  );
}
