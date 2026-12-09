import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

/** Shared 404 body — used by the root and (public) not-found pages. */
export function NotFoundContent() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      <p className="text-sm font-semibold text-muted-foreground">404</p>
      <h1 className="text-2xl font-bold tracking-tight">
        Halaman tidak ditemukan
      </h1>
      <p className="max-w-md text-muted-foreground">
        Halaman yang Anda cari tidak ada atau sudah dipindahkan.
      </p>
      <Link href="/" className={buttonVariants()}>
        Kembali ke Beranda
      </Link>
    </div>
  );
}
