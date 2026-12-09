/* eslint-disable @next/next/no-img-element -- agent photos are plain external URLs; next/image proxying adds nothing and breaks intercepted URLs in E2E. */

import { cn } from "@/lib/utils";

/** Round agent photo, or an initial-letter avatar when there is no photo. */
export function AgentAvatar({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl: string | null;
  className?: string;
}) {
  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        width={96}
        height={96}
        loading="lazy"
        className={cn("size-12 rounded-full object-cover", className)}
      />
    );
  }
  return (
    <div
      aria-hidden
      className={cn(
        "flex size-12 items-center justify-center rounded-full bg-primary/10 text-lg font-semibold text-primary",
        className,
      )}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </div>
  );
}
