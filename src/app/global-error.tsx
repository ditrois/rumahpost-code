"use client"; // Error boundaries must be Client Components.

// Last-resort boundary: replaces the root layout when IT fails, so it must
// render its own <html>/<body> and bring its own styles.
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="id">
      <body className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center antialiased">
        <title>Terjadi kesalahan | RumahPost</title>
        <h1 className="text-2xl font-bold tracking-tight">
          Terjadi kesalahan
        </h1>
        <p className="max-w-md text-muted-foreground">
          Maaf, terjadi kesalahan yang tidak terduga. Silakan coba lagi.
        </p>
        {error.digest && (
          <p className="text-xs text-muted-foreground">Kode: {error.digest}</p>
        )}
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Coba Lagi
        </button>
      </body>
    </html>
  );
}
