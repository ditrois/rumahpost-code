"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * GET filter form that drops empty fields on submit, so applying filters
 * yields `?harga-min=500000000` instead of `?kecamatan=&harga-min=500000000&…`.
 * Progressive enhancement: method/action stay on the <form>, so without JS
 * the browser still performs a plain (if noisier) GET navigation.
 *
 * On mobile the form collapses behind a "Filter" trigger (with an active-count
 * badge); on md+ it is always visible (styled as a sidebar/bar by the caller).
 */
export function FilterForm({
  action,
  className,
  children,
  activeCount = 0,
}: {
  action: string;
  className?: string;
  children: ReactNode;
  activeCount?: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value.trim() !== "") {
        query.append(key, value);
      }
    }
    const queryString = query.toString();
    router.push(queryString ? `${action}?${queryString}` : action);
    setOpen(false);
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="mb-3 inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors hover:bg-muted md:hidden"
      >
        <SlidersHorizontal className="size-4" />
        Filter
        {activeCount > 0 && (
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">
            {activeCount}
          </span>
        )}
      </button>

      <div className={cn(open ? "block" : "hidden", "md:block")}>
        <form
          method="get"
          action={action}
          onSubmit={handleSubmit}
          className={className}
        >
          {children}
        </form>
      </div>
    </div>
  );
}
