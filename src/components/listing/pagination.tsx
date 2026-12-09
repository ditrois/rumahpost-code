import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Numbered pages around the current one plus first/last, with "…" for gaps,
 * e.g. (7 of 20) → [1, "…", 6, 7, 8, "…", 20].
 */
function pageItems(current: number, total: number): (number | "…")[] {
  const wanted = new Set([1, current - 1, current, current + 1, total]);
  const pages = Array.from(wanted)
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b);
  const items: (number | "…")[] = [];
  let previous = 0;
  for (const page of pages) {
    if (page - previous > 1) items.push("…");
    items.push(page);
    previous = page;
  }
  return items;
}

/** Href for a page, preserving all current query params except `halaman`. */
function pageHref(basePath: string, params: SearchParams, page: number): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "halaman" || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      query.append(key, item);
    }
  }
  if (page > 1) query.set("halaman", String(page));
  const qs = query.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function Pagination({
  basePath,
  searchParams,
  page,
  totalPages,
}: {
  basePath: string;
  searchParams: SearchParams;
  page: number;
  totalPages: number;
}) {
  if (totalPages <= 1) return null;

  return (
    <nav
      aria-label="Navigasi halaman"
      className="mt-8 flex flex-wrap items-center justify-center gap-2 text-sm"
    >
      {page > 1 && (
        <Link
          href={pageHref(basePath, searchParams, page - 1)}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Sebelumnya
        </Link>
      )}
      {pageItems(page, totalPages).map((item, index) =>
        item === "…" ? (
          <span key={`gap-${index}`} className="px-1 text-muted-foreground">
            …
          </span>
        ) : (
          <Link
            key={item}
            href={pageHref(basePath, searchParams, item)}
            aria-current={item === page ? "page" : undefined}
            className={cn(
              buttonVariants({
                variant: item === page ? "default" : "ghost",
                size: "sm",
              }),
            )}
          >
            {item}
          </Link>
        ),
      )}
      {page < totalPages && (
        <Link
          href={pageHref(basePath, searchParams, page + 1)}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Berikutnya
        </Link>
      )}
    </nav>
  );
}
