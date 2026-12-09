import { Skeleton } from "@/components/ui/skeleton";

/**
 * Shared loading.tsx body for the public browse/search pages: heading +
 * filter bar + listing card grid, roughly mirroring the real layout so the
 * swap to content doesn't jump.
 *
 * NOTE: deliberately NOT used on the dashboard/admin pages. Those pages
 * mutate via server actions, and on Next 16.2.10 a route-level Suspense
 * boundary (loading.tsx) intermittently wedges the post-action
 * revalidatePath refresh — the transition never commits and buttons hang
 * in their pending state (reproduced reliably under e2e stress; removing
 * the boundary fixes it). The public pages are navigation-only, where the
 * boundary is safe. Revisit when Next is upgraded.
 */
export function BrowsePageSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-4 w-44" />
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="overflow-hidden rounded-xl border">
            <Skeleton className="aspect-4/3 w-full rounded-none" />
            <div className="space-y-2 p-4">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
