"use client";

import { LogOut, Menu, PanelLeft, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { logout } from "@/actions/auth";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { DashboardNav, NAV_ITEMS } from "./dashboard-nav";

export interface FrameSubscription {
  active: boolean;
  planName: string | null;
  daysLeft: number | null;
}

function pageTitle(pathname: string): string {
  if (pathname === "/dashboard") return "Dashboard";
  if (pathname.startsWith("/dashboard/iklan/baru")) return "Pasang Iklan";
  if (pathname.endsWith("/edit")) return "Edit Iklan";
  if (pathname.startsWith("/dashboard/iklan")) return "Iklan Saya";
  const item = NAV_ITEMS.find(
    (nav) => !nav.exact && pathname.startsWith(nav.href),
  );
  return item?.label ?? "Dashboard";
}

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className="flex items-center gap-2.5 font-heading font-extrabold tracking-tight text-foreground"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-black text-primary-foreground">
        R
      </span>
      {!compact && <span className="truncate text-[15px]">RumahPost</span>}
    </Link>
  );
}

function SubscriptionPill({ subscription }: { subscription: FrameSubscription }) {
  const label = subscription.active
    ? subscription.daysLeft != null && subscription.daysLeft >= 0
      ? `${subscription.planName} · ${subscription.daysLeft} hari`
      : (subscription.planName ?? "Aktif")
    : "Belum aktif";
  return (
    <Link href="/dashboard/langganan" className="hidden sm:inline-flex">
      <Badge
        variant={subscription.active ? "success" : "warning"}
        className="h-7 gap-1.5 px-3 text-xs"
      >
        <span
          className={cn(
            "size-1.5 rounded-full",
            subscription.active ? "bg-success" : "bg-warning",
          )}
        />
        {label}
      </Badge>
    </Link>
  );
}

function AccountMenu({
  userName,
  userEmail,
  photoUrl,
}: {
  userName: string;
  userEmail: string | null;
  photoUrl: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Menu akun"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full py-0.5 pr-2 pl-0.5 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <AgentAvatar name={userName} photoUrl={photoUrl} className="size-9" />
        <span className="hidden max-w-32 truncate text-sm font-semibold sm:inline">
          {userName}
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg">
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <AgentAvatar
                name={userName}
                photoUrl={photoUrl}
                className="size-9"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{userName}</p>
                {userEmail && (
                  <p className="truncate text-xs text-muted-foreground">
                    {userEmail}
                  </p>
                )}
              </div>
            </div>
            <form action={logout} className="p-1.5">
              <Button
                type="submit"
                variant="ghost"
                size="sm"
                className="w-full justify-start text-muted-foreground hover:text-foreground"
              >
                <LogOut className="size-4" />
                Keluar
              </Button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}

export function DashboardFrame({
  userName,
  userEmail,
  photoUrl,
  subscription,
  children,
}: {
  userName: string;
  userEmail: string | null;
  photoUrl: string | null;
  subscription: FrameSubscription | null;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const title = pageTitle(pathname);

  const logoutBar = (
    <form action={logout} className="mt-auto">
      <Button
        type="submit"
        variant="ghost"
        size="sm"
        className={cn(
          "w-full text-muted-foreground hover:text-foreground",
          collapsed ? "justify-center px-0" : "justify-start",
        )}
        title={collapsed ? "Keluar" : undefined}
      >
        <LogOut className="size-4" />
        {!collapsed && "Keluar"}
      </Button>
    </form>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex",
          collapsed ? "w-[72px]" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex h-16 items-center border-b border-sidebar-border px-4",
            collapsed && "justify-center px-0",
          )}
        >
          <BrandMark compact={collapsed} />
        </div>
        <div className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          <DashboardNav collapsed={collapsed} />
        </div>
        <div className="flex flex-col gap-1 border-t border-sidebar-border p-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Lebarkan menu" : "Perkecil menu"}
            className={cn(
              "text-muted-foreground hover:text-foreground",
              collapsed ? "justify-center px-0" : "justify-start",
            )}
          >
            <PanelLeft
              className={cn("size-4 transition-transform", collapsed && "rotate-180")}
            />
            {!collapsed && "Perkecil"}
          </Button>
          {logoutBar}
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute top-0 left-0 flex h-full w-72 flex-col border-r border-sidebar-border bg-sidebar shadow-lg">
            <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4">
              <BrandMark />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Tutup menu"
                onClick={() => setMobileOpen(false)}
              >
                <X className="size-4" />
              </Button>
            </div>
            <div className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
              <DashboardNav onNavigate={() => setMobileOpen(false)} />
            </div>
            <div className="border-t border-sidebar-border p-3">
              <form action={logout}>
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-muted-foreground hover:text-foreground"
                >
                  <LogOut className="size-4" />
                  Keluar
                </Button>
              </form>
            </div>
          </aside>
        </div>
      )}

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-6">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            aria-label="Buka menu"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
          <p className="font-heading text-base font-bold tracking-tight">
            {title}
          </p>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {subscription && <SubscriptionPill subscription={subscription} />}
            <AccountMenu
              userName={userName}
              userEmail={userEmail}
              photoUrl={photoUrl}
            />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
