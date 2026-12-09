"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardCheck,
  CreditCard,
  LayoutGrid,
  Music,
  Settings,
  Users,
  type LucideIcon,
  TicketPercent,
} from "lucide-react";

import { cn } from "@/lib/utils";

const NAV_ITEMS: {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  showBadge?: boolean;
}[] = [
  { href: "/admin", label: "Ringkasan", icon: LayoutGrid, exact: true },
  { href: "/admin/agen", label: "Agen", icon: Users },
  { href: "/admin/iklan", label: "Iklan", icon: ClipboardCheck },
  {
    href: "/admin/pembayaran",
    label: "Pembayaran",
    icon: CreditCard,
    showBadge: true,
  },
  { href: "/admin/audio", label: "Audio", icon: Music },
  { href: "/admin/diskon", label: "Kode Diskon", icon: TicketPercent },
  { href: "/admin/pengaturan", label: "Pengaturan", icon: Settings },
];

export function AdminNav({
  pendingCount = 0,
  collapsed = false,
  onNavigate,
}: {
  pendingCount?: number;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav aria-label="Menu admin" className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        const badge = item.showBadge && pendingCount > 0 ? pendingCount : null;

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            title={collapsed ? item.label : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
              collapsed && "justify-center px-2",
              active
                ? "bg-admin-tint font-bold text-admin"
                : "font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            <Icon className="size-[18px] shrink-0" aria-hidden />
            {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
            {badge !== null && (
              <span
                aria-label={`${badge} menunggu`}
                className={cn(
                  "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-admin px-1.5 text-[11px] font-bold tabular-nums text-white",
                  collapsed &&
                    "absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 text-[10px]",
                )}
              >
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
