import Link from "next/link";
import { Globe2, House, MapPin, Plus } from "lucide-react";

import { HeaderAuth } from "@/app/(public)/header-auth";
import { PublicMobileNav, type NavLink } from "@/app/(public)/public-mobile-nav";
import { PlatformIcon } from "@/components/social/platform-icon";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { SocialPlatform } from "@prisma/client";

const NAV_LINKS: NavLink[] = [
  { href: "/jual/rumah", label: "Dijual" },
  { href: "/sewa/rumah", label: "Disewa" },
  { href: "/cari", label: "Cari" },
  { href: "/harga", label: "Harga" },
];

const FOOTER_BROWSE = [
  { href: "/jual/rumah", label: "Rumah dijual" },
  { href: "/sewa/rumah", label: "Rumah disewa" },
  { href: "/jual/apartemen", label: "Apartemen" },
  { href: "/jual/tanah", label: "Tanah & Ruko" },
];

const FOOTER_AGENT = [
  { href: "/dashboard/iklan/baru", label: "Pasang iklan" },
  { href: "/daftar", label: "Daftar sebagai agen" },
  // Public page, unlike the neighbours: an anonymous visitor reading the
  // footer wants the prices, not a dashboard route that bounces them to
  // sign-in. Signed-in agents still reach billing from the dashboard nav.
  { href: "/harga", label: "Harga & paket" },
  { href: "/dashboard/sosial", label: "Auto-posting sosmed" },
];

const FOOTER_SOCIALS: SocialPlatform[] = [
  "INSTAGRAM",
  "FACEBOOK",
  "TIKTOK",
  "TWITTER",
  "THREADS",
  "YOUTUBE",
];

function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-lg bg-gradient-to-br from-brand-strong to-brand text-white shadow-sm",
        className,
      )}
    >
      <House className="size-[55%]" strokeWidth={2.2} />
    </span>
  );
}

export default function PublicLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-6 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <LogoMark className="size-8" />
            <span className="text-lg font-extrabold tracking-tight">
              RumahPost
            </span>
          </Link>

          <nav
            aria-label="Navigasi utama"
            className="hidden items-center gap-1 md:flex"
          >
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-lg px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/dashboard/iklan/baru"
              className={cn(buttonVariants(), "hidden md:inline-flex")}
            >
              <Plus className="size-4" />
              Pasang Iklan
            </Link>
            <div className="hidden md:block">
              <HeaderAuth />
            </div>
            <PublicMobileNav
              links={NAV_LINKS}
              authSlot={<HeaderAuth layout="stacked" />}
            />
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col">{children}</main>

      <footer className="mt-16 border-t border-border bg-secondary">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
            <div className="col-span-2 flex flex-col gap-4 md:col-span-1">
              <div className="flex items-center gap-2.5">
                <LogoMark className="size-8" />
                <span className="text-base font-extrabold tracking-tight">
                  RumahPost
                </span>
              </div>
              <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                Marketplace properti Indonesia yang menghubungkan pencari rumah
                dengan agen properti yang terdaftar.
              </p>
              <div className="flex flex-wrap gap-2">
                {FOOTER_SOCIALS.map((platform) => (
                  <PlatformIcon
                    key={platform}
                    platform={platform}
                    className="size-9"
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-bold tracking-tight">Jelajahi</h2>
              <ul className="flex flex-col gap-2.5 text-sm text-muted-foreground">
                {FOOTER_BROWSE.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="transition-colors hover:text-brand"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-bold tracking-tight">Untuk Agen</h2>
              <ul className="flex flex-col gap-2.5 text-sm text-muted-foreground">
                {FOOTER_AGENT.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="transition-colors hover:text-brand"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-bold tracking-tight">Kontak</h2>
              <ul className="flex flex-col gap-2.5 text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Globe2 className="size-4 shrink-0 text-brand" />
                  <a
                    href="https://rumahpost.com"
                    className="transition-colors hover:text-brand"
                  >
                    rumahpost.com
                  </a>
                </li>
                <li className="flex items-center gap-2">
                  <MapPin className="size-4 shrink-0 text-brand" />
                  Indonesia
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-border pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center">
            <span>
              © {new Date().getFullYear()} RumahPost. Seluruh hak
              cipta dilindungi.
            </span>
            <div className="flex gap-5">
              <Link
                href="/kebijakan-privasi"
                className="transition-colors hover:text-brand"
              >
                Kebijakan Privasi
              </Link>
              <Link
                href="/syarat-ketentuan"
                className="transition-colors hover:text-brand"
              >
                Syarat &amp; Ketentuan
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
