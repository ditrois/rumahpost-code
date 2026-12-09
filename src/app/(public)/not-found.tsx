import type { Metadata } from "next";

import { NotFoundContent } from "@/components/not-found-content";

export const metadata: Metadata = {
  title: "Halaman tidak ditemukan",
};

// Renders inside the public layout (header/footer) for notFound() thrown by
// public pages — unknown listing slug, agent slug, tipe/kota, etc.
export default function NotFound() {
  return <NotFoundContent />;
}
