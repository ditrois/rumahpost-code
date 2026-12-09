"use client";

import Link from "next/link";
import { SessionProvider, useSession } from "next-auth/react";
import { LayoutDashboard } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function AuthLinks({ layout }: { layout: "inline" | "stacked" }) {
  const { data: session, status } = useSession();
  const stacked = layout === "stacked";
  const size = stacked ? "lg" : "sm";

  if (status === "loading") {
    // Reserve the space so the header does not shift once resolved.
    return <div aria-hidden className={stacked ? "h-11 w-full" : "h-8 w-36"} />;
  }
  if (session?.user) {
    return (
      <Link
        href="/dashboard"
        className={cn(
          buttonVariants({ variant: "outline", size }),
          stacked && "w-full",
        )}
      >
        <LayoutDashboard className="size-4" />
        Dashboard
      </Link>
    );
  }
  return (
    <div className={stacked ? "flex flex-col gap-2" : "flex items-center gap-2"}>
      <Link
        href="/masuk"
        className={cn(
          buttonVariants({ variant: "ghost", size }),
          stacked && "w-full",
        )}
      >
        Masuk
      </Link>
      <Link
        href="/daftar"
        className={cn(buttonVariants({ size }), stacked && "w-full")}
      >
        Daftar
      </Link>
    </div>
  );
}

/**
 * Session-aware header links, resolved client-side on purpose: calling
 * auth() in the (public) layout would make every public page dynamic and
 * defeat ISR of the homepage/detail/agent pages.
 */
export function HeaderAuth({
  layout = "inline",
}: {
  layout?: "inline" | "stacked";
}) {
  return (
    <SessionProvider>
      <AuthLinks layout={layout} />
    </SessionProvider>
  );
}
