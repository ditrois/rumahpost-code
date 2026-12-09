"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, Plus, X } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface NavLink {
  href: string;
  label: string;
}

/**
 * Mobile-only hamburger + slide-in drawer for the public header. Presentational
 * client bit: holds only the open/closed state. The session-aware auth links are
 * passed in as `authSlot` so this component stays free of session logic.
 */
export function PublicMobileNav({
  links,
  authSlot,
}: {
  links: NavLink[];
  authSlot: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Buka menu"
        aria-expanded={open}
        className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Menu className="size-5" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-black/45 backdrop-blur-sm"
          />
          <div className="absolute inset-y-0 right-0 flex w-[82%] max-w-xs flex-col gap-1 bg-card p-4 shadow-lg">
            <div className="flex items-center justify-between pb-2">
              <span className="text-sm font-bold tracking-tight">Menu</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup menu"
                className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <X className="size-5" />
              </button>
            </div>

            <nav className="flex flex-col gap-1" aria-label="Navigasi utama">
              {links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-3 text-[15px] font-semibold text-foreground transition-colors hover:bg-muted"
                >
                  {link.label}
                </Link>
              ))}
            </nav>

            <Link
              href="/dashboard/iklan/baru"
              onClick={() => setOpen(false)}
              className={cn(buttonVariants({ size: "lg" }), "mt-3 w-full")}
            >
              <Plus className="size-4" />
              Pasang Iklan
            </Link>

            <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
              {authSlot}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
