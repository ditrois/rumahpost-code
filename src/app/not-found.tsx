import type { Metadata } from "next";

import { NotFoundContent } from "@/components/not-found-content";

export const metadata: Metadata = {
  title: "Halaman tidak ditemukan",
};

// Root 404: any URL that matches no route (the (public) group has its own
// not-found for notFound() thrown inside it, e.g. unknown listing slugs).
export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col">
      <NotFoundContent />
    </main>
  );
}
