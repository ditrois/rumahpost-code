"use client";

import {
  Building2,
  CreditCard,
  House,
  Send,
  Share2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

export const NAV_ITEMS: {
  href: string;
  label: string;
  icon: LucideIcon;
  exact: boolean;
}[] = [
  { href: "/dashboard", label: "Dashboard", icon: House, exact: true },
  { href: "/dashboard/iklan", label: "Iklan Saya", icon: Building2, exact: false },
  { href: "/dashboard/sosial", label: "Sosial Media", icon: Share2, exact: false },
  { href: "/dashboard/posting", label: "Posting", icon: Send, exact: false },
  { href: "/dashboard/langganan", label: "Langganan", icon: CreditCard, exact: false },
];

export function DashboardNav({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav aria-label="Menu dashboard" className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            title={collapsed ? item.label : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
              collapsed && "justify-center px-0",
              active
                ? "bg-sidebar-accent font-bold text-sidebar-accent-foreground"
                : "font-medium text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
            )}
          >
            <Icon className="size-[18px] shrink-0" />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
