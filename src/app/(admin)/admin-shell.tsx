"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
} from "lucide-react";

import { logout } from "@/actions/auth";
import { AdminNav } from "@/app/(admin)/admin-nav";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const PAGE_TITLES: { match: string; title: string; exact?: boolean }[] = [
  { match: "/admin", title: "Ringkasan", exact: true },
  { match: "/admin/agen", title: "Agen" },
  { match: "/admin/iklan", title: "Moderasi Iklan" },
  { match: "/admin/pembayaran", title: "Pembayaran" },
  { match: "/admin/pengaturan", title: "Pengaturan" },
];

function usePageTitle() {
  const pathname = usePathname();
  const found = PAGE_TITLES.find((entry) =>
    entry.exact
      ? pathname === entry.match
      : pathname === entry.match || pathname.startsWith(`${entry.match}/`),
  );
  return found?.title ?? "Admin";
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AD";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase() || "AD";
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link
      href="/admin"
      className={cn(
        "flex items-center gap-2.5 px-2 py-1",
        collapsed && "justify-center px-0",
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-admin text-white shadow-sm">
        <ShieldCheck className="size-5" aria-hidden />
      </span>
      {!collapsed && (
        <span className="min-w-0">
          <span className="block text-[15px] font-extrabold tracking-tight text-foreground">
            RumahPost
          </span>
          <span className="block text-[10px] font-bold tracking-[0.12em] text-admin">
            ADMIN
          </span>
        </span>
      )}
    </Link>
  );
}

function LogoutButton({ collapsed }: { collapsed?: boolean }) {
  return (
    <form action={logout}>
      <Button
        type="submit"
        variant="ghost"
        size={collapsed ? "icon" : "default"}
        className={cn(
          "text-muted-foreground hover:text-foreground",
          !collapsed && "w-full justify-start",
        )}
        aria-label="Keluar"
        title={collapsed ? "Keluar" : undefined}
      >
        <LogOut className="size-[18px]" aria-hidden />
        {!collapsed && <span>Keluar</span>}
      </Button>
    </form>
  );
}

export function AdminShell({
  children,
  adminName,
  pendingCount,
}: {
  children: React.ReactNode;
  adminName: string;
  pendingCount: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const title = usePageTitle();
  const initials = initialsOf(adminName);

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card transition-[width] lg:flex",
          collapsed ? "w-[76px]" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-2 border-b border-border px-4 py-4",
            collapsed && "flex-col",
          )}
        >
          <Brand collapsed={collapsed} />
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Perluas menu" : "Ciutkan menu"}
            className={cn(
              "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              !collapsed && "ml-auto",
            )}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-[18px]" aria-hidden />
            ) : (
              <PanelLeftClose className="size-[18px]" aria-hidden />
            )}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <AdminNav pendingCount={pendingCount} collapsed={collapsed} />
        </div>
        <div className="border-t border-border p-3">
          <LogoutButton collapsed={collapsed} />
        </div>
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
          />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col border-r border-border bg-card shadow-lg">
            <div className="flex items-center justify-between border-b border-border px-4 py-4">
              <Brand />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu"
                className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-[18px]" aria-hidden />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">
              <AdminNav
                pendingCount={pendingCount}
                onNavigate={() => setDrawerOpen(false)}
              />
            </div>
            <div className="border-t border-border p-3">
              <LogoutButton />
            </div>
          </div>
        </div>
      )}

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-border bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-6">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Buka menu"
            className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-muted lg:hidden"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <h1 className="text-lg font-extrabold tracking-tight text-foreground">
            {title}
          </h1>
          <div className="ml-auto flex items-center gap-3">
            {pendingCount > 0 && (
              <Link
                href="/admin/pembayaran"
                className="hidden items-center gap-2 rounded-full bg-admin-tint px-3 py-1.5 text-[12.5px] font-bold text-admin transition-colors hover:bg-admin/15 sm:inline-flex"
              >
                <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                {pendingCount} pembayaran menunggu
              </Link>
            )}
            <span
              className="flex size-9 items-center justify-center rounded-full bg-admin text-[13px] font-bold text-white"
              title={adminName}
              aria-label={adminName}
            >
              {initials}
            </span>
          </div>
        </header>
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
